"""Fill the load test database with made-up users, batches, images and boxes.

Only runs when DRISHTI_LOADTEST=1 is set. Only the stack in loadtest/ sets it, so this can
never write fake data into a real database.

    python manage.py seed_loadtest --annotators 60 --batches 4 --images 18000

The shape of the data copies the real database: big batches (up to ~18k images), 5 classes,
most images with 0 boxes and a few with very many. Every annotator gets an equal slice of
every batch, like Smart Assign does.

Login for all made-up users: lt_annotator_001 ... and lt_admin, password from --password.
"""

import os
import random
from pathlib import Path

from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from core.models import Annotation, Assignment, Batch, ClassLabel, Image, User

CLASSES = [('person', '#FF0000'), ('car', '#00FF00'), ('truck', '#0000FF'), ('bike', '#FFFF00'), ('dog', '#FF00FF')]
SIZES = [(1280, 720), (1920, 1080), (640, 480)]


def box_count(rng):
    """Boxes per image. Real data: half have none, p90 = 1, p99 = 3, a few have 100+."""
    r = rng.random()
    if r < 0.50:
        return 0
    if r < 0.90:
        return 1
    if r < 0.99:
        return rng.randint(2, 6)
    return rng.randint(20, 150)


def make_jpegs(folder, count, rng):
    """A few real JPEG files (with noise, so they don't compress to nothing). Images share them."""
    from PIL import Image as PILImage, ImageDraw

    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for i in range(count):
        w, h = SIZES[i % len(SIZES)]
        p = folder / f'frame_{w}x{h}_{i:02d}.jpg'
        if not p.exists():
            img = PILImage.effect_noise((w, h), 40 + i).convert('RGB')
            d = ImageDraw.Draw(img)
            for _ in range(30):
                x, y = rng.randint(0, w - 50), rng.randint(0, h - 50)
                d.rectangle([x, y, x + rng.randint(20, 300), y + rng.randint(20, 200)], fill=tuple(rng.randint(0, 255) for _ in range(3)))
            img.save(p, quality=85)
        paths.append((str(p), w, h))
    return paths


class Command(BaseCommand):
    help = 'Fill the load test database with made-up data. Only works inside the load test stack.'

    def add_arguments(self, parser):
        parser.add_argument('--annotators', type=int, default=60)
        parser.add_argument('--admins', type=int, default=2)
        parser.add_argument('--batches', type=int, default=4)
        parser.add_argument('--images', type=int, default=18000, help='images per batch')
        parser.add_argument('--password', default='loadtest')
        parser.add_argument('--media', default='/loadtest-media')
        parser.add_argument('--seed', type=int, default=7)
        parser.add_argument('--reset', action='store_true', help='delete earlier load test data first')

    def handle(self, *args, **o):
        if os.environ.get('DRISHTI_LOADTEST') != '1':
            raise CommandError('Refusing to run: DRISHTI_LOADTEST=1 is not set. This command is for the loadtest/ stack only.')
        rng = random.Random(o['seed'])

        if o['reset']:
            Batch.objects.filter(name__startswith='LT ').delete()
            User.objects.filter(username__startswith='lt_').delete()
        if Batch.objects.filter(name__startswith='LT ').exists():
            self.stdout.write('Load test data already there. Use --reset to make it again.')
            return

        files = make_jpegs(Path(o['media']), 24, rng)
        pw = make_password(o['password'])
        now = timezone.now()

        with transaction.atomic():
            admins = User.objects.bulk_create([
                User(username=f'lt_admin{i + 1}' if i else 'lt_admin', password=pw, role='super_admin', is_staff=True)
                for i in range(o['admins'])
            ])
            annotators = User.objects.bulk_create([
                User(username=f'lt_annotator_{i + 1:03d}', password=pw, role='data_annotator', first_name=f'Annotator {i + 1}')
                for i in range(o['annotators'])
            ])

        n_ann = len(annotators)
        for b in range(o['batches']):
            with transaction.atomic():
                batch = Batch.objects.create(
                    name=f'LT Batch {b + 1}', gdrive_link='https://example.com/lt', gdrive_id=f'lt{b}',
                    local_path=o['media'], batch_type='annotated_frames', status='ready',
                    downloaded_by=admins[0], total_images=o['images'],
                )
                labels = ClassLabel.objects.bulk_create([
                    ClassLabel(batch=batch, class_id=i, name=n, color=c) for i, (n, c) in enumerate(CLASSES)
                ])
                imgs = []
                for i in range(o['images']):
                    path, w, h = files[i % len(files)]
                    who = annotators[i * n_ann // o['images']]
                    imgs.append(Image(
                        batch=batch, filename=f'lt_b{b + 1}_{i:06d}.jpg', file_path=path, width=w, height=h,
                        status='inferred', assigned_to=who, assigned_at=now,
                    ))
                imgs = Image.objects.bulk_create(imgs, batch_size=2000)

                anns = []
                for im in imgs:
                    for _ in range(box_count(rng)):
                        bw, bh = rng.uniform(0.02, 0.3), rng.uniform(0.02, 0.3)
                        anns.append(Annotation(
                            image=im, class_label=rng.choice(labels),
                            x_center=rng.uniform(bw / 2, 1 - bw / 2), y_center=rng.uniform(bh / 2, 1 - bh / 2),
                            width=bw, height=bh, quality_status='okay',
                        ))
                Annotation.objects.bulk_create(anns, batch_size=5000)

                per = {}
                for im in imgs:
                    per.setdefault(im.assigned_to_id, []).append(im.id)
                Assignment.objects.bulk_create([
                    Assignment(batch=batch, annotator_id=u, assigned_by=admins[0], image_ids=ids, total_assigned=len(ids))
                    for u, ids in per.items()
                ])
            self.stdout.write(f'Batch {batch.name}: {len(imgs)} images, {len(anns)} boxes')

        self.stdout.write(self.style.SUCCESS(
            f'Made {n_ann} annotators and {len(admins)} admins. Password: {o["password"]}'))
