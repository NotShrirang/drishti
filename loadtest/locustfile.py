"""Realistic annotator load for Drishti.

Each simulated user logs in as its own made-up annotator (from seed_loadtest) and does what
the real clients do, request for request:

  Desktop app (desktop/src):  update check, My Work, batch detail, image pages of 100.
      Per image: image detail + image file, prefetch the next 2, one save per burst of
      edits (outbox, 1.5 s after the last change), final save marks it annotated.
  Webapp (frontend/src/stores/annotationStore.js):  My Work, batch, pages of 100.
      Per image: detail, "being_annotated" status if not started, prefetch 5 ahead and
      5 behind (detail + file), saves debounced at 500 ms, so more saves per image.
  Admin: dashboard, batch list, batch page with filters, stats.

Time spent per image follows the real database (profile.json). LT_PACE scales it:
1 = real speed, 0.1 = ten times faster, 0 = no waiting (stress).

Settings come from environment variables, see README.md.
"""

import itertools
import json
import os
import random
import threading
import time
from bisect import bisect_left

from locust import HttpUser, between, events, task

HERE = os.path.dirname(os.path.abspath(__file__))
PROFILE = json.load(open(os.environ.get('LT_PROFILE', os.path.join(HERE, 'profile.json'))))
PACE = float(os.environ.get('LT_PACE', '1'))
PASSWORD = os.environ.get('LT_PASSWORD', 'loadtest')
N_ANNOTATORS = int(os.environ.get('LT_ANNOTATORS', '25'))
RESULTS = os.environ.get('LT_RESULTS', os.path.join(HERE, 'results', 'latest'))
# Share of desktop users who press "Download for offline" when they start (morning rush).
OFFLINE_DOWNLOAD = float(os.environ.get('LT_OFFLINE_DOWNLOAD', '0'))

_next_annotator = itertools.count(1)
_lock = threading.Lock()
# image_id -> (box count of the last save the server confirmed, or None when unsure)
ACKED = {}


def sample_seconds_per_image():
    """Draw from the real distribution (piecewise linear between the measured percentiles)."""
    qs, vs = PROFILE['seconds_per_image']['q'], PROFILE['seconds_per_image']['v']
    r = random.random()
    i = bisect_left(qs, r)
    if i == 0:
        v = vs[0] * r / qs[0]
    elif i >= len(qs):
        v = vs[-1] + (vs[-1] - vs[-2]) * (r - qs[-1]) / (1 - qs[-1])
    else:
        v = vs[i - 1] + (vs[i] - vs[i - 1]) * (r - qs[i - 1]) / (qs[i] - qs[i - 1])
    return max(1.0, min(v, PROFILE['seconds_per_image'].get('max', 300)))


def pause(seconds):
    if PACE > 0 and seconds > 0:
        time.sleep(seconds * PACE)


def random_boxes(class_ids, n):
    out = []
    for _ in range(n):
        w, h = random.uniform(0.02, 0.3), random.uniform(0.02, 0.3)
        out.append({'class_label_id': random.choice(class_ids), 'x_center': random.uniform(w / 2, 1 - w / 2),
                    'y_center': random.uniform(h / 2, 1 - h / 2), 'width': w, 'height': h})
    return out


class Annotator(HttpUser):
    abstract = True
    wait_time = between(0, 0)  # pacing is done inside the task, per image
    prefetch_ahead = 0
    prefetch_behind = 0
    saves_per_image = (1, 2)
    save_status = None  # None: "being_annotated" while editing, "annotated" at the end

    def on_start(self):
        n = next(_next_annotator)
        self.username = f'lt_annotator_{(n - 1) % N_ANNOTATORS + 1:03d}'
        r = self.client.post('/api/auth/login/', json={'username': self.username, 'password': PASSWORD}, name='login')
        r.raise_for_status()
        self.client.headers['Authorization'] = f"Bearer {r.json()['token']}"
        self.seen = set()
        self.open_work()

    def open_work(self):
        work = self.client.get('/api/images/my_work/', name='my_work').json()
        b = work['batches'][0]['batch']
        self.batch_id = b['id']
        detail = self.client.get(f'/api/batches/{self.batch_id}/', name='batch_detail').json()
        self.class_ids = [c['id'] for c in detail.get('class_labels', [])]
        self.page = random.randint(1, 3)  # people pick up where they left off
        self.load_page()

    def load_page(self):
        r = self.client.get(f'/api/batches/{self.batch_id}/images/', params={'page': self.page, 'page_size': 100},
                            name='batch_images_page').json()
        self.items = r['results']
        self.has_next = r['has_next']
        self.index = 0
        if not self.items:
            self.page = 1
            r = self.client.get(f'/api/batches/{self.batch_id}/images/', params={'page': 1, 'page_size': 100},
                                name='batch_images_page').json()
            self.items, self.has_next = r['results'], r['has_next']

    def fetch_image(self, item):
        """Detail + file, once per image, like the clients' caches."""
        if item['id'] in self.seen:
            return None
        self.seen.add(item['id'])
        d = self.client.get(f"/api/images/{item['id']}/", name='image_detail')
        self.client.get(f"/api/images/{item['id']}/serve/", name='image_file')
        return d

    def save(self, image_id, boxes, status, spent):
        # Unsure until the server answers. If the test stops mid-request, the server may
        # still have saved it, so that image must not be checked.
        with _lock:
            ACKED[image_id] = None
        try:
            with self.client.post(f'/api/images/{image_id}/save_annotations/', name='save_annotations', catch_response=True,
                                  json={'image_id': image_id, 'annotations': boxes, 'status': status,
                                        'time_spent_seconds': spent}) as r:
                ok = r.status_code == 200
                if not ok:
                    r.failure(f'HTTP {r.status_code}')
        except Exception:
            ok = False
        with _lock:
            # Each save replaces all boxes, so a confirmed save makes the image checkable
            # again. A failed one may or may not have been written, so it can't be checked.
            ACKED[image_id] = len(boxes) if ok else None

    @task
    def annotate_one(self):
        if self.index >= len(self.items):
            self.page = self.page + 1 if self.has_next else 1
            self.load_page()
            return
        item = self.items[self.index]
        d = self.fetch_image(item)
        if d is None:
            d = self.client.get(f"/api/images/{item['id']}/", name='image_detail')
        self.after_open(item)
        for j in range(1, self.prefetch_ahead + 1):
            if self.index + j < len(self.items):
                self.fetch_image(self.items[self.index + j])
        for j in range(1, self.prefetch_behind + 1):
            if self.index - j >= 0:
                self.fetch_image(self.items[self.index - j])

        # Start from the boxes already on the image (model output), like the clients do.
        try:
            boxes = [{'class_label_id': a['class_label'], 'x_center': a['x_center'], 'y_center': a['y_center'],
                      'width': a['width'], 'height': a['height']} for a in d.json().get('annotations', [])]
        except Exception:
            boxes = []

        spent = sample_seconds_per_image()
        n_saves = random.randint(*self.saves_per_image)
        for s in range(n_saves):
            pause(spent / (n_saves + 1))
            boxes = boxes + random_boxes(self.class_ids, random.choice([0, 1, 1, 2]))
            last = s == n_saves - 1
            status = self.save_status or ('annotated' if last else 'being_annotated')
            self.save(item['id'], boxes, status, round(spent, 1) if last else 0)
        pause(spent / (n_saves + 1))
        self.index += 1

    def after_open(self, item):
        pass


