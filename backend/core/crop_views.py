"""Crops API: make a classification batch from the boxes of detection batches. Admin roles only.

GET  /api/crops/options/   crop styles, models, detection batches, classification projects
POST /api/crops/preview/   {options}: image and box counts, and a few sample crops
POST /api/crops/           {options, project_id or project_name, batch_name}: start the job

The work itself is in core/crops.py.
"""
import base64

from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import crops
from .crops import CropError
from .models import Batch, Project, YOLOModel
from .project_views import ADMIN_ROLES


def _forbidden(request):
    if getattr(request.user, 'role', None) in ADMIN_ROLES:
        return None
    return Response({'error': 'Only admins can make crops.'}, status=403)


@api_view(['GET'])
def options(request):
    denied = _forbidden(request)
    if denied:
        return denied
    batches = (Batch.objects.filter(is_deleted=False, project__task_type='detection', project__is_deleted=False)
               .order_by('project__name', 'name')
               .values('id', 'name', 'project_id', 'project__name', 'total_images'))
    return Response({
        'styles': crops.STYLES,
        'statuses': crops.IMAGE_STATUSES,
        'models': [{'id': m.id, 'name': f'{m.name} v{m.version}', 'classes': m.class_names or []}
                   for m in YOLOModel.objects.filter(is_active=True, task='detect')],
        'batches': [{'id': b['id'], 'name': b['name'], 'project_id': b['project_id'],
                     'project': b['project__name'], 'images': b['total_images']} for b in batches],
        'projects': list(Project.objects.filter(is_deleted=False, task_type='classification')
                         .order_by('name').values('id', 'name')),
    })


@api_view(['POST'])
def preview(request):
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        options_ = crops.clean_options(request.data.get('options'))
    except CropError as e:
        return Response({'error': str(e)}, status=400)
    result = crops.preview(options_)
    result['samples'] = []
    if options_['source'] == 'annotations' and request.data.get('samples', True):
        result['samples'] = [
            {'class': s['class'], 'width': s['width'], 'height': s['height'],
             'image': 'data:image/jpeg;base64,' + base64.b64encode(s['jpeg']).decode()}
            for s in crops.samples(options_)
        ]
    return Response(result)


@api_view(['POST'])
def create(request):
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        options_ = crops.clean_options(request.data.get('options'))
        if not crops.source_images(options_).exists():
            raise CropError('No image matches. Check the picked batches and the image statuses.')
        made_project = not request.data.get('project_id')
        project = crops.target_project(request.data.get('project_id'), request.data.get('project_name'),
                                       request.user)
        try:
            batch = crops.start(options_, project, request.data.get('batch_name'), request.user)
        except CropError:
            # Do not leave an empty new project behind when the batch could not be made.
            if made_project:
                project.delete()
            raise
    except CropError as e:
        return Response({'error': str(e)}, status=400)
    return Response({'batch_id': batch.id, 'batch_name': batch.name,
                     'project_id': project.id, 'project_name': project.name}, status=201)
