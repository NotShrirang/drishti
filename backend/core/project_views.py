"""Projects: a project is a group of batches.

GET    /api/projects/        list, with batch and image counts
POST   /api/projects/        create (admin roles)
GET    /api/projects/{id}/   one project
PATCH  /api/projects/{id}/   rename or change the description (admin roles)
DELETE /api/projects/{id}/   delete an empty project (ML engineers and super admins)

The batches of a project come from GET /api/batches/?project={id}.
A batch moves to another project with PATCH /api/batches/{id}/ {"project": id}.
"""
from django.db.models import Count, Q
from rest_framework import serializers, status, viewsets
from rest_framework.response import Response

from .models import Batch, Image, Project

ADMIN_ROLES = ['data_admin', 'ml_engineer', 'super_admin']
DELETE_ROLES = ['ml_engineer', 'super_admin']


def project_from_request(request):
    """The project named by "project" in the request body.

    Returns None when it is missing or unknown. The batch then goes to the default project.
    """
    value = request.data.get('project')
    if value in (None, ''):
        return None
    try:
        return Project.objects.filter(is_deleted=False).get(pk=int(value))
    except (TypeError, ValueError, Project.DoesNotExist):
        return None


def client_supports_classification(request):
    """False for a desktop or mobile app that is too old to show classification batches.

    New app versions send the header "X-Drishti-Features: classification". An old app would
    open such a batch with the box tools, so the server hides these batches from it.
    The web app is always up to date with the server.
    """
    agent = request.headers.get('User-Agent', '')
    if agent.startswith('drishti-desktop') or agent.startswith('drishti-mobile'):
        return 'classification' in request.headers.get('X-Drishti-Features', '')
    return True


class ProjectSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default=None)
    batch_count = serializers.SerializerMethodField()
    total_images = serializers.SerializerMethodField()
    annotated_images = serializers.SerializerMethodField()
    verified_images = serializers.SerializerMethodField()
    progress_percentage = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = ['id', 'name', 'description', 'task_type', 'is_default', 'created_by', 'created_by_name',
                  'created_at', 'updated_at', 'batch_count', 'total_images', 'annotated_images',
                  'verified_images', 'progress_percentage']
        read_only_fields = ['is_default', 'created_by', 'created_at', 'updated_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('The name is empty.')
        same = Project.objects.filter(is_deleted=False, name__iexact=value)
        if self.instance is not None:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError('A project with this name already exists.')
        return value

    def validate_task_type(self, value):
        # The batches of a project were made for its task type, so it is fixed once there are any.
        if self.instance is not None and value != self.instance.task_type and self.instance.batches.exists():
            raise serializers.ValidationError('The task type cannot change once the project has batches.')
        return value

    def _counts(self, obj):
        return self.context.get('counts', {}).get(obj.id, {})

    def get_batch_count(self, obj):
        return self._counts(obj).get('batches', 0)

    def get_total_images(self, obj):
        return self._counts(obj).get('total', 0)

    def get_annotated_images(self, obj):
        return self._counts(obj).get('done', 0)

    def get_verified_images(self, obj):
        return self._counts(obj).get('verified', 0)

    def get_progress_percentage(self, obj):
        c = self._counts(obj)
        total = c.get('total', 0)
        return round(c.get('done', 0) / total * 100, 1) if total else 0


class ProjectViewSet(viewsets.ModelViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def _is_annotator(self):
        return getattr(self.request.user, 'role', None) == 'data_annotator'

    def _counts(self):
        """Counts per project in two queries. An annotator only counts their own images."""
        images = Image.objects.filter(is_active=True, batch__is_deleted=False)
        if self._is_annotator():
            images = images.filter(assigned_to=self.request.user)
        counts = {}
        rows = images.values('batch__project_id').annotate(
            total=Count('id'),
            done=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
            verified=Count('id', filter=Q(status='verified')),
            batches=Count('batch_id', distinct=True),
        )
        for r in rows:
            counts[r['batch__project_id']] = {
                'total': r['total'], 'done': r['done'], 'verified': r['verified'], 'batches': r['batches'],
            }
        if not self._is_annotator():
            # Admins also count batches that have no images yet.
            for r in Batch.objects.filter(is_deleted=False).values('project_id').annotate(n=Count('id')):
                counts.setdefault(r['project_id'], {})['batches'] = r['n']
        return counts

    def get_queryset(self):
        queryset = Project.objects.filter(is_deleted=False)
        if not client_supports_classification(self.request):
            queryset = queryset.exclude(task_type='classification')
        if self._is_annotator():
            # Annotators only see projects where they have assigned images.
            ids = Image.objects.filter(
                assigned_to=self.request.user, is_active=True, batch__is_deleted=False
            ).values_list('batch__project_id', flat=True).distinct()
            queryset = queryset.filter(id__in=ids)
        return queryset

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.request is not None and self.request.method == 'GET':
            context['counts'] = self._counts()
        return context

    def _forbidden(self, roles, what):
        if getattr(self.request.user, 'role', None) in roles:
            return None
        return Response({'error': f'You are not allowed to {what} projects'}, status=status.HTTP_403_FORBIDDEN)

    def create(self, request, *args, **kwargs):
        return self._forbidden(ADMIN_ROLES, 'create') or super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def partial_update(self, request, *args, **kwargs):
        return self._forbidden(ADMIN_ROLES, 'change') or super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        denied = self._forbidden(DELETE_ROLES, 'delete')
        if denied:
            return denied
        project = self.get_object()
        if project.is_default:
            return Response({'error': 'The default project cannot be deleted. You can rename it.'},
                            status=status.HTTP_400_BAD_REQUEST)
        if project.batches.filter(is_deleted=False).exists():
            return Response({'error': 'This project still has batches. Move or delete them first.'},
                            status=status.HTTP_400_BAD_REQUEST)
        # Deleted batches (their images are in Trash) move to the default project.
        project.batches.update(project=Project.get_default())
        project.is_deleted = True
        project.save(update_fields=['is_deleted', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)