class DesktopAnnotator(Annotator):
    """desktop/src: prefetch_around() loads 1 ahead and 1 behind. Every autosave (1.5 s after
    the last edit) goes through the outbox with status "annotated". No update_status on open."""
    weight = 1
    prefetch_ahead = 1
    prefetch_behind = 1
    saves_per_image = (1, 3)
    save_status = 'annotated'

    def on_start(self):
        self.client.get('/api/desktop/latest/', name='desktop_update_check')
        super().on_start()
        if random.random() < OFFLINE_DOWNLOAD:
            self.download_for_offline()

    def download_for_offline(self):
        """"Download for offline" (worker.rs download_batch): every page, then detail + file
        for each image, one at a time."""
        page, ids = 1, []
        while True:
            r = self.client.get(f'/api/batches/{self.batch_id}/images/', params={'page': page, 'page_size': 100},
                                name='offline_dl_page').json()
            ids += [i['id'] for i in r['results']]
            if not r['has_next']:
                break
            page += 1
        for i in ids:
            if i in self.seen:
                continue
            self.seen.add(i)
            self.client.get(f'/api/images/{i}/', name='offline_dl_detail')
            self.client.get(f'/api/images/{i}/serve/', name='offline_dl_file')


class WebAnnotator(Annotator):
    weight = 1
    prefetch_ahead = 5
    prefetch_behind = 5
    saves_per_image = (2, 4)

    def on_start(self):
        super().on_start()
        # The webapp checks the saved login on every page load.
        self.client.get('/api/auth/me/', name='auth_me')

    def after_open(self, item):
        if item.get('status') == 'inferred':
            self.client.post(f"/api/images/{item['id']}/update_status/", json={'status': 'being_annotated'},
                             name='update_status')


class Admin(HttpUser):
    fixed_count = int(os.environ.get('LT_ADMINS', '2'))
    wait_time = between(5, 30)

    def wait(self):
        if PACE > 0:
            return super().wait()

    def on_start(self):
        r = self.client.post('/api/auth/login/', json={'username': 'lt_admin', 'password': PASSWORD}, name='login')
        r.raise_for_status()
        self.client.headers['Authorization'] = f"Bearer {r.json()['token']}"
        self.batch_id = self.client.get('/api/batches/', name='batches_list').json()
        res = self.batch_id.get('results', self.batch_id) if isinstance(self.batch_id, dict) else self.batch_id
        self.batch_id = res[0]['id']

    @task(3)
    def dashboard(self):
        self.client.get('/api/dashboard/', params={'tz': -330}, name='dashboard')

    @task(2)
    def batches(self):
        self.client.get('/api/batches/', name='batches_list')

    @task(4)
    def batch_page(self):
        self.client.get(f'/api/batches/{self.batch_id}/', name='batch_detail')
        self.client.get(f'/api/batches/{self.batch_id}/stats/', name='batch_stats')
        params = {'page': random.randint(1, 50), 'page_size': 20}
        params.update(random.choice([{}, {'status': 'annotated'}, {'quality': 'issues'}, {'annotation_count': '1-5'}]))
        self.client.get(f'/api/batches/{self.batch_id}/images/', params=params, name='batch_images_filtered')


@events.test_stop.add_listener
def write_acked(environment, **kw):
    os.makedirs(RESULTS, exist_ok=True)
    with open(os.path.join(RESULTS, 'acked_saves.json'), 'w') as f:
        json.dump({str(k): v for k, v in ACKED.items()}, f)
