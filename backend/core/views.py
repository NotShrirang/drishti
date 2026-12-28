import os
import re
import jwt
import gdown
import zipfile
import shutil
import threading
from datetime import datetime, timedelta
from pathlib import Path

from django.conf import settings
from django.utils import timezone
from django.db import transaction
from django.db.models import Count, Q, F, Min
from rest_framework import viewsets, status, permissions
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser
from PIL import Image as PILImage

from .models import User, Batch, ClassLabel, Image, Annotation, Assignment, YOLOModel, AnnotatorStats
from .serializers import (
    UserSerializer, UserCreateSerializer, LoginSerializer, UpdatePasswordSerializer,
    BatchListSerializer, BatchDetailSerializer, BatchCreateSerializer,
    ClassLabelSerializer, ClassLabelUpdateSerializer,
    ImageListSerializer, ImageDetailSerializer, TrashImageSerializer,
    AnnotationSerializer, AnnotationCreateSerializer,
    AssignmentSerializer, AssignmentCreateSerializer,
    BulkAnnotationSaveSerializer,
    YOLOModelSerializer, YOLOModelListSerializer, VideoBatchCreateSerializer,
    AnnotatorStatsSerializer as AnnotatorStatsSerializerNew,
    SmartAssignmentSerializer, WorkReallocationSerializer,
    BatchUploadSerializer, VideoBatchUploadSerializer
)
from .utils import (
    get_video_files, extract_frames_from_video, 
    run_yolo_inference_batch, get_video_info, count_frames_to_extract
)
from .storage import r2_storage, R2Source, R2SourceError
from . import workload
from .image_events import Change
from .project_views import project_from_request, client_supports_classification
from .classification import (
    NO_CLASS_FOLDER, class_distribution as classification_distribution, labels_from_folders,
    safe_folder_name, set_image_class,
)
from .r2_import import run_r2_import
from . import add_data, uploads
from .box_hash import hash_of_image, hash_of_request
import time
import json
import logging

logger = logging.getLogger(__name__)


def upload_image_to_r2(image, delete_local=True):
    """
    Upload an image file to R2 storage and update the image model.
    
    Args:
        image: Image model instance with file_path set
        delete_local: If True, delete local file after successful upload
        
    Returns:
        True if successful, False otherwise
    """
    if not r2_storage.is_configured():
        logger.debug("R2 storage not configured, skipping upload")
        return False
    
    if not image.file_path or not os.path.exists(image.file_path):
        logger.warning(f"Image file not found: {image.file_path}")
        return False
    
    # Generate S3 key based on batch and filename
    s3_key = f"batches/{image.batch_id}/images/{image.filename}"
    
    # Determine content type
    ext = os.path.splitext(image.filename)[1].lower()
    content_type_map = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.bmp': 'image/bmp',
        '.gif': 'image/gif',
    }
    content_type = content_type_map.get(ext, 'application/octet-stream')
    
    # Upload to R2
    success = r2_storage.upload_file(image.file_path, s3_key, content_type=content_type)
    
    if success:
        image.s3_key = s3_key
        image.save(update_fields=['s3_key'])
        logger.info(f"Uploaded image {image.id} to R2: {s3_key}")
        
        if delete_local:
            # Delete local image file
            try:
                os.remove(image.file_path)
                logger.debug(f"Deleted local file: {image.file_path}")
                # Clear file_path since local file no longer exists
                image.file_path = ''
                image.save(update_fields=['file_path'])
            except Exception as e:
                logger.warning(f"Failed to delete local file {image.file_path}: {e}")
            
            # Delete local annotation file if exists
            if image.annotation_path and os.path.exists(image.annotation_path):
                try:
                    os.remove(image.annotation_path)
                    logger.debug(f"Deleted local annotation file: {image.annotation_path}")
                    # Clear annotation_path since annotations are stored in DB
                    image.annotation_path = ''
                    image.save(update_fields=['annotation_path'])
                except Exception as e:
                    logger.warning(f"Failed to delete local annotation file {image.annotation_path}: {e}")
        
        return True
    
    return False


import tempfile


def get_local_image_path(image):
    """
    Get a local file path for an image, downloading from R2 if necessary.
    
    Args:
        image: Image model instance
        
    Returns:
        tuple: (local_path, is_temp) where is_temp indicates if the file should be cleaned up
               Returns (None, False) if image cannot be accessed
    """
    # First, check if local file exists
    if image.file_path and os.path.exists(image.file_path):
        return (image.file_path, False)
    
    # If image is stored in R2, download to temp file
    if image.s3_key and r2_storage.is_configured():
        # Create temp file with the same extension
        ext = os.path.splitext(image.filename)[1] if image.filename else '.jpg'
        temp_file = tempfile.NamedTemporaryFile(suffix=ext, delete=False)
        temp_path = temp_file.name
        temp_file.close()
        
        # Download from R2
        if r2_storage.download_file(image.s3_key, temp_path):
            return (temp_path, True)
        else:
            # Clean up temp file if download failed
            try:
                os.remove(temp_path)
            except:
                pass
            return (None, False)
    
    return (None, False)


def cleanup_temp_file(path, is_temp):
    """Clean up a temporary file if it was created by get_local_image_path."""
    if is_temp and path:
        try:
            os.remove(path)
        except Exception as e:
            logger.warning(f"Failed to clean up temp file {path}: {e}")


# ============== Authentication ==============

class LoginView(APIView):
    """Handle user login"""
    permission_classes = [permissions.AllowAny]
    
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.validated_data['user']
            
            # Generate JWT token
            payload = {
                'user_id': user.id,
                'username': user.username,
                'role': user.role,
                'exp': datetime.utcnow() + timedelta(days=7)
            }
            token = jwt.encode(payload, settings.SECRET_KEY, algorithm='HS256')
            
            return Response({
                'token': token,
                'user': UserSerializer(user).data
            })
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class RegisterView(APIView):
    """Handle user registration (ML Engineers only)"""
    permission_classes = [permissions.AllowAny]
    
    def post(self, request):
        # Only ML Engineers and Super Admins can create new users
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers and Super Admins can create new users'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        serializer = UserCreateSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class UpdatePasswordView(APIView):
    """Handle user password update"""
    permission_classes = [permissions.IsAuthenticated]
    
    def post(self, request):
        serializer = UpdatePasswordSerializer(data=request.data, context={'request': request})
        if serializer.is_valid():
            user = serializer.validated_data['user']
            user.set_password(serializer.validated_data['new_password'])
            user.save()
            return Response({'message': 'Password updated successfully'}, status=status.HTTP_200_OK)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

class CurrentUserView(APIView):
    """Get current user details"""
    
    def get(self, request):
        return Response(UserSerializer(request.user).data)


# ============== Users ==============

class UserViewSet(viewsets.ModelViewSet):
    """ViewSet for managing users"""
    queryset = User.objects.all()
    serializer_class = UserSerializer
    
    def get_serializer_class(self):
        if self.action == 'create':
            return UserCreateSerializer
        return UserSerializer
    
    ADMIN_ROLES = ['ml_engineer', 'data_admin', 'super_admin']

    def get_queryset(self):
        # Deactivated users are hidden from the whole API. Their past work stays.
        queryset = User.objects.filter(is_active=True)
        role = self.request.query_params.get('role')
        if role:
            queryset = queryset.filter(role=role)
        return queryset

    def _may_manage(self, request, target):
        """None when the request user may change `target`, or the 403 answer.

        Admins manage annotators. Only a super admin manages other admins.
        """
        role = getattr(request.user, 'role', None)
        if role not in self.ADMIN_ROLES:
            return Response({'error': 'Only admins can change users'}, status=status.HTTP_403_FORBIDDEN)
        if role != 'super_admin' and target.role != 'data_annotator' and target.pk != request.user.pk:
            return Response(
                {'error': 'Only a Super Admin can change another admin'},
                status=status.HTTP_403_FORBIDDEN
            )
        return None

    def update(self, request, *args, **kwargs):
        target = self.get_object()
        denied = self._may_manage(request, target)
        if denied:
            return denied
        # Only a super admin can give or take an admin role.
        new_role = request.data.get('role')
        if new_role and new_role != target.role and request.user.role != 'super_admin':
            return Response({'error': 'Only a Super Admin can change roles'}, status=status.HTTP_403_FORBIDDEN)
        # The mobile app sends is_active with its edit form. False means deactivate.
        # True changes nothing: a deactivated user is not reachable here at all.
        if request.data.get('is_active') in (False, 'false'):
            return self.deactivate(request, pk=kwargs.get('pk'))
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        """DELETE never removes a user and their work. It deactivates, like the action below."""
        return self.deactivate(request, *args, **kwargs)

    @action(detail=True, methods=['get', 'post'])
    def deactivate(self, request, pk=None):
        """Deactivate a user (soft delete).

        GET  tells what would happen: {"open_images": n}.
        POST does it. Body: {"release_images": true} also unassigns the user's images that
             are not done, so they can go to someone else. Done work is never touched.

        The user can not sign in any more, a token they still hold stops working, and they
        disappear from every list. Only the Django admin panel (/admin/) can make the user
        active again.
        """
        target = self.get_object()
        denied = self._may_manage(request, target)
        if denied:
            return denied
        if target.pk == request.user.pk:
            return Response({'error': 'You can not deactivate your own account'}, status=status.HTTP_400_BAD_REQUEST)

        open_images = Image.objects.filter(
            assigned_to=target, is_active=True, batch__is_deleted=False,
            status__in=['inferred', 'being_annotated'],
        )
        if request.method == 'GET':
            return Response({'id': target.id, 'username': target.username, 'open_images': open_images.count()})

        released = 0
        with transaction.atomic():
            if request.data.get('release_images', True) not in (False, 'false', '0', 0):
                released = open_images.update(assigned_to=None, assigned_at=None, status='inferred')
            target.is_active = False
            target.save(update_fields=['is_active'])
        logger.info(
            'User %s (id %s) was deactivated by %s. Images unassigned: %s',
            target.username, target.id, request.user.username, released,
        )
        return Response({'id': target.id, 'username': target.username, 'released_images': released})

    def create(self, request):
        """Create new user - ML Engineers, Data Admins, and Super Admins only"""
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers, Data Admins, and Super Admins can create new users'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        serializer = UserCreateSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['get'])
    def annotators(self, request):
        """Get all data annotators with their stats and performance metrics"""
        annotators = User.objects.filter(role='data_annotator', is_active=True)
        stats = []
        speeds_by_user = workload.speed_by_task([a.id for a in annotators])

        for annotator in annotators:
            assigned_images = Image.objects.filter(assigned_to=annotator, is_active=True)
            completed = assigned_images.filter(
                status__in=['annotated', 'verified']
            ).count()
            
            # Count verified images separately
            verified = assigned_images.filter(
                status='verified'
            ).count()
            
            # Count only annotated (not yet verified)
            annotated_only = assigned_images.filter(
                status='annotated'
            ).count()
            
            # Get batch info
            batches = Batch.objects.filter(
                images__assigned_to=annotator
            ).distinct().values('id', 'name')
            
            # Speed per task. Classification (one key per image) and detection (drawing
            # boxes) are never added together: the mix says nothing about either.
            by_task = {
                task: workload.performance_numbers(numbers)
                for task, numbers in speeds_by_user.get(annotator.id, {}).items()
            }
            # `performance` stays for the older apps: detection when the person did any,
            # else classification.
            performance = by_task.get('detection') or by_task.get('classification') or workload.performance_numbers(
                {'images': 0, 'boxes': 0, 'time': 0.0, 'last': None})
            
            stats.append({
                'user': UserSerializer(annotator).data,
                'total_assigned': assigned_images.count(),
                'total_completed': completed,
                'annotated': annotated_only,
                'verified': verified,
                'pending': assigned_images.count() - completed,
                'batches': list(batches),
                'performance': performance,
                'performance_by_task': by_task,
            })
        
        return Response(stats)


# ============== Batches ==============

class BatchViewSet(viewsets.ModelViewSet):
    """ViewSet for managing batches"""
    queryset = Batch.objects.all()
    
    def get_queryset(self):
        queryset = Batch.objects.filter(is_deleted=False)

        # Data annotators can only see batches where they have assigned images
        if hasattr(self.request, 'user') and self.request.user.is_authenticated:
            if getattr(self.request.user, 'role', None) == 'data_annotator':
                # Get batch IDs where this user has assigned active images
                assigned_batch_ids = Image.objects.filter(
                    assigned_to=self.request.user,
                    is_active=True
                ).values_list('batch_id', flat=True).distinct()
                queryset = queryset.filter(id__in=assigned_batch_ids)

        # An old desktop or mobile app cannot show classification batches, so it does not get them.
        if self.request is not None and not client_supports_classification(self.request):
            queryset = queryset.exclude(project__task_type='classification')

        # The batches of one project: /batches/?project=<id>
        project = self.request.query_params.get('project') if self.request else None
        if project and str(project).isdigit():
            queryset = queryset.filter(project_id=int(project))

        return queryset.select_related('project', 'downloaded_by', 'yolo_model')

    def get_serializer_class(self):
        if self.action == 'list':
            return BatchListSerializer
        if self.action == 'create':
            return BatchCreateSerializer
        return BatchDetailSerializer
    
    def destroy(self, request, *args, **kwargs):
        """Soft-delete a batch: mark all images as inactive and hide the batch (ML Engineers and Super Admins only)"""
        batch = self.get_object()

        # Only ML Engineers and Super Admins can delete batches
        if not hasattr(request, 'user') or request.user.role not in ['ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers and Super Admins can delete batches'},
                status=status.HTTP_403_FORBIDDEN
            )

        # Soft-delete all active images in the batch
        now = timezone.now()
        batch.images.filter(is_active=True).update(is_active=False, deleted_at=now)

        # Hide the batch and reset image counts
        batch.is_deleted = True
        batch.total_images = 0
        batch.annotated_images = 0
        batch.verified_images = 0
        batch.save(update_fields=['is_deleted', 'total_images', 'annotated_images', 'verified_images'])

        return Response(status=status.HTTP_204_NO_CONTENT)
    
    def update(self, request, *args, **kwargs):
        """Update batch - ML Engineers and Data Admins only"""
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers, Data Admins, and Super Admins can update batches'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().update(request, *args, **kwargs)
    
    def partial_update(self, request, *args, **kwargs):
        """Partial update batch - ML Engineers and Data Admins only"""
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers, Data Admins, and Super Admins can update batches'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().partial_update(request, *args, **kwargs)
    
    def create(self, request):
        """Create a new batch from GDrive link"""
        serializer = BatchCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        gdrive_link = data['gdrive_link']
        
        # Extract GDrive ID from link
        gdrive_id = self._extract_gdrive_id(gdrive_link)
        if not gdrive_id:
            return Response(
                {'error': 'Invalid Google Drive link'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Create batch record
        batch = add_data.new_batch(
            request,
            project=project_from_request(request),
            name=data['name'],
            gdrive_link=gdrive_link,
            gdrive_id=gdrive_id,
            local_path='',
            downloaded_by=request.user,
            status='pending',
            progress_message='Initializing download...'
        )
        
        # Start background download
        class_labels = add_data.labels_for(batch, data.get('class_labels', []))
        thread = threading.Thread(
            target=self._process_batch_async,
            args=(batch.id, gdrive_id, class_labels)
        )
        thread.daemon = True
        thread.start()
        
        return Response(
            BatchDetailSerializer(batch).data,
            status=status.HTTP_201_CREATED
        )
    
    # ============== Import videos from a Cloudflare R2 bucket ==============
    #
    # The admin pastes the bucket's endpoint, access key ID, secret access key and bucket
    # name every time. Rules for those values:
    #   - sent only in POST bodies, never in a URL (so they never reach access logs);
    #   - kept only in memory (an R2Source object) for the request or the import thread;
    #   - never saved in the database, batch fields, files or logs;
    #   - Silk does not record these requests (SILKY_INTERCEPT_FUNC in settings);
    #   - every error text goes through R2Source.clean() before it is shown or stored.

    def _r2_source_from(self, request):
        """Build an R2Source from the request body, or return an error Response."""
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return None, Response({'error': 'Only admins can import data'}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        try:
            return R2Source(
                endpoint=str(d.get('endpoint', '')),
                access_key_id=str(d.get('access_key_id', '')),
                secret_access_key=str(d.get('secret_access_key', '')),
                bucket=str(d.get('bucket', '')),
            ), None
        except R2SourceError as e:
            return None, Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return None, Response({'error': 'Could not set up a connection to this bucket. Check the endpoint URL.'},
                                  status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='import-r2/browse')
    def import_r2_browse(self, request):
        """List one folder level of the bucket: sub-folders and video files."""
        source, error = self._r2_source_from(request)
        if error:
            return error
        try:
            return Response(source.browse(str(request.data.get('prefix', '') or '')))
        except R2SourceError as e:
            return Response({'error': source.clean(e)}, status=status.HTTP_400_BAD_REQUEST)
        finally:
            source.forget()

    @action(detail=False, methods=['post'], url_path='import-r2/start')
    def import_r2_start(self, request):
        """
        Create a raw-video batch from every video under the chosen folders (sub-folders
        included), then download, split into frames and run the YOLO model in the background.
        Body: endpoint, access_key_id, secret_access_key, bucket, prefixes [str], name,
              yolo_model_id, extract_every_n_frames.
              "append_to": <batch id> adds the frames to that batch (see core/add_data.py).
        """
        # Checked first, so a wrong batch is refused before the bucket keys are used.
        add_data.target_of(request)
        source, error = self._r2_source_from(request)
        if error:
            return error
        d = request.data
        prefixes = d.get('prefixes') or []
        name = str(d.get('name', '') or '').strip()
        try:
            every = int(d.get('extract_every_n_frames', 20))
        except (TypeError, ValueError):
            every = 20
        every = max(1, min(1000, every))
        if not isinstance(prefixes, list) or not prefixes:
            source.forget()
            return Response({'error': 'Choose at least one folder'}, status=status.HTTP_400_BAD_REQUEST)
        if not name:
            source.forget()
            return Response({'error': 'Give the batch a name'}, status=status.HTTP_400_BAD_REQUEST)
        # No yolo_model_id: inference is off, frames come in with no boxes.
        yolo_model, model_error = add_data.model_for(d.get('yolo_model_id'))
        if model_error:
            source.forget()
            return Response({'error': model_error}, status=status.HTTP_400_BAD_REQUEST)

        try:
            videos = source.list_videos([str(p) for p in prefixes])
        except R2SourceError as e:
            msg = source.clean(e)
            source.forget()
            return Response({'error': msg}, status=status.HTTP_400_BAD_REQUEST)
        if not videos:
            source.forget()
            return Response({'error': 'No video files in the chosen folders'}, status=status.HTTP_400_BAD_REQUEST)

        # Only the name, model and frame step are stored. Nothing about the bucket.
        batch = add_data.new_batch(
            request,
            project=project_from_request(request),
            name=name,
            gdrive_link='',
            gdrive_id='',
            local_path='',
            batch_type='raw_videos',
            extract_every_n_frames=every,
            yolo_model=yolo_model,
            downloaded_by=request.user,
            status='downloading',
            progress_message=f'Downloading {len(videos)} videos...',
            total_videos=len(videos),
            processing_progress={'pipeline': 'stream', 'stage': 'downloading', 'videos_total': len(videos),
                                 'bytes_total': sum(size for _, size in videos)},
        )
        # The import thread owns the R2Source (and so the keys) from here. It forgets it as soon
        # as the last download ends. Download, split, model and save all run at the same time.
        if yolo_model is None:
            add_data.labels_without_model(batch, add_data.labels_for(batch, d.get('class_labels') or []))
        thread = threading.Thread(
            target=run_r2_import,
            args=(batch.id, source, videos, yolo_model.id if yolo_model else None),
        )
        thread.daemon = True
        thread.start()
        return Response(BatchDetailSerializer(batch).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'])
    def create_from_videos(self, request):
        """Create a new batch from raw video files"""
        if self._is_classification_project(request):
            return self._no_video_for_classification()
        serializer = VideoBatchCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        gdrive_link = data['gdrive_link']
        
        # Extract GDrive ID
        gdrive_id = self._extract_gdrive_id(gdrive_link)
        if not gdrive_id:
            return Response(
                {'error': 'Invalid Google Drive link'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # No yolo_model_id: inference is off, frames come in with no boxes.
        yolo_model, model_error = add_data.model_for(data.get('yolo_model_id'))
        if model_error:
            return Response({'error': model_error}, status=status.HTTP_400_BAD_REQUEST)
        
        # Create batch record
        batch = add_data.new_batch(
            request,
            project=project_from_request(request),
            name=data['name'],
            gdrive_link=gdrive_link,
            gdrive_id=gdrive_id,
            local_path='',
            batch_type='raw_videos',
            extract_every_n_frames=data.get('extract_every_n_frames', 20),
            yolo_model=yolo_model,
            downloaded_by=request.user,
            status='pending',
            progress_message='Initializing video processing...'
        )
        
        # Start background processing
        class_labels = add_data.labels_for(batch, data.get('class_labels', []))
        if yolo_model is None:
            add_data.labels_without_model(batch, class_labels)
        thread = threading.Thread(
            target=self._process_video_batch_async,
            args=(batch.id, gdrive_id, yolo_model.id if yolo_model else None, class_labels)
        )
        thread.daemon = True
        thread.start()
        
        return Response(
            BatchDetailSerializer(batch).data,
            status=status.HTTP_201_CREATED
        )
    
    def _process_video_batch_async(self, batch_id, gdrive_id, yolo_model_id, class_labels):
        """Process video batch with real-time progress tracking and incremental image saving"""
        try:
            batch = Batch.objects.get(id=batch_id)
            # No model id: inference is switched off. Frames are saved with no boxes.
            yolo_model = YOLOModel.objects.get(id=yolo_model_id) if yolo_model_id else None
            start_time = time.time()
            
            # Initialize progress tracking
            progress = {
                'stage': 'downloading',
                'started_at': timezone.now().isoformat(),
                'current_video': None,
                'current_video_index': 0,
                'total_frames_extracted': 0,
                'current_frame': 0,
                'total_frames_to_extract': 0,
                'no_model': yolo_model is None,  # inference switched off: frames get no boxes
                'inference_done': 0,
                'inference_total': 0,
                'images_ready': 0,
                'total_detections': 0,
            }
            
            def update_progress(**kwargs):
                """Helper to update progress and save batch"""
                nonlocal batch, progress
                progress.update(kwargs)
                batch.processing_progress = progress
                batch.save(update_fields=['processing_progress', 'progress_message', 'status', 
                                          'total_videos', 'processed_videos', 'total_images'])
            
            # Step 1: Download videos
            batch.status = 'downloading'
            batch.progress_message = 'Downloading videos from Google Drive...'
            update_progress(stage='downloading')
            
            download_path = self._download_gdrive_videos(gdrive_id, batch_id)
            batch.local_path = download_path
            batch.save()
            
            # Step 2: Analyze and split frames
            batch.status = 'splitting_frames'
            batch.progress_message = 'Analyzing videos...'
            update_progress(stage='splitting_frames')
            
            staging_dir = os.path.join(download_path, 'staging')
            frames_dir = os.path.join(download_path, 'frames')
            output_dir = os.path.join(download_path, 'output')
            
            os.makedirs(frames_dir, exist_ok=True)
            os.makedirs(output_dir, exist_ok=True)
            
            # Get all video files
            video_files = get_video_files(staging_dir)
            batch.total_videos = len(video_files)
            batch.save()
            
            if not video_files:
                raise Exception("No video files found in the downloaded content")
            
            # Calculate total frames to extract for progress estimation
            total_frames_to_extract = count_frames_to_extract(video_files, batch.extract_every_n_frames)
            update_progress(
                total_frames_to_extract=total_frames_to_extract,
                current_video_index=0
            )
            
            # Extract frames from each video with real-time progress
            all_frame_paths = []
            total_frames_extracted = 0
            
            for idx, video_path in enumerate(video_files):
                video_name = os.path.splitext(os.path.basename(video_path))[0]
                video_info = get_video_info(video_path)
                
                batch.progress_message = f'Splitting: {video_name} ({idx + 1}/{len(video_files)})'
                batch.processed_videos = idx
                update_progress(
                    current_video=video_name,
                    current_video_index=idx + 1,
                    current_frame=0,
                    video_total_frames=video_info['total_frames']
                )
                
                # Progress callback for frame extraction
                def frame_progress_callback(current_frame, total_frames, saved_count):
                    nonlocal total_frames_extracted
                    batch.progress_message = f'Splitting: {video_name} - Frame {current_frame}/{total_frames}'
                    update_progress(
                        current_frame=current_frame,
                        total_frames_extracted=total_frames_extracted + saved_count
                    )
                
                frame_paths = extract_frames_from_video(
                    video_path=video_path,
                    output_dir=frames_dir,
                    video_name=video_name,
                    extract_every_n_frames=batch.extract_every_n_frames,
                    progress_callback=frame_progress_callback
                )
                
                all_frame_paths.extend(frame_paths)
                total_frames_extracted += len(frame_paths)
            
            batch.processed_videos = len(video_files)
            batch.progress_message = f'Extracted {total_frames_extracted} frames from {len(video_files)} videos'
            update_progress(
                total_frames_extracted=total_frames_extracted,
                inference_total=total_frames_extracted
            )
            
            # Step 3: Create class labels before inference
            default_colors = [
                '#DC143C', '#00CED1', '#4169E1', '#FFD700', '#DA70D6',
                '#00FA9A', '#FF8C00', '#9370DB', '#FF1493', '#32CD32',
                '#1E90FF', '#FF4500', '#FF69B4', '#00FF7F', '#8A2BE2'
            ]
            
            # Create class labels from model's class names if available
            class_label_map = {}
            if yolo_model and yolo_model.class_names:
                for class_id, class_name in enumerate(yolo_model.class_names):
                    label, created = ClassLabel.objects.get_or_create(
                        batch=batch,
                        class_id=class_id,
                        defaults={
                            'name': class_name,
                            'color': default_colors[class_id % len(default_colors)],
                            'count': 0
                        }
                    )
                    class_label_map[class_id] = label
            
            # Step 4: Run YOLO inference with incremental image saving
            batch.status = 'inferencing'
            batch.progress_message = 'Running YOLO inference...' if yolo_model else 'Saving frames (inference is off)...'
            batch.local_path = output_dir
            update_progress(stage='inferencing', inference_done=0)
            
            images_ready = 0
            total_detections = 0
            
            # Progress callback for inference
            def inference_progress_callback(current_idx, total, filename):
                batch.progress_message = f'{"Inference" if yolo_model else "Saving"}: {filename} ({current_idx}/{total})'
                update_progress(
                    inference_done=current_idx,
                    current_file=filename
                )
            
            # Image callback - called for each processed image to add to DB immediately
            def image_processed_callback(result):
                nonlocal images_ready, total_detections, class_label_map
                
                # Create Image record immediately
                image = Image.objects.create(
                    batch=batch,
                    filename=result['filename'],
                    file_path=result['image_path'],
                    annotation_path=result['annotation_path'],
                    width=result['width'],
                    height=result['height'],
                    status='inferred'
                )
                
                # Upload to R2 storage (non-blocking, keeps local copy for now)
                upload_image_to_r2(image, delete_local=True)
                
                # Create annotations
                for det in result['detections']:
                    class_id = det['class_id']
                    
                    # Create class label if it doesn't exist
                    if class_id not in class_label_map:
                        class_name = result['class_names'].get(class_id, f'Class_{class_id}')
                        label, created = ClassLabel.objects.get_or_create(
                            batch=batch,
                            class_id=class_id,
                            defaults={
                                'name': class_name,
                                'color': default_colors[class_id % len(default_colors)],
                                'count': 0
                            }
                        )
                        class_label_map[class_id] = label
                    
                    # Create annotation
                    Annotation.objects.create(
                        image=image,
                        class_label=class_label_map[class_id],
                        x_center=det['x_center'],
                        y_center=det['y_center'],
                        width=det['width'],
                        height=det['height']
                    )
                    
                    # Update class label count
                    class_label_map[class_id].count += 1
                    class_label_map[class_id].save(update_fields=['count'])
                    
                    total_detections += 1
                
                images_ready += 1
                batch.total_images = images_ready
                update_progress(
                    images_ready=images_ready,
                    total_detections=total_detections
                )
            
            # Run inference with callbacks
            inference_results = run_yolo_inference_batch(
                model_path=yolo_model.file_path if yolo_model else None,
                images_dir=frames_dir,
                output_dir=output_dir,
                conf_threshold=0.25,
                progress_callback=inference_progress_callback,
                image_callback=image_processed_callback
            )
            
            # Step 5: Finalize
            batch.status = 'processing'
            batch.progress_message = 'Finalizing batch...'
            update_progress(stage='processing')
            
            # Cleanup staging and frames directories
            shutil.rmtree(staging_dir, ignore_errors=True)
            shutil.rmtree(frames_dir, ignore_errors=True)
            
            # Calculate elapsed time
            elapsed = time.time() - start_time
            
            # Done
            batch.status = 'ready'
            batch.progress_message = f'Batch ready! {images_ready} images, {total_detections} detections'
            progress['stage'] = 'complete'
            progress['elapsed_seconds'] = round(elapsed, 1)
            batch.processing_progress = progress
            batch.save()
            
            batch.processing_progress = progress
            batch.save()
            
        except Exception as e:
            import traceback
            traceback.print_exc()
            try:
                batch = Batch.objects.get(id=batch_id)
                batch.status = 'failed'
                batch.error_message = str(e)
                batch.progress_message = 'Processing failed'
                batch.processing_progress = {
                    **batch.processing_progress,
                    'stage': 'failed',
                    'error': str(e)
                }
                batch.save()
            except:
                pass
    
    @action(detail=False, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def create_from_file(self, request):
        """Create a new batch from uploaded zip file"""
        # Shallow copy to avoid deepcopying file objects (which Pickle fails on)
        data = {k: v for k, v in request.data.items()}
        if 'class_labels' in data and isinstance(data['class_labels'], str):
            try:
                data['class_labels'] = json.loads(data['class_labels'])
            except:
                pass
                
        serializer = BatchUploadSerializer(data=data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        add_data.target_of(request)  # refuses a wrong "append_to" before the file is used
        # The file comes in the request ("file"), or it was uploaded in pieces before
        # ("upload_id", see core/uploads.py). Big files only work the second way.
        # "upload_ids" is a list: several zips, loose images and label files in one batch.
        uploaded_file = data.get('file')
        upload_ids = uploads.ids_from(request)
        one_zip = False
        if not uploaded_file:
            try:
                metas = uploads.check_all(upload_ids, request.user)
            except uploads.UploadError as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            one_zip = len(metas) == 1 and metas[0]['filename'].lower().endswith('.zip')

        # Create batch record
        batch = add_data.new_batch(
            request,
            project=project_from_request(request),
            name=data['name'],
            gdrive_link='', # Not applicable
            gdrive_id='',   # Not applicable
            local_path='',
            downloaded_by=request.user,
            status='pending',
            progress_message='Initializing upload...'
        )

        # Save file to media/batches/{id}/downloaded_file.zip
        batch_dir = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch.id))
        os.makedirs(batch_dir, exist_ok=True)
        file_path = os.path.join(batch_dir, 'downloaded_file.zip')

        try:
            if uploaded_file:
                with open(file_path, 'wb+') as destination:
                    for chunk in uploaded_file.chunks():
                        destination.write(chunk)
            elif one_zip:
                uploads.take(upload_ids[0], request.user, file_path)
            else:
                # Several files, or loose images: they go into a folder under their own
                # names. The import unpacks the zips among them.
                file_path = os.path.join(batch_dir, 'files')
                uploads.take_many(upload_ids, request.user, file_path)

            batch.local_path = file_path # Point to the zip file for now
            batch.status = 'downloading' # Use downloading state to indicate file is ready to be processed
            batch.progress_message = 'File uploaded successfully'
            batch.save()
            
            # Start background processing
            class_labels = add_data.labels_for(batch, data.get('class_labels', []))
            thread = threading.Thread(
                target=self._process_batch_from_file_async,
                args=(batch.id, file_path, class_labels)
            )
            thread.daemon = True
            thread.start()
            
            return Response(
                BatchDetailSerializer(batch).data,
                status=status.HTTP_201_CREATED
            )
            
        except Exception as e:
            batch.delete()
            return Response(
                {'error': f'File upload failed: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    @action(detail=False, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def create_from_video_file(self, request):
        """Create a new batch from uploaded video/zip file"""
        if self._is_classification_project(request):
            return self._no_video_for_classification()
        # Shallow copy to avoid deepcopying file objects
        data = {k: v for k, v in request.data.items()}
        if 'class_labels' in data and isinstance(data['class_labels'], str):
            try:
                data['class_labels'] = json.loads(data['class_labels'])
            except:
                pass
                
        serializer = VideoBatchUploadSerializer(data=data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        add_data.target_of(request)  # refuses a wrong "append_to" before the file is used
        # "file" in the request, or "upload_id" of a file uploaded in pieces before.
        # "upload_ids" is a list: several videos and zips of videos in one batch.
        uploaded_file = data.get('file')
        upload_ids = uploads.ids_from(request)
        if uploaded_file:
            upload_name = uploaded_file.name
        else:
            try:
                upload_name = uploads.check_all(upload_ids, request.user)[0]['filename']
            except uploads.UploadError as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

        # No yolo_model_id: inference is off, frames come in with no boxes.
        yolo_model, model_error = add_data.model_for(data.get('yolo_model_id'))
        if model_error:
            return Response({'error': model_error}, status=status.HTTP_400_BAD_REQUEST)
        
        # Create batch record
        batch = add_data.new_batch(
            request,
            project=project_from_request(request),
            name=data['name'],
            gdrive_link='', # Not applicable
            gdrive_id='',   # Not applicable
            local_path='',
            batch_type='raw_videos',
            extract_every_n_frames=data.get('extract_every_n_frames', 20),
            yolo_model=yolo_model,
            downloaded_by=request.user,
            status='pending',
            progress_message='Initializing upload...'
        )
        
        # Save file to media/batches/{id}/
        batch_dir = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch.id))
        os.makedirs(batch_dir, exist_ok=True)
        
        # Determine extension
        ext = os.path.splitext(upload_name)[1]
        if not re.fullmatch(r'\.[A-Za-z0-9]{1,8}', ext):
            ext = ''
        file_path = os.path.join(batch_dir, f'uploaded_file{ext}')

        try:
            if uploaded_file:
                with open(file_path, 'wb+') as destination:
                    for chunk in uploaded_file.chunks():
                        destination.write(chunk)
            elif len(upload_ids) == 1:
                uploads.take(upload_ids[0], request.user, file_path)
            else:
                # Several files go into a folder under their own names.
                file_path = os.path.join(batch_dir, 'uploaded')
                uploads.take_many(upload_ids, request.user, file_path)

            batch.local_path = file_path
            batch.status = 'downloading'
            batch.progress_message = 'File uploaded successfully'
            batch.save()
            
            # Start background processing
            class_labels = add_data.labels_for(batch, data.get('class_labels', []))
            if yolo_model is None:
                add_data.labels_without_model(batch, class_labels)
            thread = threading.Thread(
                target=self._process_video_batch_from_file_async,
                args=(batch.id, file_path, yolo_model.id if yolo_model else None, class_labels)
            )
            thread.daemon = True
            thread.start()
            
            return Response(
                BatchDetailSerializer(batch).data,
                status=status.HTTP_201_CREATED
            )
            
        except Exception as e:
            batch.delete()
            return Response(
                {'error': f'File upload failed: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    def _process_video_batch_from_file_async(self, batch_id, file_path, yolo_model_id, class_labels):
        """Process local video file/zip with real-time progress tracking"""
        # This wrapper sets up the environment to reuse the logic from _process_video_batch_async
        # But instead of downloading, it prepares the staging area from the local file
        
        try:
            batch = Batch.objects.get(id=batch_id)
            # No model id: inference is switched off. Frames are saved with no boxes.
            yolo_model = YOLOModel.objects.get(id=yolo_model_id) if yolo_model_id else None
            start_time = time.time()
            
            # Initialize progress tracking
            progress = {
                'stage': 'downloading', # reusing stage names for frontend compatibility
                'started_at': timezone.now().isoformat(),
                'current_video': None,
                'current_video_index': 0,
                'total_frames_extracted': 0,
                'current_frame': 0,
                'total_frames_to_extract': 0,
                'no_model': yolo_model is None,  # inference switched off: frames get no boxes
                'inference_done': 0,
                'inference_total': 0,
                'images_ready': 0,
                'total_detections': 0,
            }
            
            def update_progress(**kwargs):
                nonlocal batch, progress
                progress.update(kwargs)
                batch.processing_progress = progress
                batch.save(update_fields=['processing_progress', 'progress_message', 'status', 
                                          'total_videos', 'processed_videos', 'total_images'])
            
            # Skip download step, go straight to extraction/setup
            # Need to setup directories similar to _download_gdrive_videos
            download_dir = os.path.dirname(file_path)
            staging_dir = os.path.join(download_dir, 'staging')
            frames_dir = os.path.join(download_dir, 'frames')
            output_dir = os.path.join(download_dir, 'output')

            os.makedirs(staging_dir, exist_ok=True)
            os.makedirs(frames_dir, exist_ok=True)
            os.makedirs(output_dir, exist_ok=True)

            # Several uploaded files: a folder of videos and zips of videos.
            if os.path.isdir(file_path):
                batch.status = 'extracting'
                batch.progress_message = 'Preparing the uploaded files...'
                update_progress(stage='extracting')
                batch.save()
                for name in sorted(os.listdir(file_path)):
                    path = os.path.join(file_path, name)
                    if name.lower().endswith('.zip'):
                        try:
                            with zipfile.ZipFile(path, 'r') as zip_ref:
                                # Its own folder, so two zips can hold files with the same name.
                                zip_ref.extractall(os.path.join(staging_dir, os.path.splitext(name)[0]))
                        except zipfile.BadZipFile:
                            raise Exception(f"Invalid zip file: {name}")
                        os.remove(path)
                    else:
                        shutil.move(path, os.path.join(staging_dir, name))
            # Check if zip or video file
            elif file_path.lower().endswith('.zip'):
                batch.status = 'extracting'
                batch.progress_message = 'Extracting zip file...'
                update_progress(stage='extracting') # Map to extracting or keep downloading?
                batch.save()
                
                try:
                    with zipfile.ZipFile(file_path, 'r') as zip_ref:
                        zip_ref.extractall(staging_dir)
                    # The zip can be tens of GB and is not needed any more.
                    os.remove(file_path)
                except zipfile.BadZipFile:
                    raise Exception("Invalid zip file")
            else:
                # It's a video file, move/copy it to staging
                filename = os.path.basename(file_path)
                shutil.copy(file_path, os.path.join(staging_dir, filename))
                
            batch.local_path = download_dir # Ensure this points to the right place
            batch.save()
            
            # Now continue with the standard logic...
            # We can refactor the common logic into a separate method, but for now copying the relevant parts
            # from _process_video_batch_async ensures we don't break existing gdrive flow
            
             # Step 2: Analyze and split frames
            batch.status = 'splitting_frames'
            batch.progress_message = 'Analyzing videos...'
            update_progress(stage='splitting_frames')
            
            # Get all video files
            video_files = get_video_files(staging_dir)
            batch.total_videos = len(video_files)
            batch.save()
            
            if not video_files:
                raise Exception("No video files found in the upload")
            
            # Calculate total frames
            total_frames_to_extract = count_frames_to_extract(video_files, batch.extract_every_n_frames)
            update_progress(
                total_frames_to_extract=total_frames_to_extract,
                current_video_index=0
            )
            
            # Extract frames
            all_frame_paths = []
            total_frames_extracted = 0
            
            for idx, video_path in enumerate(video_files):
                video_name = os.path.splitext(os.path.basename(video_path))[0]
                video_info = get_video_info(video_path)
                
                batch.progress_message = f'Splitting: {video_name} ({idx + 1}/{len(video_files)})'
                batch.processed_videos = idx
                update_progress(
                    current_video=video_name,
                    current_video_index=idx + 1,
                    current_frame=0,
                    video_total_frames=video_info['total_frames']
                )
                
                def frame_progress_callback(current_frame, total_frames, saved_count):
                    nonlocal total_frames_extracted
                    batch.progress_message = f'Splitting: {video_name} - Frame {current_frame}/{total_frames}'
                    update_progress(
                        current_frame=current_frame,
                        total_frames_extracted=total_frames_extracted + saved_count
                    )
                
                frame_paths = extract_frames_from_video(
                    video_path=video_path,
                    output_dir=frames_dir,
                    video_name=video_name,
                    extract_every_n_frames=batch.extract_every_n_frames,
                    progress_callback=frame_progress_callback
                )
                
                all_frame_paths.extend(frame_paths)
                total_frames_extracted += len(frame_paths)
            
            batch.processed_videos = len(video_files)
            batch.progress_message = f'Extracted {total_frames_extracted} frames from {len(video_files)} videos'
            update_progress(
                total_frames_extracted=total_frames_extracted,
                inference_total=total_frames_extracted
            )
            
            # Step 3: Create class labels match logic from existing
            default_colors = [
                '#DC143C', '#00CED1', '#4169E1', '#FFD700', '#DA70D6',
                '#00FA9A', '#FF8C00', '#9370DB', '#FF1493', '#32CD32',
                '#1E90FF', '#FF4500', '#FF69B4', '#00FF7F', '#8A2BE2'
            ]
            
            class_label_map = {}
            if yolo_model and yolo_model.class_names:
                for class_id, class_name in enumerate(yolo_model.class_names):
                    label, created = ClassLabel.objects.get_or_create(
                        batch=batch,
                        class_id=class_id,
                        defaults={
                            'name': class_name,
                            'color': default_colors[class_id % len(default_colors)],
                            'count': 0
                        }
                    )
                    class_label_map[class_id] = label
            
            # Step 4: Run YOLO inference
            batch.status = 'inferencing'
            batch.progress_message = 'Running YOLO inference...' if yolo_model else 'Saving frames (inference is off)...'
            batch.local_path = output_dir
            update_progress(stage='inferencing', inference_done=0)
            
            images_ready = 0
            total_detections = 0
            
            def inference_progress_callback(current_idx, total, filename):
                batch.progress_message = f'{"Inference" if yolo_model else "Saving"}: {filename} ({current_idx}/{total})'
                update_progress(
                    inference_done=current_idx,
                    current_file=filename
                )
            
            def image_processed_callback(result):
                nonlocal images_ready, total_detections, class_label_map
                
                image = Image.objects.create(
                    batch=batch,
                    filename=result['filename'],
                    file_path=result['image_path'],
                    annotation_path=result['annotation_path'],
                    width=result['width'],
                    height=result['height'],
                    status='inferred'
                )
                
                # Upload to R2 storage (non-blocking, keeps local copy for now)
                upload_image_to_r2(image, delete_local=True)
                
                for det in result['detections']:
                    class_id = det['class_id']
                    if class_id not in class_label_map:
                        class_name = result['class_names'].get(class_id, f'Class_{class_id}')
                        label, created = ClassLabel.objects.get_or_create(
                            batch=batch,
                            class_id=class_id,
                            defaults={
                                'name': class_name,
                                'color': default_colors[class_id % len(default_colors)],
                                'count': 0
                            }
                        )
                        class_label_map[class_id] = label
                    
                    Annotation.objects.create(
                        image=image,
                        class_label=class_label_map[class_id],
                        x_center=det['x_center'],
                        y_center=det['y_center'],
                        width=det['width'],
                        height=det['height']
                    )
                    
                    class_label_map[class_id].count += 1
                    class_label_map[class_id].save(update_fields=['count'])
                    
                    total_detections += 1
                
                images_ready += 1
                batch.total_images = images_ready
                update_progress(
                    images_ready=images_ready,
                    total_detections=total_detections
                )
            
            inference_results = run_yolo_inference_batch(
                model_path=yolo_model.file_path if yolo_model else None,
                images_dir=frames_dir,
                output_dir=output_dir,
                conf_threshold=0.25,
                progress_callback=inference_progress_callback,
                image_callback=image_processed_callback
            )
            
            # Step 5: Finalize
            batch.status = 'processing'
            batch.progress_message = 'Finalizing batch...'
            update_progress(stage='processing')
            
            shutil.rmtree(staging_dir, ignore_errors=True)
            shutil.rmtree(frames_dir, ignore_errors=True)
            # Optionally remove the original uploaded file to save space
            # if os.path.exists(file_path):
            #     os.remove(file_path)
            
            elapsed = time.time() - start_time
            
            batch.status = 'ready'
            batch.progress_message = f'Batch ready! {images_ready} images, {total_detections} detections'
            progress['stage'] = 'complete'
            progress['elapsed_seconds'] = round(elapsed, 1)
            batch.processing_progress = progress
            batch.save()
            
        except Exception as e:
            import traceback
            traceback.print_exc()
            try:
                batch = Batch.objects.get(id=batch_id)
                batch.status = 'failed'
                batch.error_message = str(e)
                batch.progress_message = 'Processing failed'
                batch.processing_progress = {
                    **batch.processing_progress,
                    'stage': 'failed',
                    'error': str(e)
                }
                batch.save()
            except:
                pass
    
    def _process_batch_from_file_async(self, batch_id, file_path, class_labels):
        """Process batch execution from local zip file"""
        try:
            batch = Batch.objects.get(id=batch_id)
            
            batch.status = 'extracting'
            batch.progress_message = 'Extracting zip file...'
            batch.save()
            
            if os.path.isdir(file_path):
                # Several uploaded files: loose images and label files stay where they are.
                # Each zip among them is unpacked into a folder with its own name, so two
                # zips can hold files with the same name.
                download_dir = file_path
                to_extract = [
                    (os.path.join(file_path, name), os.path.join(file_path, os.path.splitext(name)[0]))
                    for name in sorted(os.listdir(file_path)) if name.lower().endswith('.zip')
                ]
            else:
                download_dir = os.path.dirname(file_path)
                to_extract = [(file_path, download_dir)]

            for zip_path, target_dir in to_extract:
                try:
                    with zipfile.ZipFile(zip_path, 'r') as zip_ref:
                        zip_ref.extractall(target_dir)
                except zipfile.BadZipFile:
                    raise Exception(
                        "Invalid zip file" if len(to_extract) == 1
                        else f"Invalid zip file: {os.path.basename(zip_path)}"
                    )
                # The zip can be tens of GB and is not needed any more.
                try:
                    os.remove(zip_path)
                except OSError:
                    pass

            # Update status to processing
            batch.status = 'processing'
            batch.progress_message = 'Processing images and annotations...'
            batch.save()
            
            # Process images and annotations using existing logic
            # This relies on _process_batch being available and working on batch.local_path (download_dir)
            
            # Important: _process_batch expects batch.local_path to be the directory containing images
            # Currently batch.local_path in create_from_file points to the zip file.
            # We need to update it to download_dir
            batch.local_path = download_dir
            batch.save()
            
            self._process_batch(batch, class_labels)
            
            # Done
            batch.status = 'ready'
            batch.progress_message = 'Batch ready for annotation'
            batch.save()
            
        except Exception as e:
            try:
                batch = Batch.objects.get(id=batch_id)
                batch.status = 'failed'
                batch.error_message = str(e)
                batch.progress_message = 'Processing failed'
                batch.save()
            except:
                pass

    def _download_gdrive_videos(self, gdrive_id, batch_id):
        """Download video files or zip containing videos from GDrive - supports folders"""
        download_dir = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch_id))
        staging_dir = os.path.join(download_dir, 'staging')
        os.makedirs(staging_dir, exist_ok=True)
        
        batch = Batch.objects.get(id=batch_id)
        is_folder = self._is_gdrive_folder(batch.gdrive_link)
        
        if is_folder:
            # Download entire folder from Google Drive
            batch.progress_message = 'Downloading folder from Google Drive...'
            batch.save()
            
            folder_url = f"https://drive.google.com/drive/folders/{gdrive_id}"
            
            try:
                # Download the folder directly to staging dir
                downloaded_files = gdown.download_folder(
                    url=folder_url,
                    output=staging_dir,
                    quiet=False,
                    use_cookies=True
                )
                
                if not downloaded_files:
                    raise Exception("Failed to download any files from Google Drive folder")
                
                batch.progress_message = f'Downloaded {len(downloaded_files)} files from folder'
                batch.save()
                
            except Exception as e:
                raise Exception(f"Failed to download folder from Google Drive. If on a server, ensure permissions are 'Anyone with link' or try adding a cookies.txt. Error: {str(e)}")
            
            return download_dir
        else:
            # Download as single file
            url = f"https://drive.google.com/uc?id={gdrive_id}"
            
            batch.progress_message = 'Downloading from Google Drive...'
            batch.save()
            
            # First try to download as a single file
            temp_path = os.path.join(download_dir, 'temp_download')
            gdown.download(url, temp_path, quiet=False, fuzzy=True)
            
            if not os.path.exists(temp_path):
                raise Exception("Failed to download from Google Drive")
            
            # Check if it's a zip file
            try:
                with zipfile.ZipFile(temp_path, 'r') as zip_ref:
                    batch.status = 'extracting'
                    batch.progress_message = 'Extracting zip file...'
                    batch.save()
                    zip_ref.extractall(staging_dir)
                os.remove(temp_path)
            except zipfile.BadZipFile:
                # Not a zip, check if it's a video file
                video_extensions = ['.mp4', '.avi', '.mov', '.mkv', '.flv', '.wmv', '.webm']
                # Try to detect file type
                detected_ext = None
                for ext in video_extensions:
                    # Simple check - in production you'd use magic numbers
                    if temp_path.lower().endswith(ext):
                        detected_ext = ext
                        break
                
                if detected_ext is None:
                    # Default to mp4
                    detected_ext = '.mp4'
                
                # Move to staging with proper extension
                video_path = os.path.join(staging_dir, f'video{detected_ext}')
                shutil.move(temp_path, video_path)
            
            return download_dir
    
    def _process_batch_async(self, batch_id, gdrive_id, class_labels):
        """Process batch download and extraction in background"""
        try:
            batch = Batch.objects.get(id=batch_id)
            
            # Update status to downloading
            batch.status = 'downloading'
            batch.progress_message = 'Downloading zip file from Google Drive...'
            batch.save()
            
            # Download from GDrive
            download_path = self._download_gdrive(gdrive_id, batch_id)
            batch.local_path = download_path
            batch.save()
            
            # Update status to processing
            batch.status = 'processing'
            batch.progress_message = 'Processing images and annotations...'
            batch.save()
            
            # Process images and annotations
            self._process_batch(batch, class_labels)
            
            # Done
            batch.status = 'ready'
            batch.progress_message = 'Batch ready for annotation'
            batch.save()
            
        except Exception as e:
            try:
                batch = Batch.objects.get(id=batch_id)
                batch.status = 'failed'
                batch.error_message = str(e)
                batch.progress_message = 'Download failed'
                batch.save()
            except:
                pass
    
    def _extract_gdrive_id(self, link):
        """Extract GDrive file/folder ID from various link formats"""
        patterns = [
            r'drive\.google\.com/drive/folders/([a-zA-Z0-9_-]+)',
            r'drive\.google\.com/file/d/([a-zA-Z0-9_-]+)',
            r'drive\.google\.com/open\?id=([a-zA-Z0-9_-]+)',
            r'id=([a-zA-Z0-9_-]+)',
        ]
        for pattern in patterns:
            match = re.search(pattern, link)
            if match:
                return match.group(1)
        return None
    
    def _is_gdrive_folder(self, link):
        """Check if the GDrive link is for a folder"""
        folder_patterns = [
            r'drive\.google\.com/drive/folders/',
            r'drive\.google\.com/drive/u/\d+/folders/',
        ]
        for pattern in folder_patterns:
            if re.search(pattern, link):
                return True
        return False
    
    def _download_gdrive(self, gdrive_id, batch_id):
        """Download from GDrive - supports both folders and zip files"""
        download_dir = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch_id))
        os.makedirs(download_dir, exist_ok=True)
        
        batch = Batch.objects.get(id=batch_id)
        is_folder = self._is_gdrive_folder(batch.gdrive_link)
        
        if is_folder:
            # Download entire folder from Google Drive
            batch.progress_message = 'Downloading folder from Google Drive...'
            batch.save()
            
            folder_url = f"https://drive.google.com/drive/folders/{gdrive_id}"
            
            try:
                # Download the folder - gdown.download_folder returns list of downloaded files
                downloaded_files = gdown.download_folder(
                    url=folder_url,
                    output=download_dir,
                    quiet=False,
                    use_cookies=True
                )
                
                if not downloaded_files:
                    raise Exception("Failed to download any files from Google Drive folder")
                
                batch.progress_message = f'Downloaded {len(downloaded_files)} files from folder'
                batch.save()
                
            except Exception as e:
                raise Exception(f"Failed to download folder from Google Drive. If on a server, ensure permissions are 'Anyone with link' or try adding a cookies.txt. Error: {str(e)}")
            
            batch.progress_message = 'Download complete'
            batch.save()
            
            return download_dir
        else:
            # Download as file (zip or other)
            url = f"https://drive.google.com/uc?id={gdrive_id}"
            temp_path = os.path.join(download_dir, 'temp_download')
            
            batch.progress_message = 'Downloading file from Google Drive...'
            batch.save()
            
            # Download the file
            gdown.download(url, temp_path, quiet=False, fuzzy=True)
            
            if not os.path.exists(temp_path):
                raise Exception("Failed to download file from Google Drive")
            
            # Check if it's a zip file
            try:
                with zipfile.ZipFile(temp_path, 'r') as zip_ref:
                    # Update status to extracting
                    batch.status = 'extracting'
                    batch.progress_message = 'Extracting zip file...'
                    batch.save()
                    
                    # Get list of files
                    file_list = zip_ref.namelist()
                    total_files = len(file_list)
                    
                    batch.progress_message = f'Extracting {total_files} files...'
                    batch.save()
                    
                    zip_ref.extractall(download_dir)
                
                # Remove zip file after extraction
                os.remove(temp_path)
                
            except zipfile.BadZipFile:
                # Not a zip file - could be a single image or other file
                # Try to detect file type and handle appropriately
                batch.progress_message = 'Processing downloaded file...'
                batch.save()
                
                # Check for image files
                image_extensions = ['.jpg', '.jpeg', '.png', '.bmp', '.webp']
                detected_ext = None
                
                # Try to determine file type from header/content
                try:
                    from PIL import Image as PILImageCheck
                    with PILImageCheck.open(temp_path) as img:
                        format_to_ext = {'JPEG': '.jpg', 'PNG': '.png', 'BMP': '.bmp', 'WEBP': '.webp'}
                        detected_ext = format_to_ext.get(img.format, '.jpg')
                except:
                    # Not an image, leave as is
                    pass
                
                if detected_ext:
                    # Move to proper location with correct extension
                    final_path = os.path.join(download_dir, f'image{detected_ext}')
                    shutil.move(temp_path, final_path)
                else:
                    # Move to download dir with original name if we can't detect
                    final_path = os.path.join(download_dir, 'downloaded_file')
                    shutil.move(temp_path, final_path)
            
            batch.progress_message = 'Download complete'
            batch.save()
            
            return download_dir
    
    def _is_classification_project(self, request):
        project = project_from_request(request)
        return project is not None and project.task_type == 'classification'

    def _no_video_for_classification(self):
        # Video batches run a box detection model on the frames. That is for detection only.
        return Response(
            {'error': 'Video batches run a detection model. Use an image batch in a classification project.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    def _process_batch(self, batch, provided_labels):
        """Process downloaded images and annotations"""
        batch_path = Path(batch.local_path)
        
        # Find all image files
        image_extensions = {'.jpg', '.jpeg', '.png', '.bmp', '.webp'}
        image_files = []
        
        for file in batch_path.rglob('*'):
            if file.suffix.lower() in image_extensions:
                image_files.append(file)
        
        # Track class distribution
        class_counts = {}
        
        for img_file in image_files:
            # Get image dimensions
            try:
                with PILImage.open(img_file) as img:
                    width, height = img.size
            except Exception:
                width, height = 0, 0
            
            # Create image record
            image = Image.objects.create(
                batch=batch,
                filename=img_file.name,
                file_path=str(img_file),
                width=width,
                height=height,
                status='inferred'
            )
            
            # Upload to R2 storage (non-blocking, keeps local copy for now)
            upload_image_to_r2(image, delete_local=True)
            
            # Look for annotation file
            annotation_file = img_file.with_suffix('.txt')
            if annotation_file.exists():
                image.annotation_path = str(annotation_file)
                image.save()
                
                # Parse annotations and count classes
                with open(annotation_file, 'r') as f:
                    for line in f:
                        parts = line.strip().split()
                        if len(parts) >= 5:
                            class_id = int(parts[0])
                            class_counts[class_id] = class_counts.get(class_id, 0) + 1
        
        batch.total_images = len(image_files)
        batch.save()
        
        # Create class labels
        default_colors = [
            '#DC143C', '#00CED1', '#4169E1', '#FFD700', '#DA70D6',
            '#00FA9A', '#FF8C00', '#9370DB', '#FF1493', '#32CD32',
            '#1E90FF', '#FF4500', '#FF69B4', '#00FF7F', '#8A2BE2'
        ]
        
        # Use provided labels or create defaults
        label_map = {l['class_id']: l for l in provided_labels} if provided_labels else {}
        
        for class_id, count in sorted(class_counts.items()):
            label_info = label_map.get(class_id, {})
            ClassLabel.objects.create(
                batch=batch,
                class_id=class_id,
                name=label_info.get('name', f'Class_{class_id}'),
                color=label_info.get('color', default_colors[class_id % len(default_colors)]),
                count=count
            )
        
        # Load annotations into database
        self._load_annotations(batch)

        # Classification: create the classes from the form, and read classes from folder names.
        if batch.task_type == 'classification':
            labels_from_folders(batch, provided_labels)

    def _load_annotations(self, batch):
        """Load existing annotations from txt files into database"""
        for image in batch.images.all():
            if not image.annotation_path or not os.path.exists(image.annotation_path):
                continue
            
            with open(image.annotation_path, 'r') as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) >= 5:
                        class_id = int(parts[0])
                        x_center = float(parts[1])
                        y_center = float(parts[2])
                        width = float(parts[3])
                        height = float(parts[4])
                        
                        try:
                            class_label = ClassLabel.objects.get(batch=batch, class_id=class_id)
                            Annotation.objects.create(
                                image=image,
                                class_label=class_label,
                                x_center=x_center,
                                y_center=y_center,
                                width=width,
                                height=height
                            )
                        except ClassLabel.DoesNotExist:
                            pass
    
    @action(detail=True, methods=['post'])
    def update_labels(self, request, pk=None):
        """Rename, recolor or add class labels for a batch (admins only)"""
        batch = self.get_object()

        # Only data admins and above can change the class list.
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and above can edit classes'},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = ClassLabelUpdateSerializer(data=request.data)

        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        # Clean the input first, so a bad row does not leave a half saved list.
        cleaned = []
        seen_ids = set()
        for label_data in serializer.validated_data['labels']:
            try:
                class_id = int(label_data['class_id'])
            except (KeyError, TypeError, ValueError):
                return Response(
                    {'error': 'Each label needs a numeric class_id'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            if class_id < 0 or class_id in seen_ids:
                return Response(
                    {'error': f'Class ID {class_id} is negative or repeated'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            seen_ids.add(class_id)
            name = str(label_data.get('name') or '').strip() or f"Class_{class_id}"
            cleaned.append((class_id, name[:100], label_data.get('color') or '#00FF00'))

        existing_ids = set(batch.class_labels.values_list('class_id', flat=True))

        # Existing class IDs are updated. IDs the batch does not have are added.
        for class_id, name, color in cleaned:
            if class_id in existing_ids:
                ClassLabel.objects.filter(batch=batch, class_id=class_id).update(
                    name=name, color=color
                )
            else:
                ClassLabel.objects.create(
                    batch=batch, class_id=class_id, name=name, color=color
                )

        return Response(BatchDetailSerializer(batch).data)
    
    @action(detail=True, methods=['post'])
    def mark_completed(self, request, pk=None):
        """Mark batch as completed"""
        batch = self.get_object()
        batch.status = 'completed'
        batch.save()
        return Response(BatchDetailSerializer(batch).data)
    
    @action(detail=True, methods=['get'])
    def download_status(self, request, pk=None):
        """Get download/processing status for polling with detailed progress"""
        return Response(self._status_payload(self.get_object()))

    @action(detail=True, methods=['get'])
    def add_data_status(self, request, pk=None):
        """Progress of one "add data" job of this batch: ?job=<id>. Same shape as download_status."""
        job = add_data.job_of(self.get_object(), request.query_params.get('job'))
        return Response(add_data.status_of(job, self._status_payload(job)))

    @action(detail=True, methods=['get'])
    def add_data_jobs(self, request, pk=None):
        """The "add data" jobs of this batch that still run, or that failed in the last day."""
        return Response(add_data.open_jobs(self.get_object()))

    @action(detail=True, methods=['get'])
    def move_targets(self, request, pk=None):
        """The batches that images of this batch can move to: a short list for the picker.

        Same kind of project (boxes or classification), not this batch, not importing.
        """
        batch = self.get_object()
        classification = batch.task_type == 'classification'
        others = Batch.objects.filter(is_deleted=False, append_to__isnull=True).exclude(pk=batch.pk).exclude(
            status__in=add_data.IMPORTING)
        if classification:
            others = others.filter(project__task_type='classification')
        else:
            others = others.exclude(project__task_type='classification')
        return Response([
            {'id': b['id'], 'name': b['name'], 'project': b['project_id'],
             'project_name': b['project__name'] or '', 'total_images': b['total_images'],
             'same_project': b['project_id'] == batch.project_id}
            for b in others.order_by('project__name', 'name').values(
                'id', 'name', 'project_id', 'project__name', 'total_images')
        ])

    def _status_payload(self, batch):
        # Get processing progress or empty dict
        progress = batch.processing_progress or {}

        return {
            'id': batch.id,
            'name': batch.name,
            'status': batch.status,
            'batch_type': batch.batch_type,
            'progress_message': batch.progress_message,
            'error_message': batch.error_message,
            'total_images': batch.total_images,
            'total_videos': batch.total_videos,
            'processed_videos': batch.processed_videos,
            # Detailed progress for video batches. Extra fields (like the R2 import's
            # per-video list and speeds) are passed through as they are.
            'progress': {
                **progress,
                'stage': progress.get('stage', batch.status),
                'current_video': progress.get('current_video'),
                'current_video_index': progress.get('current_video_index', 0),
                'total_frames_extracted': progress.get('total_frames_extracted', 0),
                'total_frames_to_extract': progress.get('total_frames_to_extract', 0),
                'current_frame': progress.get('current_frame', 0),
                'inference_done': progress.get('inference_done', 0),
                'inference_total': progress.get('inference_total', 0),
                'images_ready': progress.get('images_ready', 0),
                'total_detections': progress.get('total_detections', 0),
                'current_file': progress.get('current_file'),
                'started_at': progress.get('started_at'),
                'elapsed_seconds': progress.get('elapsed_seconds'),
            }
        }

    @action(detail=True, methods=['post'])
    def download_to_server(self, request, pk=None):
        """Download batch images and annotations to a server folder."""
        batch = self.get_object()

        # Only admins can download
        if request.user.role not in ('super_admin', 'ml_engineer', 'data_admin'):
            return Response(
                {'error': 'Only admins can download batches to server'},
                status=status.HTTP_403_FORBIDDEN
            )

        export_name = request.data.get('name', '').strip()
        if not export_name:
            export_name = batch.name

        # Whether to also create a zip for local download
        download_locally = request.data.get('download_locally', True)

        # Optional: selective download by image IDs or filters
        image_ids = request.data.get('image_ids')
        filters = request.data.get('filters')

        # Sanitize name: replace non-alphanumeric (except dash/underscore) with underscore
        safe_name = re.sub(r'[^\w\-]', '_', export_name)
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        folder_name = f"{safe_name}_{timestamp}"
        folder_path = os.path.join('/downloads', folder_name)

        # Resolve IDs upfront before spawning thread. Same order as the export (file name).
        resolved_image_ids = list(
            self._export_scope(batch, image_ids, filters).order_by('filename').values_list('id', flat=True))

        # Optional: export only a part of the scope (a percent or a size limit, worked out
        # into a number of images by the dialog).
        limit_count = request.data.get('limit_count')
        if limit_count not in (None, ''):
            try:
                limit_count = int(limit_count)
            except (TypeError, ValueError):
                return Response({'error': 'limit_count must be a whole number'},
                                status=status.HTTP_400_BAD_REQUEST)
            pick = request.data.get('pick') or 'spread'
            if pick not in workload.PICKS:
                return Response({'error': f'pick must be one of {", ".join(workload.PICKS)}'},
                                status=status.HTTP_400_BAD_REQUEST)
            resolved_image_ids = workload.pick_subset(resolved_image_ids, limit_count, pick)
        total_images = len(resolved_image_ids)

        if total_images == 0:
            return Response(
                {'error': 'No matching images to download'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Check if an export is already in progress
        progress = batch.processing_progress or {}
        if progress.get('export_stage') in ('downloading', 'zipping'):
            return Response(
                {'error': 'An export is already in progress for this batch'},
                status=status.HTTP_409_CONFLICT
            )

        # Create target folder structure
        try:
            os.makedirs(os.path.join(folder_path, 'images'), exist_ok=True)
            os.makedirs(os.path.join(folder_path, 'labels'), exist_ok=True)
        except OSError as e:
            return Response(
                {'error': f'Cannot create folder: {e}'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Initialize export progress
        batch.processing_progress = {
            **(batch.processing_progress or {}),
            'export_stage': 'downloading',
            'export_current': 0,
            'export_total': total_images,
            'export_current_file': '',
            'export_folder': folder_path,
            'export_errors': 0,
            'export_zip_path': '',
        }
        batch.save(update_fields=['processing_progress'])

        # Start background thread
        thread = threading.Thread(
            target=self._download_batch_to_server_async,
            args=(batch.id, folder_path, download_locally, resolved_image_ids)
        )
        thread.daemon = True
        thread.start()

        return Response({
            'message': 'Export started',
            'total_images': total_images,
            'folder_path': folder_path,
        })

    def _export_scope(self, batch, image_ids=None, filters=None):
        """The images an export covers: chosen ids, else the filters, else the whole batch."""
        image_qs = batch.images.filter(is_active=True)
        if image_ids:
            image_qs = image_qs.filter(id__in=image_ids)
        elif filters:
            image_qs = self._apply_image_filters_from_dict(image_qs, filters)
        return image_qs

    @action(detail=True, methods=['post'])
    def export_estimate(self, request, pk=None):
        """How many images an export scope has, and about how big they are.

        Body: the same image_ids / filters as download_to_server. Answers count,
        avg_bytes and total_bytes (both null when no file could be measured).
        """
        batch = self.get_object()
        if request.user.role not in ('super_admin', 'ml_engineer', 'data_admin'):
            return Response({'error': 'Only admins can export batches'}, status=status.HTTP_403_FORBIDDEN)
        paths = list(self._export_scope(batch, request.data.get('image_ids'), request.data.get('filters'))
                     .order_by('filename').values_list('file_path', flat=True))
        avg = workload.estimate_bytes(paths)
        return Response({
            'count': len(paths),
            'avg_bytes': round(avg) if avg else None,
            'total_bytes': round(avg * len(paths)) if avg else None,
        })

    def _download_batch_to_server_async(self, batch_id, folder_path, create_zip=False, image_ids=None):
        """Background worker to download batch images and generate YOLO annotations."""
        import django
        django.db.connections.close_all()

        try:
            batch = Batch.objects.get(id=batch_id)
            images_folder = os.path.join(folder_path, 'images')
            labels_folder = os.path.join(folder_path, 'labels')

            image_qs = batch.images.filter(is_active=True)
            if image_ids is not None:
                image_qs = image_qs.filter(id__in=image_ids)
            image_qs = image_qs.order_by('filename')
            total = image_qs.count()
            errors = 0

            # Classification: one folder per class, plus labels.csv (file name, class).
            # There are no box label files, so the detection folders are not used.
            is_classification = batch.task_type == 'classification'
            csv_rows = []
            if is_classification:
                for unused in (images_folder, labels_folder):
                    if os.path.isdir(unused) and not os.listdir(unused):
                        os.rmdir(unused)
                image_qs = image_qs.select_related('class_label')

            # Phase 1: Download images and generate labels together
            for idx, img in enumerate(image_qs.iterator()):
                current_file = img.filename
                try:
                    dest_path = os.path.join(images_folder, img.filename)
                    if is_classification:
                        class_folder = safe_folder_name(img.class_label.name) if img.class_label_id else NO_CLASS_FOLDER
                        os.makedirs(os.path.join(folder_path, class_folder), exist_ok=True)
                        dest_path = os.path.join(folder_path, class_folder, img.filename)
                        csv_rows.append((
                            img.filename,
                            img.class_label.class_id if img.class_label_id else '',
                            img.class_label.name if img.class_label_id else '',
                            img.status,
                        ))

                    # Download image
                    if img.s3_key and r2_storage.is_configured():
                        if not r2_storage.download_file(img.s3_key, dest_path):
                            logger.error(f"Failed to download from R2: {img.s3_key}")
                            errors += 1
                    elif img.file_path and os.path.exists(img.file_path):
                        shutil.copy2(img.file_path, dest_path)
                    else:
                        logger.warning(f"No source for image: {img.filename}")
                        errors += 1

                    # Generate label file (detection only)
                    if not is_classification:
                        annotations = img.annotations.select_related('class_label').all()
                        label_filename = os.path.splitext(img.filename)[0] + '.txt'
                        label_path = os.path.join(labels_folder, label_filename)
                        with open(label_path, 'w') as f:
                            for ann in annotations:
                                f.write(ann.to_yolo_format() + '\n')

                except Exception as e:
                    logger.error(f"Error processing {current_file}: {e}")
                    errors += 1

                # Update progress
                batch.refresh_from_db(fields=['processing_progress'])
                progress = batch.processing_progress or {}
                progress.update({
                    'export_stage': 'downloading',
                    'export_current': idx + 1,
                    'export_total': total,
                    'export_current_file': current_file,
                    'export_errors': errors,
                })
                batch.processing_progress = progress
                batch.save(update_fields=['processing_progress'])

            # Phase 2: Generate classes.txt
            class_labels = batch.class_labels.all().order_by('class_id')
            classes_path = os.path.join(folder_path, 'classes.txt')
            with open(classes_path, 'w') as f:
                for cl in class_labels:
                    f.write(cl.name + '\n')
            if is_classification:
                import csv
                with open(os.path.join(folder_path, 'labels.csv'), 'w', newline='') as f:
                    writer = csv.writer(f)
                    writer.writerow(['filename', 'class_id', 'class_name', 'status'])
                    writer.writerows(csv_rows)

            # Phase 3: Create zip if requested (for local download)
            zip_path = ''
            if create_zip:
                batch.refresh_from_db(fields=['processing_progress'])
                progress = batch.processing_progress or {}
                progress.update({
                    'export_stage': 'zipping',
                    'export_current_file': 'Creating zip archive...',
                })
                batch.processing_progress = progress
                batch.save(update_fields=['processing_progress'])

                zip_path = folder_path.rstrip('/') + '.zip'
                with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_STORED) as zf:
                    for root, dirs, files in os.walk(folder_path):
                        for file in files:
                            file_path = os.path.join(root, file)
                            arcname = os.path.relpath(file_path, os.path.dirname(folder_path))
                            zf.write(file_path, arcname)

                logger.info(f"Batch {batch_id} zip created: {zip_path} ({os.path.getsize(zip_path)} bytes)")

            # Mark completed
            batch.refresh_from_db(fields=['processing_progress'])
            progress = batch.processing_progress or {}
            progress.update({
                'export_stage': 'completed',
                'export_current': total,
                'export_total': total,
                'export_current_file': '',
                'export_errors': errors,
                'export_zip_path': zip_path,
            })
            batch.processing_progress = progress
            batch.save(update_fields=['processing_progress'])
            logger.info(f"Batch {batch_id} export completed to {folder_path} ({errors} errors)")

        except Exception as e:
            logger.error(f"Batch {batch_id} export failed: {e}")
            try:
                batch = Batch.objects.get(id=batch_id)
                batch.refresh_from_db(fields=['processing_progress'])
                progress = batch.processing_progress or {}
                progress.update({
                    'export_stage': 'failed',
                    'export_error_message': str(e),
                })
                batch.processing_progress = progress
                batch.save(update_fields=['processing_progress'])
            except Exception:
                pass

    @action(detail=True, methods=['get'])
    def server_download_status(self, request, pk=None):
        """Get export/download-to-server progress."""
        batch = self.get_object()
        progress = batch.processing_progress or {}

        return Response({
            'export_stage': progress.get('export_stage', 'idle'),
            'export_current': progress.get('export_current', 0),
            'export_total': progress.get('export_total', 0),
            'export_current_file': progress.get('export_current_file', ''),
            'export_folder': progress.get('export_folder', ''),
            'export_errors': progress.get('export_errors', 0),
            'export_error_message': progress.get('export_error_message', ''),
            'export_zip_ready': bool(progress.get('export_zip_path')),
        })

    @action(detail=True, methods=['get'])
    def download_zip(self, request, pk=None):
        """Stream the pre-built zip to the client for local download.
        Accepts auth token via query param (?token=...) for direct browser downloads."""
        from django.http import FileResponse

        batch = self.get_object()

        # Only admins can download
        if request.user.role not in ('super_admin', 'ml_engineer', 'data_admin'):
            return Response(
                {'error': 'Only admins can download batches'},
                status=status.HTTP_403_FORBIDDEN
            )

        progress = batch.processing_progress or {}
        if progress.get('export_stage') != 'completed':
            return Response(
                {'error': 'Export is not completed yet'},
                status=status.HTTP_400_BAD_REQUEST
            )

        zip_path = progress.get('export_zip_path', '')
        if not zip_path or not os.path.exists(zip_path):
            return Response(
                {'error': 'Zip file not found. Re-run export with local download enabled.'},
                status=status.HTTP_404_NOT_FOUND
            )

        zip_filename = os.path.basename(zip_path)
        response = FileResponse(
            open(zip_path, 'rb'),
            content_type='application/zip',
        )
        response['Content-Disposition'] = f'attachment; filename="{zip_filename}"'
        response['Content-Length'] = os.path.getsize(zip_path)
        # Disable nginx proxy buffering for large file streaming
        response['X-Accel-Buffering'] = 'no'
        return response

    def _apply_image_filters_from_dict(self, images, filters):
        """Apply common filters to an image queryset using a plain dict."""
        # Filter by status
        status_filter = filters.get('status')
        if status_filter and status_filter != 'all':
            images = images.filter(status=status_filter)

        # Filter by assignment status (assigned/unassigned)
        assignment_filter = filters.get('assignment')
        if assignment_filter == 'assigned':
            images = images.filter(assigned_to__isnull=False)
        elif assignment_filter == 'unassigned':
            images = images.filter(assigned_to__isnull=True)

        # Filter by assigned_to (specific annotator) - for admins filtering
        assigned_to = filters.get('assigned_to')
        if assigned_to and assigned_to != 'all':
            images = images.filter(assigned_to_id=assigned_to)

        # Filter by annotation count ranges
        annotation_count_filter = filters.get('annotation_count')
        if annotation_count_filter and annotation_count_filter != 'all':
            # Annotate with count
            images = images.annotate(ann_count=Count('annotations'))
            if annotation_count_filter == '0':
                images = images.filter(ann_count=0)
            elif annotation_count_filter == '1-5':
                images = images.filter(ann_count__gte=1, ann_count__lte=5)
            elif annotation_count_filter == '6-10':
                images = images.filter(ann_count__gte=6, ann_count__lte=10)
            elif annotation_count_filter == '11-20':
                images = images.filter(ann_count__gte=11, ann_count__lte=20)
            elif annotation_count_filter == '21+':
                images = images.filter(ann_count__gte=21)

        # Filter by class IDs (images containing annotations of specific classes)
        class_ids = filters.get('class_ids')
        if class_ids:
            if isinstance(class_ids, str):
                class_id_list = [int(cid) for cid in class_ids.split(',') if cid.strip()]
            else:
                class_id_list = [int(cid) for cid in class_ids]
            if class_id_list:
                # Boxes of these classes (detection), or the image's own class (classification).
                images = images.filter(
                    Q(annotations__class_label__class_id__in=class_id_list)
                    | Q(class_label__class_id__in=class_id_list)
                ).distinct()

        # Classification: only images with a class ("yes") or without one ("no").
        has_class = filters.get('has_class')
        if has_class in ('yes', 'no'):
            images = images.filter(class_label__isnull=(has_class == 'no'))

        # Filter by quality issues
        quality_filter = filters.get('quality')
        if quality_filter and quality_filter != 'all':
            # Annotate with count of annotations that have quality issues
            images = images.annotate(
                quality_issue_count=Count(
                    'annotations',
                    filter=~Q(annotations__quality_status__in=['okay', 'unknown'])
                )
            )
            if quality_filter == 'issues':
                images = images.filter(quality_issue_count__gt=0)
            elif quality_filter == 'okay':
                images = images.filter(quality_issue_count=0)

        # Filter by review result (pending, verified, flagged, rectified)
        review_filter = filters.get('review')
        if review_filter and review_filter != 'all':
            images = images.filter(verification_status=review_filter)

        # Filename contains this text (case does not matter)
        filename_filter = (filters.get('filename') or '').strip()
        if filename_filter:
            images = images.filter(filename__icontains=filename_filter)

        return images

    # Sort keys for ?ordering= on the batch image list. Put "-" in front for descending.
    # Counts use subqueries, so they stay correct when a class filter joins annotations.
    IMAGE_ORDERINGS = ('id', 'filename', 'status', 'review', 'boxes', 'classes',
                       'size', 'annotated_by', 'quality', 'flag_reason')

    def _apply_image_ordering(self, images, ordering):
        from django.db.models import IntegerField, OuterRef, Subquery, Value
        from django.db.models.functions import Coalesce

        ordering = (ordering or '').strip()
        desc = ordering.startswith('-')
        key = ordering.lstrip('-')
        if key not in self.IMAGE_ORDERINGS or key == 'id':
            return images.order_by('-id' if desc else 'id')

        def count_of(qs):
            sub = qs.filter(image=OuterRef('pk')).order_by().values('image').annotate(c=Count('id')).values('c')
            return Coalesce(Subquery(sub, output_field=IntegerField()), Value(0))

        if key == 'filename':
            expr = F('filename')
        elif key == 'status':
            expr = F('status')
        elif key == 'review':
            expr = F('verification_status')
        elif key == 'flag_reason':
            expr = F('flag_reason')
        elif key == 'annotated_by':
            expr = F('annotated_by__username')
        elif key == 'size':
            expr = F('width') * F('height')
        elif key == 'boxes':
            expr = count_of(Annotation.objects.all())
        elif key == 'quality':
            expr = count_of(Annotation.objects.exclude(quality_status__in=['okay', 'unknown']))
        else:  # classes: the first class name in A to Z order
            sub = (Annotation.objects.filter(image=OuterRef('pk'))
                   .order_by('class_label__name').values('class_label__name')[:1])
            expr = Subquery(sub)

        images = images.annotate(sort_key=expr)
        key_order = F('sort_key').desc(nulls_last=True) if desc else F('sort_key').asc(nulls_last=True)
        return images.order_by(key_order, '-id' if desc else 'id')

    def _apply_image_filters(self, images, request):
        """Apply common filters to an image queryset from request query params."""
        return self._apply_image_filters_from_dict(images, request.query_params)
    
    @action(detail=True, methods=['get'])
    def images(self, request, pk=None):
        """Get images in a batch with pagination and filtering"""
        batch = self.get_object()
        # Only show active images with optimized query using select_related
        images = batch.images.filter(is_active=True).select_related(
            'assigned_to',
            'annotated_by',
            'verified_by',
            'flagged_by',
            'class_label',
        ).prefetch_related(
            'annotations', 'annotations__class_label',
        ).order_by('id')

        # Data annotators can only see their assigned images. Images that a reviewer has
        # verified are finished, so they leave the annotator's list. A verified image that
        # is flagged later comes back, because its review result is then "flagged".
        # Images a reviewer skipped (nothing to annotate) are hidden from annotators too.
        if request.user.role == 'data_annotator':
            images = images.filter(assigned_to=request.user).exclude(
                verification_status='verified').exclude(status='skipped')
        elif request.query_params.get('exclude_status') == 'skipped':
            # The verifier views ask for the list without skipped images. Every other
            # view (batch detail, filters, exports) still gets them.
            images = images.exclude(status='skipped')

        # Apply all filters
        images = self._apply_image_filters(images, request)
        ordering = request.query_params.get('ordering')
        if ordering:
            images = self._apply_image_ordering(images, ordering)

        # Pagination parameters
        page = int(request.query_params.get('page', 1))
        page_size = int(request.query_params.get('page_size', 20))

        # around=<image id>: give the page that holds this image, so an app can reopen the
        # list where the user stopped. Only for the default order (by id). If the image has
        # left the list (verified, or it no longer matches the filter), this is the page
        # with the next image after it, or the last page.
        around = request.query_params.get('around')
        if around and not ordering and page_size > 0:
            try:
                around_id = int(around)
            except ValueError:
                around_id = None
            if around_id is not None:
                last_page = max(1, -(-images.count() // page_size))
                page = min(images.filter(id__lt=around_id).count() // page_size + 1, last_page)

        # Calculate pagination
        total_count = images.count()
        start_idx = (page - 1) * page_size
        end_idx = start_idx + page_size
        
        paginated_images = images[start_idx:end_idx]
        
        return Response({
            'results': ImageListSerializer(paginated_images, many=True).data,
            'total_count': total_count,
            'page': page,
            'page_size': page_size,
            'has_next': end_idx < total_count,
            'has_previous': page > 1,
        })
    
    @action(detail=True, methods=['get'])
    def stats(self, request, pk=None):
        """Get batch statistics with annotator performance metrics"""
        batch = self.get_object()
        
        # Get images queryset - filter for data annotators and only active images
        images = batch.images.filter(is_active=True)
        if request.user.role == 'data_annotator':
            images = images.filter(assigned_to=request.user)
        
        status_counts = images.values('status').annotate(count=Count('status'))
        
        # Annotator stats only for admins
        annotator_stats = []
        annotator_speeds = {}
        if request.user.role != 'data_annotator':
            # Get basic assignment stats - only active images
            raw_stats = batch.images.filter(is_active=True).exclude(
                assigned_to__isnull=True
            ).values(
                'assigned_to__id', 'assigned_to__username', 'assigned_to__first_name'
            ).annotate(
                total=Count('id'),
                completed=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
                annotated=Count('id', filter=Q(status='annotated')),
                verified=Count('id', filter=Q(status='verified')),
                pending=Count('id', filter=Q(status__in=['inferred', 'being_annotated']))
            )
            
            # All speed stats of this batch in one query, not one query per annotator.
            perf_by_annotator = {
                s.annotator_id: s for s in AnnotatorStats.objects.filter(batch=batch)
            }
            for stat in raw_stats:
                annotator_id = stat['assigned_to__id']
                perf_stats = perf_by_annotator.get(annotator_id)
                if perf_stats is not None:
                    speed_info = {
                        'avg_seconds_per_frame': round(perf_stats.avg_seconds_per_frame, 1),
                        'avg_seconds_per_box': round(perf_stats.avg_seconds_per_box, 2),
                        'avg_boxes_per_second': round(perf_stats.avg_boxes_per_second, 2),
                        'total_boxes_created': perf_stats.total_boxes_created,
                        'total_time_spent_seconds': round(perf_stats.total_time_spent_seconds, 0),
                        'last_annotation_at': perf_stats.last_annotation_at.isoformat() if perf_stats.last_annotation_at else None,
                    }
                else:
                    speed_info = {
                        'avg_seconds_per_frame': 0,
                        'avg_seconds_per_box': 0,
                        'avg_boxes_per_second': 0,
                        'total_boxes_created': 0,
                        'total_time_spent_seconds': 0,
                        'last_annotation_at': None,
                    }
                
                annotator_speeds[annotator_id] = speed_info
                
                # Add to annotator_stats list
                annotator_stats.append({
                    **stat,
                    'speed': speed_info
                })
            
            # Sort by completion percentage (slowest first for load balancing visibility)
            annotator_stats = sorted(
                annotator_stats,
                key=lambda x: (x['completed'] / x['total'] if x['total'] > 0 else 0)
            )
        
        # Calculate counts for the user, from the status counts we already have.
        status_dict = {item['status']: item['count'] for item in status_counts}
        total_images = sum(status_dict.values())
        annotated_images = sum(status_dict.get(s, 0) for s in Image.DONE_STATUSES)

        # All boxes of the batch, grouped by class and QA status, in one query. It gives both the
        # box count per class and the QA numbers below. (This used to be 2 queries per class plus
        # one more, and one of them counted a DISTINCT list of whole image rows: up to 12 s.)
        batch_boxes = Annotation.objects.filter(image__batch=batch, image__is_active=True)
        instances_by_class = {}
        quality_dict = {}
        for row in batch_boxes.values('class_label_id', 'quality_status').annotate(count=Count('id')).order_by():
            instances_by_class[row['class_label_id']] = instances_by_class.get(row['class_label_id'], 0) + row['count']
            quality_dict[row['quality_status']] = quality_dict.get(row['quality_status'], 0) + row['count']

        # Images with at least one box of each class, counted on the image id only.
        # For an annotator this covers only their own images, as before.
        user_boxes = batch_boxes
        if request.user.role == 'data_annotator':
            user_boxes = user_boxes.filter(image__assigned_to=request.user)
        images_by_class = {
            row['class_label_id']: row['n']
            for row in user_boxes.values('class_label_id').annotate(n=Count('image_id', distinct=True)).order_by()
        }

        class_distribution = []
        for class_label in batch.class_labels.all():
            class_distribution.append({
                'class_id': class_label.class_id,
                'class_name': class_label.name,
                'color': class_label.color,
                'instance_count': instances_by_class.get(class_label.id, 0),  # Total number of bounding boxes
                'image_count': images_by_class.get(class_label.id, 0),        # Number of images containing this class
            })
        # A classification batch has no boxes. Count the images of each class.
        if batch.task_type == 'classification':
            class_distribution = classification_distribution(batch, images)
        
        # Check if load balancing is recommended (one annotator way behind)
        load_balance_suggestions = []
        if len(annotator_stats) >= 2:
            completion_rates = []
            for stat in annotator_stats:
                rate = stat['completed'] / stat['total'] if stat['total'] > 0 else 0
                completion_rates.append({
                    'annotator_id': stat['assigned_to__id'],
                    'annotator_name': stat['assigned_to__username'],
                    'completion_rate': rate,
                    'pending': stat['pending'],
                    'completed': stat['completed'],
                    'total': stat['total'],
                })
            
            # Find annotators who are done or almost done (>90%)
            fast_annotators = [a for a in completion_rates if a['completion_rate'] >= 0.9]
            slow_annotators = [a for a in completion_rates if a['completion_rate'] < 0.5 and a['pending'] > 5]
            
            for fast in fast_annotators:
                for slow in slow_annotators:
                    if slow['pending'] > 5:
                        suggested_transfer = min(slow['pending'] // 2, 20)  # Max 20 at a time
                        load_balance_suggestions.append({
                            'from_annotator_id': slow['annotator_id'],
                            'from_annotator_name': slow['annotator_name'],
                            'to_annotator_id': fast['annotator_id'],
                            'to_annotator_name': fast['annotator_name'],
                            'suggested_count': suggested_transfer,
                            'reason': f"{fast['annotator_name']} is {int(fast['completion_rate']*100)}% done, {slow['annotator_name']} has {slow['pending']} pending"
                        })
        
        # QA statistics (quality_dict was filled with the class counts above)
        total_annotations = sum(quality_dict.values())
        qa_issues = quality_dict.get('blurry', 0) + quality_dict.get('pixelated', 0) + quality_dict.get('small_object', 0)
        
        return Response({
            'batch': BatchDetailSerializer(batch).data,
            'status_distribution': status_dict,
            'class_distribution': class_distribution,
            'annotator_progress': annotator_stats,
            'load_balance_suggestions': load_balance_suggestions,
            'user_counts': {
                'total_images': total_images,
                'annotated_images': annotated_images,
                'pending_images': total_images - annotated_images,
            },
            'quality_stats': {
                'total_annotations': total_annotations,
                'quality_distribution': quality_dict,
                'total_issues': qa_issues,
                'issue_rate': round(qa_issues / total_annotations * 100, 1) if total_annotations > 0 else 0,
                'blurry': quality_dict.get('blurry', 0),
                'pixelated': quality_dict.get('pixelated', 0),
                'small_object': quality_dict.get('small_object', 0),
                'okay': quality_dict.get('okay', 0),
                'unknown': quality_dict.get('unknown', 0),
            }
        })
    
    @action(detail=True, methods=['post'])
    def validate_image_annotations(self, request, pk=None):
        """
        Run quality validation on annotations for a specific image in a batch.
        Used for progressive validation.
        """
        from .utils import validate_annotation_quality
        
        batch = self.get_object()
        image_id = request.data.get('image_id')
        
        if not image_id:
            return Response(
                {'error': 'image_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get optional parameters from request
        blur_threshold = float(request.data.get('blur_threshold', 50.0))
        pixelation_threshold = float(request.data.get('pixelation_threshold', 8.0))
        min_area_ratio = float(request.data.get('min_area_ratio', 0.002))
        class_thresholds = request.data.get('class_thresholds', {})
        
        try:
            image = batch.images.get(id=image_id, is_active=True)
        except:
            return Response(
                {'error': 'Image not found'},
                status=status.HTTP_404_NOT_FOUND
            )
        
        # Get local path for the image (handles both local and R2 storage)
        local_path, is_temp = get_local_image_path(image)
        if not local_path:
            return Response(
                {'error': 'Image file not found'},
                status=status.HTTP_404_NOT_FOUND
            )
        
        try:
            validated_count = 0
            issues_found = {
                'blurry': 0,
                'pixelated': 0,
                'small_object': 0,
                'okay': 0
            }
            annotations_with_issues = []
            
            # Get the annotator for this image (if assigned)
            annotator = image.assigned_to
            annotator_stats = {
                'validated': 0,
                'issues': 0,
                'blurry': 0,
                'pixelated': 0,
                'small_object': 0
            }
            
            for annotation in image.annotations.all():
                # Get class-specific threshold if available
                class_id = str(annotation.class_label.class_id)
                area_threshold = float(class_thresholds.get(class_id, min_area_ratio))
                
                # Validate this annotation
                result = validate_annotation_quality(
                    image_path=local_path,
                    x_center=annotation.x_center,
                    y_center=annotation.y_center,
                    width=annotation.width,
                    height=annotation.height,
                    blur_threshold=blur_threshold,
                    pixelation_threshold=pixelation_threshold,
                    min_area_ratio=area_threshold
                )
                
                # Update annotation with validation results
                annotation.quality_status = result['status']
                annotation.quality_score = result.get('blur_score', 0.0)
                annotation.save(update_fields=['quality_status', 'quality_score'])
                
                validated_count += 1
                issues_found[result['status']] = issues_found.get(result['status'], 0) + 1
                
                # Track annotator stats
                annotator_stats['validated'] += 1
                if result['status'] != 'okay':
                    annotator_stats['issues'] += 1
                    if result['status'] == 'blurry':
                        annotator_stats['blurry'] += 1
                    elif result['status'] == 'pixelated':
                        annotator_stats['pixelated'] += 1
                    elif result['status'] == 'small_object':
                        annotator_stats['small_object'] += 1
                
                # Add to issues list if not okay
                if result['status'] != 'okay':
                    annotations_with_issues.append({
                        'id': annotation.id,
                        'image_id': image.id,
                        'image_filename': image.filename,
                        'class_name': annotation.class_label.name,
                        'quality_status': result['status'],
                        'quality_score': result.get('blur_score', 0.0),
                        'size_percent': annotation.width * annotation.height * 100
                    })
            
            # Update annotator QA stats if image was assigned
            if annotator:
                annotator.qa_annotations_validated += annotator_stats['validated']
                annotator.qa_issues_found += annotator_stats['issues']
                annotator.qa_blurry_count += annotator_stats['blurry']
                annotator.qa_pixelated_count += annotator_stats['pixelated']
                annotator.qa_small_object_count += annotator_stats['small_object']
                annotator.save(update_fields=[
                    'qa_annotations_validated', 'qa_issues_found',
                    'qa_blurry_count', 'qa_pixelated_count', 'qa_small_object_count'
                ])
            
            return Response({
                'success': True,
                'image_id': image.id,
                'image_filename': image.filename,
                'validated_count': validated_count,
                'issues_found': issues_found,
                'annotations_with_issues': annotations_with_issues
            })
        finally:
            # Clean up temp file if it was downloaded from R2
            cleanup_temp_file(local_path, is_temp)

    @action(detail=True, methods=['post'])
    def validate_annotations(self, request, pk=None):
        """
        Run quality validation on all annotations in a batch.
        Checks each bounding box for:
        - Blurriness (using Laplacian variance)
        - Pixelation (using edge density analysis)
        - Small objects (area below class-specific thresholds)
        """
        from .utils import validate_annotation_quality
        
        batch = self.get_object()
        
        # Get optional parameters from request
        blur_threshold = float(request.data.get('blur_threshold', 50.0))
        pixelation_threshold = float(request.data.get('pixelation_threshold', 8.0))
        min_area_ratio = float(request.data.get('min_area_ratio', 0.002))  # 0.2% default
        
        # Get per-class thresholds (optional)
        class_thresholds = request.data.get('class_thresholds', {})  # {class_id: min_area_ratio}
        
        # Get all active images in the batch with their annotations
        images = batch.images.filter(is_active=True).prefetch_related('annotations', 'annotations__class_label')
        
        total_annotations = 0
        validated_count = 0
        skipped_images = 0
        issues_found = {
            'blurry': 0,
            'pixelated': 0,
            'small_object': 0,
            'okay': 0,
            'unknown': 0
        }
        
        for image in images:
            # Get local path for the image (handles both local and R2 storage)
            local_path, is_temp = get_local_image_path(image)
            if not local_path:
                skipped_images += 1
                continue
            
            try:
                for annotation in image.annotations.all():
                    total_annotations += 1
                    
                    # Get class-specific threshold if available
                    class_id = str(annotation.class_label.class_id)
                    area_threshold = float(class_thresholds.get(class_id, min_area_ratio))
                    
                    # Validate this annotation
                    result = validate_annotation_quality(
                        image_path=local_path,
                        x_center=annotation.x_center,
                        y_center=annotation.y_center,
                        width=annotation.width,
                        height=annotation.height,
                        blur_threshold=blur_threshold,
                        pixelation_threshold=pixelation_threshold,
                        min_area_ratio=area_threshold
                    )
                    
                    # Update annotation with validation results
                    annotation.quality_status = result['status']
                    annotation.quality_score = result.get('blur_score', 0.0)
                    annotation.save(update_fields=['quality_status', 'quality_score'])
                    
                    validated_count += 1
                    issues_found[result['status']] = issues_found.get(result['status'], 0) + 1
            finally:
                # Clean up temp file if it was downloaded from R2
                cleanup_temp_file(local_path, is_temp)
        
        return Response({
            'success': True,
            'message': f'Validated {validated_count} annotations in {images.count() - skipped_images} images',
            'total_annotations': total_annotations,
            'validated_count': validated_count,
            'skipped_images': skipped_images,
            'issues_found': issues_found,
            'thresholds_used': {
                'blur_threshold': blur_threshold,
                'pixelation_threshold': pixelation_threshold,
                'min_area_ratio': min_area_ratio,
                'class_thresholds': class_thresholds
            }
        })
    
    @action(detail=True, methods=['get'])
    def validation_summary(self, request, pk=None):
        """Get a summary of annotation quality for the batch"""
        batch = self.get_object()
        
        # Count annotations by quality status
        quality_stats = Annotation.objects.filter(
            image__batch=batch,
            image__is_active=True
        ).values('quality_status').annotate(count=Count('id'))
        
        stats_dict = {item['quality_status']: item['count'] for item in quality_stats}
        
        total = sum(stats_dict.values())
        issues_total = stats_dict.get('blurry', 0) + stats_dict.get('pixelated', 0) + stats_dict.get('small_object', 0)
        
        return Response({
            'total_annotations': total,
            'quality_distribution': stats_dict,
            'total_issues': issues_total,
            'issue_rate': round(issues_total / total * 100, 1) if total > 0 else 0
        })
    
    @action(detail=True, methods=['get'])
    def all_image_ids(self, request, pk=None):
        """Get all active image IDs in the batch with optional filtering (for selection and validation)"""
        batch = self.get_object()
        images = batch.images.filter(is_active=True).order_by('id')
        
        # Data annotators can only see their assigned images
        if request.user.role == 'data_annotator':
            images = images.filter(assigned_to=request.user)
        
        # Apply all filters (same as images endpoint)
        images = self._apply_image_filters(images, request)
        
        image_ids = list(images.values_list('id', flat=True))
        return Response({
            'image_ids': image_ids,
            'total': len(image_ids)
        })
    
    @action(detail=True, methods=['get'])
    def annotator_qa_stats(self, request, pk=None):
        """Get QA stats breakdown by annotator for this batch"""
        batch = self.get_object()
        
        from django.db.models import Count

        # Three grouped queries, whatever the size of the batch. Looping over the images
        # and their boxes took one query per image (35,000 queries on a large batch).
        assigned = Image.objects.filter(batch=batch, is_active=True, assigned_to__isnull=False)
        image_counts = dict(
            assigned.order_by().values_list('assigned_to').annotate(n=Count('id')))
        users = User.objects.in_bulk(list(image_counts))

        quality_keys = ('okay', 'blurry', 'pixelated', 'small_object', 'unknown')
        annotator_stats = {}
        for user_id, images_count in image_counts.items():
            annotator = users.get(user_id)
            if annotator is None:
                continue
            annotator_stats[user_id] = {
                'annotator_id': user_id,
                'annotator_name': annotator.get_full_name() or annotator.username,
                'total_annotations': 0,
                'okay': 0,
                'blurry': 0,
                'pixelated': 0,
                'small_object': 0,
                'unknown': 0,
                'issues': 0,
                'images_count': images_count,
            }

        box_counts = (Annotation.objects
                      .filter(image__batch=batch, image__is_active=True, image__assigned_to__isnull=False)
                      .order_by()
                      .values_list('image__assigned_to', 'quality_status')
                      .annotate(n=Count('id')))
        for user_id, status, n in box_counts:
            stats = annotator_stats.get(user_id)
            if stats is None:
                continue
            stats['total_annotations'] += n
            if status in quality_keys:
                stats[status] += n
            if status in ('blurry', 'pixelated', 'small_object'):
                stats['issues'] += n

        # Calculate error rate for each annotator
        result = []
        for stats in annotator_stats.values():
            total = stats['total_annotations']
            issues = stats['issues']
            stats['error_rate'] = round((issues / total) * 100, 2) if total > 0 else 0
            result.append(stats)
        
        # Sort by error rate (highest first)
        result.sort(key=lambda x: x['error_rate'], reverse=True)
        
        return Response({
            'annotator_stats': result,
            'total_annotators': len(result)
        })
    
    @action(detail=True, methods=['get'])
    def quality_issues(self, request, pk=None):
        """Get all quality issues (annotations with problems) for the batch"""
        batch = self.get_object()
        
        # Get filter parameters
        status_filter = request.query_params.get('status')  # blurry, pixelated, small_object
        suppressed_filter = request.query_params.get('suppressed')  # true, false, all
        
        # Base query: annotations with quality issues
        annotations = Annotation.objects.filter(
            image__batch=batch,
            image__is_active=True
        ).exclude(
            quality_status__in=['okay', 'unknown']
        ).select_related(
            'image', 'class_label', 'quality_suppressed_by'
        ).order_by('-created_at')
        
        # Apply filters
        if status_filter:
            annotations = annotations.filter(quality_status=status_filter)
        
        if suppressed_filter == 'true':
            annotations = annotations.filter(quality_issue_suppressed=True)
        elif suppressed_filter == 'false':
            annotations = annotations.filter(quality_issue_suppressed=False)
        # 'all' or no filter - show everything
        
        # Serialize and return
        from .serializers import AnnotationSerializer
        serializer = AnnotationSerializer(annotations, many=True)
        
        return Response({
            'count': annotations.count(),
            'annotations': serializer.data
        })
    
    @action(detail=True, methods=['get'])
    def flagged_images(self, request, pk=None):
        """Get all flagged images for the batch"""
        batch = self.get_object()
        user = request.user
        user_role = getattr(user, 'role', None)
        
        # Base query: flagged or rectified images
        images = Image.objects.filter(
            batch=batch,
            is_active=True,
            verification_status__in=['flagged', 'rectified']
        ).select_related(
            'assigned_to', 'annotated_by', 'flagged_by', 'rectified_by'
        ).prefetch_related(
            'annotations', 'annotations__class_label',
        ).order_by('-flagged_at')
        
        # For data annotators, only show their assigned images
        if user_role == 'data_annotator':
            images = images.filter(assigned_to=user)
        
        # Serialize and return
        serializer = ImageListSerializer(images, many=True)
        
        return Response({
            'count': images.count(),
            'images': serializer.data
        })


# ============== Images ==============

class ImageViewSet(viewsets.ModelViewSet):
    """ViewSet for managing images"""
    queryset = Image.objects.all()
    
    def get_serializer_class(self):
        if self.action == 'list':
            return ImageListSerializer
        return ImageDetailSerializer
    
    def get_queryset(self):
        # Only show active images by default
        # Use select_related and prefetch_related for optimized queries
        queryset = Image.objects.filter(is_active=True).select_related(
            'batch',
            'assigned_to',
            'annotated_by',
            'verified_by',
            'flagged_by',
            'rectified_by'
        ).prefetch_related(
            'annotations__class_label',
            'annotations__created_by'
        )
        
        # Data annotators can only see their assigned images
        if hasattr(self.request, 'user') and self.request.user.is_authenticated:
            if getattr(self.request.user, 'role', None) == 'data_annotator':
                queryset = queryset.filter(assigned_to=self.request.user)
        
        # Filter by batch
        batch_id = self.request.query_params.get('batch')
        if batch_id:
            queryset = queryset.filter(batch_id=batch_id)
        
        # Filter for current user's assigned images (for admins filtering)
        if self.request.query_params.get('my_assigned') == 'true':
            queryset = queryset.filter(assigned_to=self.request.user)
        
        # Filter by status
        status_filter = self.request.query_params.get('status')
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        
        return queryset

    def destroy(self, request, *args, **kwargs):
        """Soft-delete an image (move to trash)"""
        image = self.get_object()
        batch = image.batch

        image.is_active = False
        image.deleted_at = timezone.now()
        image.save(update_fields=['is_active', 'deleted_at'])

        # Update batch stats
        self._update_batch_stats(batch)

        return Response(status=status.HTTP_204_NO_CONTENT)
    
    @action(detail=True, methods=['get'])
    def serve(self, request, pk=None):
        """Serve the actual image file with HTTP caching headers for performance"""
        # Use unfiltered queryset so trashed images can also be served
        image = Image.objects.get(pk=pk)
        
        # Check if user has access - data annotators can only view assigned images
        user = request.user
        user_role = getattr(user, 'role', None)
        if user_role == 'data_annotator' and image.assigned_to != user:
            return Response(
                {'error': 'Access denied'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        from django.http import FileResponse, HttpResponseRedirect
        import hashlib
        
        # If image is stored in R2, always redirect to presigned URL (R2 is primary storage)
        if image.s3_key:
            presigned_url = r2_storage.generate_presigned_url(image.s3_key)
            if presigned_url:
                return HttpResponseRedirect(presigned_url)
            return Response(
                {'error': 'Failed to generate presigned URL'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
        
        # Check if local file exists
        if not image.file_path or not os.path.exists(image.file_path):
            return Response(
                {'error': 'Image file not found'},
                status=status.HTTP_404_NOT_FOUND
            )
        
        # Generate ETag based on image ID and last modification time
        etag_source = f"{image.id}-{image.updated_at.timestamp()}"
        etag = hashlib.md5(etag_source.encode()).hexdigest()
        
        # Check If-None-Match header for conditional request
        if_none_match = request.META.get('HTTP_IF_NONE_MATCH', '')
        if if_none_match and if_none_match.strip('"') == etag:
            # Image hasn't changed, return 304 Not Modified
            from django.http import HttpResponse
            response = HttpResponse(status=304)
            response['ETag'] = f'"{etag}"'
            return response
        
        # Serve the file with caching headers
        response = FileResponse(open(image.file_path, 'rb'))
        
        # Cache for 1 hour (images rarely change once uploaded)
        # private = only browser cache, not shared caches (for auth images)
        response['Cache-Control'] = 'private, max-age=3600'
        response['ETag'] = f'"{etag}"'
        
        return response
    
    @action(detail=True, methods=['post'])
    def save_annotations(self, request, pk=None):
        """Save annotations for an image with optimized database operations"""
        # Lock the image row to prevent concurrent modifications
        with transaction.atomic():
            image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
            
            serializer = BulkAnnotationSaveSerializer(data=request.data)
            
            if not serializer.is_valid():
                return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
            
            data = serializer.validated_data

            # A retry or a late copy of a save from the same app is not applied again.
            change = Change(request, image, 'save', boxes=True)
            refused = change.refused()
            if refused:
                return refused

            # Save check. A client that sends the fingerprint of the boxes it started from
            # gets a 409 when someone else (a person or the AI admin) changed them since.
            # The answer carries the server's image, so the client can show both versions.
            # A save that brings the same boxes as the server is never a conflict. Old
            # clients send no fingerprint and are not checked.
            base_hash = request.data.get('base_boxes_hash')
            if base_hash:
                current_hash = hash_of_image(image)
                if base_hash != current_hash and hash_of_request(data['annotations']) != current_hash:
                    fresh = Image.objects.select_related(
                        'batch', 'assigned_to', 'annotated_by', 'verified_by', 'flagged_by', 'rectified_by'
                    ).prefetch_related('annotations__class_label', 'batch__class_labels').get(pk=pk)
                    return Response({
                        'error': 'conflict',
                        'detail': 'The boxes of this image were changed by someone else after you opened it.',
                        'server': ImageDetailSerializer(fresh).data,
                    }, status=status.HTTP_409_CONFLICT)

            # Get time spent from request (frontend tracks this)
            time_spent_seconds = float(request.data.get('time_spent_seconds', 0))
            
            # Check if this is the first time this image is being annotated
            is_first_annotation = image.status in ['inferred', 'being_annotated']
            
            # Check if stats have been recorded for this image (to avoid double-counting)
            should_record_stats = not image.stats_recorded and time_spent_seconds > 0
            
            # Clear existing annotations (single DELETE query)
            image.annotations.all().delete()
            
            # Create new annotations using bulk_create (single INSERT query)
            annotations_to_create = [
                Annotation(
                    image=image,
                    class_label_id=ann_data['class_label_id'],
                    x_center=ann_data['x_center'],
                    y_center=ann_data['y_center'],
                    width=ann_data['width'],
                    height=ann_data['height'],
                    created_by=request.user
                )
                for ann_data in data['annotations']
            ]
            Annotation.objects.bulk_create(annotations_to_create)
            boxes_count = len(annotations_to_create)
            
            # Update image status
            new_status = data.get('status', 'annotated')
            old_status = image.status

            # Safety net: never downgrade from 'verified' to 'annotated' via save_annotations.
            # This prevents race conditions where a concurrent auto-save overwrites a verify action.
            # Un-verification should only happen through explicit endpoints (flag, update_status).
            if old_status == 'verified' and new_status == 'annotated':
                new_status = 'verified'
            # A skipped image stays skipped. Only "Unskip" or "Verify" changes that, so an
            # app that only opens or auto-saves the image does not bring it back.
            if old_status == 'skipped':
                new_status = 'skipped'

            image.status = new_status
            if new_status == 'annotated' and old_status != 'annotated':
                image.annotated_by = request.user
                image.annotated_at = timezone.now()
            
            # Mark stats as recorded if we're about to record them
            if should_record_stats:
                image.stats_recorded = True
            
            image.save(update_fields=['status', 'annotated_by', 'annotated_at', 'stats_recorded', 'updated_at'])
            change.done()

            # Update user stats atomically - only on first annotation
            if is_first_annotation:
                User.objects.filter(pk=request.user.pk).update(
                    total_annotations=F('total_annotations') + 1
                )
            
            batch = image.batch
            
            # Update annotator performance stats atomically
            # Only record stats once per image (when time_spent_seconds > 0 and stats not yet recorded)
            if should_record_stats:
                now = timezone.now()
                
                # Batch-specific stats - use get_or_create then atomic update
                batch_stats, created = AnnotatorStats.objects.get_or_create(
                    annotator=request.user,
                    batch=batch,
                    defaults={
                        'total_images_annotated': 0,
                        'total_boxes_created': 0,
                        'total_time_spent_seconds': 0,
                    }
                )
                
                # Atomic update using F() expressions
                AnnotatorStats.objects.filter(pk=batch_stats.pk).update(
                    total_images_annotated=F('total_images_annotated') + 1,
                    total_boxes_created=F('total_boxes_created') + boxes_count,
                    total_time_spent_seconds=F('total_time_spent_seconds') + time_spent_seconds,
                    last_annotation_at=now
                )
                
                # Refresh to get updated values for average calculations
                batch_stats.refresh_from_db()
                
                # Update averages (these need the actual values, not F() expressions)
                avg_updates = {}
                if batch_stats.total_images_annotated > 0:
                    avg_updates['avg_seconds_per_frame'] = batch_stats.total_time_spent_seconds / batch_stats.total_images_annotated
                if batch_stats.total_time_spent_seconds > 0:
                    avg_updates['avg_boxes_per_second'] = batch_stats.total_boxes_created / batch_stats.total_time_spent_seconds
                if batch_stats.total_boxes_created > 0:
                    avg_updates['avg_seconds_per_box'] = batch_stats.total_time_spent_seconds / batch_stats.total_boxes_created
                
                if avg_updates:
                    AnnotatorStats.objects.filter(pk=batch_stats.pk).update(**avg_updates)
                
                # Overall stats (no batch) - same pattern
                overall_stats, created = AnnotatorStats.objects.get_or_create(
                    annotator=request.user,
                    batch=None,
                    defaults={
                        'total_images_annotated': 0,
                        'total_boxes_created': 0,
                        'total_time_spent_seconds': 0,
                    }
                )
                
                AnnotatorStats.objects.filter(pk=overall_stats.pk).update(
                    total_images_annotated=F('total_images_annotated') + 1,
                    total_boxes_created=F('total_boxes_created') + boxes_count,
                    total_time_spent_seconds=F('total_time_spent_seconds') + time_spent_seconds,
                    last_annotation_at=now
                )
                
                # Refresh and update averages
                overall_stats.refresh_from_db()
                avg_updates = {}
                if overall_stats.total_images_annotated > 0:
                    avg_updates['avg_seconds_per_frame'] = overall_stats.total_time_spent_seconds / overall_stats.total_images_annotated
                if overall_stats.total_time_spent_seconds > 0:
                    avg_updates['avg_boxes_per_second'] = overall_stats.total_boxes_created / overall_stats.total_time_spent_seconds
                if overall_stats.total_boxes_created > 0:
                    avg_updates['avg_seconds_per_box'] = overall_stats.total_time_spent_seconds / overall_stats.total_boxes_created
                
                if avg_updates:
                    AnnotatorStats.objects.filter(pk=overall_stats.pk).update(**avg_updates)

        # Update batch stats with single aggregate query (# TODO: Maybe can we use redpanda or kafka for async processing in future?)
        # stats = batch.images.filter(is_active=True).aggregate(
        #     annotated=Count('id', filter=Q(status__in=['annotated', 'verified'])),
        #     verified=Count('id', filter=Q(status='verified'))
        # )
        # batch.annotated_images = stats['annotated']
        # batch.verified_images = stats['verified']
        # batch.save(update_fields=['annotated_images', 'verified_images'])
        was = old_status in Image.DONE_STATUSES
        now = new_status in Image.DONE_STATUSES
        delta_annotated = int(now) - int(was)
        delta_verified = int(new_status == 'verified') - int(old_status == 'verified')
        if delta_annotated or delta_verified:
            # .update() returns the row count, not the batch, so don't assign it
            Batch.objects.filter(pk=image.batch_id).update(
                annotated_images=F('annotated_images') + delta_annotated,
                verified_images=F('verified_images') + delta_verified
            )

        # Fetch fresh image with all related data for efficient serialization
        image = Image.objects.select_related(
            'batch', 'assigned_to', 'annotated_by', 'verified_by', 'flagged_by', 'rectified_by'
        ).prefetch_related(
            'annotations__class_label',
            'batch__class_labels'
        ).get(pk=pk)

        return Response(ImageDetailSerializer(image).data)
    
    @action(detail=True, methods=['post'])
    def update_status(self, request, pk=None):
        """Update image status.

        The apps send "being_annotated" every time an image is opened. On a bad network such a
        message can arrive late, after the image was finished. So a status only moves forward
        here:

        - "being_annotated": only from "inferred" (not started).
        - "inferred": only from "being_annotated" (an image given back untouched).
        - "annotated": only from "inferred" or "being_annotated".
        - "verified": reviewers only.

        Anything else is a no-op that answers with the image as it is. Going back is only done
        by explicit actions: clear class, flag, unskip.
        """
        self.get_object()  # Checks that this user may see the image.
        new_status = request.data.get('status')

        valid_statuses = ['inferred', 'being_annotated', 'annotated', 'verified']
        if new_status not in valid_statuses:
            return Response(
                {'error': f'Invalid status. Must be one of: {valid_statuses}'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if new_status == 'verified' and getattr(request.user, 'role', None) not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can verify images'},
                status=status.HTTP_403_FORBIDDEN
            )

        allowed_from = {
            'being_annotated': ['inferred'],
            'inferred': ['being_annotated'],
            'annotated': ['inferred', 'being_annotated'],
            'verified': ['inferred', 'being_annotated', 'annotated'],
        }
        with transaction.atomic():
            image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
            change = Change(request, image, 'status')
            refused = change.refused()
            if refused:
                return refused
            if image.status == new_status:
                return Response(ImageDetailSerializer(image).data)
            if image.status not in allowed_from[new_status]:
                return change.ignored(f'{image.status} can not become {new_status} here')

            image.status = new_status
            if new_status == 'verified':
                image.verification_status = 'verified'
                image.verified_by = request.user
                image.verified_at = timezone.now()
            image.save()
            change.done()

        if new_status in ('annotated', 'verified'):
            self._update_batch_stats(image.batch)
        return Response(ImageDetailSerializer(image).data)
    
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def verify(self, request, pk=None):
        """Verify image annotations (for data admins and ML engineers)"""
        self.get_object()  # Checks that this user may see the image.

        # Check permissions - only data admins and ML engineers can verify
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can verify annotations'},
                status=status.HTTP_403_FORBIDDEN
            )

        image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
        change = Change(request, image, 'verify', check_base=True)
        refused = change.refused()
        if refused:
            return refused

        # Update verification status
        image.verification_status = 'verified'
        image.status = 'verified'
        image.verified_by = request.user
        image.verified_at = timezone.now()
        
        # Clear any previous flag information
        image.flagged_by = None
        image.flagged_at = None
        image.flag_reason = ''

        image.save()
        change.done()

        # Update batch stats
        self._update_batch_stats(image.batch)
        
        return Response(ImageDetailSerializer(image).data)
    
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def skip(self, request, pk=None):
        """Skip an image that has nothing to annotate (reviewers only).

        The image gets the status "skipped". It leaves the annotation and verification
        work lists and counts as done. Its boxes, if any, are kept.
        """
        self.get_object()  # Checks that this user may see the image.
        if getattr(request.user, 'role', None) not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can skip images'},
                status=status.HTTP_403_FORBIDDEN
            )
        image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
        change = Change(request, image, 'skip', check_base=True)
        refused = change.refused()
        if refused:
            return refused

        image.status = 'skipped'
        # Not verified, and no open flag: there is nothing left for the annotator to fix.
        image.verification_status = 'pending'
        image.verified_by = None
        image.verified_at = None
        image.flagged_by = None
        image.flagged_at = None
        image.flag_reason = ''
        image.save()
        change.done()
        self._update_batch_stats(image.batch)
        return Response(ImageDetailSerializer(image).data)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def unskip(self, request, pk=None):
        """Undo a skip (reviewers only). The image goes back into the work lists."""
        self.get_object()  # Checks that this user may see the image.
        if getattr(request.user, 'role', None) not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can unskip images'},
                status=status.HTTP_403_FORBIDDEN
            )
        image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
        change = Change(request, image, 'unskip', check_base=True)
        refused = change.refused()
        if refused:
            return refused

        if image.status == 'skipped':
            # Back to what it was before the skip: annotated if a person had saved it as
            # annotated, else not started. (Boxes alone do not tell: a model can add them.)
            image.status = 'annotated' if image.annotated_by_id else 'inferred'
            image.save()
            change.done()
            self._update_batch_stats(image.batch)
        return Response(ImageDetailSerializer(image).data)

    def _class_label_for(self, batch, data):
        """The ClassLabel named in a classify request, by class_label_id (row id) or class_id.

        Returns (label, error text). An empty value means "clear the class": (None, None).
        """
        label_id = data.get('class_label_id')
        class_id = data.get('class_id')
        if label_id in (None, '') and class_id in (None, ''):
            return None, None
        try:
            if label_id not in (None, ''):
                return ClassLabel.objects.get(batch=batch, pk=int(label_id)), None
            return ClassLabel.objects.get(batch=batch, class_id=int(class_id)), None
        except (ClassLabel.DoesNotExist, ValueError, TypeError):
            return None, 'This class does not belong to the batch of the image.'

    @action(detail=True, methods=['post'])
    def classify(self, request, pk=None):
        """Classification projects: set the one class of an image, or clear it.

        Body: {"class_label_id": <row id>} or {"class_id": <number>}. Both empty clears the
        class. Optional "time_spent_seconds". Setting a class marks the image as annotated.
        """
        self.get_object()  # Checks that this user may see the image.
        with transaction.atomic():
            image = Image.objects.select_for_update(of=('self',)).select_related('batch__project').get(pk=pk)
            if image.batch.task_type != 'classification':
                return Response(
                    {'error': 'This image is in a detection project. It takes boxes, not a class.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            label, error = self._class_label_for(image.batch, request.data)
            if error:
                return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)
            try:
                seconds = float(request.data.get('time_spent_seconds', 0) or 0)
            except (TypeError, ValueError):
                seconds = 0.0
            change = Change(request, image, 'classify', check_base=True)
            refused = change.refused()
            if refused:
                return refused
            set_image_class(image, label, request.user, seconds)
            change.done(note='' if label else 'class cleared')

        image = Image.objects.select_related(
            'batch__project', 'assigned_to', 'annotated_by', 'verified_by', 'flagged_by',
            'rectified_by', 'class_label'
        ).prefetch_related('annotations__class_label', 'batch__class_labels').get(pk=pk)
        return Response(ImageDetailSerializer(image).data)

    @action(detail=False, methods=['post'])
    def bulk_classify(self, request):
        """Classification projects: give many images of one batch the same class (reviewers only).

        Body: {"image_ids": [...], "class_label_id" or "class_id"}. Used by the grid review,
        where a reviewer selects the wrong images of a class and moves them to another class.
        """
        if getattr(request.user, 'role', None) not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can set the class of many images'},
                status=status.HTTP_403_FORBIDDEN
            )
        image_ids = request.data.get('image_ids') or []
        if not isinstance(image_ids, list) or not image_ids:
            return Response({'error': 'image_ids is required'}, status=status.HTTP_400_BAD_REQUEST)
        if len(image_ids) > 1000:
            return Response({'error': 'At most 1000 images in one call'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            images = list(
                Image.objects.select_for_update(of=('self',)).select_related('batch__project')
                .filter(pk__in=image_ids, is_active=True)
            )
            batch_ids = {image.batch_id for image in images}
            if len(batch_ids) != 1:
                return Response(
                    {'error': 'The images must exist and be in one batch'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            batch = images[0].batch
            if batch.task_type != 'classification':
                return Response(
                    {'error': 'This batch is in a detection project'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            label, error = self._class_label_for(batch, request.data)
            if error:
                return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)
            for image in images:
                change = Change(request, image, 'bulk_classify')
                set_image_class(image, label, request.user)
                change.done(note='' if label else 'class cleared')
        return Response({'updated': len(images), 'class_label': label.id if label else None})

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def flag(self, request, pk=None):
        """Flag image annotations as wrong (for data admins and ML engineers)"""
        self.get_object()  # Checks that this user may see the image.

        # Check permissions - only data admins and ML engineers can flag
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only data admins and ML engineers can flag annotations'},
                status=status.HTTP_403_FORBIDDEN
            )
        image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
        change = Change(request, image, 'flag', check_base=True)
        refused = change.refused()
        if refused:
            return refused

        flag_reason = request.data.get('reason', '') or ''
        
        # Update verification status
        image.verification_status = 'flagged'
        image.flagged_by = request.user
        image.flagged_at = timezone.now()
        image.flag_reason = flag_reason
        
        # Clear rectified status if it was previously rectified
        image.rectified_by = None
        image.rectified_at = None

        image.save()
        change.done(note=flag_reason[:200])

        return Response(ImageDetailSerializer(image).data)
    
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def rectify(self, request, pk=None):
        """Mark flagged image as rectified (for data annotators)"""
        self.get_object()  # Checks that this user may see the image.
        image = Image.objects.select_for_update(of=('self',)).select_related('batch').get(pk=pk)
        change = Change(request, image, 'rectify', check_base=True)
        refused = change.refused()
        if refused:
            return refused

        # Check if image is flagged
        if image.verification_status != 'flagged':
            return Response(
                {'error': 'Only flagged images can be marked as rectified'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Check if user is the assigned annotator
        if image.assigned_to != request.user:
            user_role = getattr(request.user, 'role', None)
            # Allow admins to rectify any image
            if user_role not in ['data_admin', 'ml_engineer', 'super_admin']:
                return Response(
                    {'error': 'You can only rectify images assigned to you'},
                    status=status.HTTP_403_FORBIDDEN
                )
        
        # Update verification status
        image.verification_status = 'rectified'
        image.rectified_by = request.user
        image.rectified_at = timezone.now()

        image.save()
        change.done()

        return Response(ImageDetailSerializer(image).data)

    @action(detail=True, methods=['get'])
    def history(self, request, pk=None):
        """Every change to this image, newest first (reviewers only). See core/image_events.py.

        Also lists the changes the server refused: retries (duplicate), late copies (stale),
        changes made on an old view (overtaken) and moves the status rules do not allow.
        """
        if getattr(request.user, 'role', None) not in ['data_admin', 'ml_engineer', 'super_admin']:
            return Response({'error': 'Only data admins and ML engineers can see the history'},
                            status=status.HTTP_403_FORBIDDEN)
        image = self.get_object()
        names = dict(ClassLabel.objects.filter(batch_id=image.batch_id).values_list('id', 'name'))

        def readable(state):
            state = dict(state or {})
            if 'class' in state:
                state['class_name'] = names.get(state['class']) if state['class'] else None
            return state

        events = image.events.select_related('user').order_by('-id')[:300]
        return Response({
            'image': image.id,
            'version': image.version,
            'events': [{
                'id': e.id,
                'at': e.created_at,
                'user': e.user.username if e.user else None,
                'action': e.action,
                'outcome': e.outcome,
                'source': e.source,
                'device': e.device,
                'seq': e.seq,
                'base_version': e.base_version,
                'version': e.version_after,
                'before': readable(e.before),
                'after': readable(e.after),
                'note': e.note,
            } for e in events],
        })

    def _update_batch_stats(self, batch):
        """Update batch statistics - only count active images (single query)"""
        active_images = batch.images.filter(is_active=True)
        stats = active_images.aggregate(
            total=Count('id'),
            annotated=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
            verified=Count('id', filter=Q(status='verified'))
        )
        batch.total_images = stats['total']
        batch.annotated_images = stats['annotated']
        batch.verified_images = stats['verified']
        batch.save(update_fields=['total_images', 'annotated_images', 'verified_images'])
    
    @action(detail=False, methods=['get'])
    def my_work(self, request):
        """Get current user's assigned work"""
        user = request.user
        
        # Only show active images
        assigned = Image.objects.filter(assigned_to=user, is_active=True)
        # An old desktop or mobile app cannot show classification batches.
        old_app = not client_supports_classification(request)
        if old_app:
            assigned = assigned.exclude(batch__project__task_type='classification')
        pending = assigned.filter(status__in=['inferred', 'being_annotated'])
        completed = assigned.filter(status__in=Image.DONE_STATUSES)
        
        # Group by batch - only show batches with active assigned images
        batches = Batch.objects.filter(images__assigned_to=user, images__is_active=True).distinct()
        if old_app:
            batches = batches.exclude(project__task_type='classification')
        batch_stats = []
        
        for batch in batches:
            batch_images = assigned.filter(batch=batch)
            batch_stats.append({
                'batch': BatchListSerializer(batch).data,
                'total': batch_images.count(),
                'pending': batch_images.filter(status__in=['inferred', 'being_annotated']).count(),
                'completed': batch_images.filter(status__in=Image.DONE_STATUSES).count()
            })
        
        return Response({
            'total_assigned': assigned.count(),
            'pending': pending.count(),
            'completed': completed.count(),
            'batches': batch_stats
        })

    @action(detail=False, methods=['get'])
    def review_queue(self, request):
        """Admins: the batches with images waiting for review, oldest waiting image first.

        Per batch: "waiting" (annotated, not verified yet), "flagged" (sent back to the
        annotator and not fixed yet) and "oldest" (when the oldest waiting image was done).
        Used by the Review tab of the Android app.
        """
        if getattr(request.user, 'role', None) not in UserViewSet.ADMIN_ROLES:
            return Response({'error': 'Only admins can review'}, status=status.HTTP_403_FORBIDDEN)
        live = Image.objects.filter(is_active=True, batch__is_deleted=False)
        waiting = {r['batch']: r for r in live.filter(status='annotated').values('batch').annotate(
            n=Count('id'), oldest=Min('annotated_at'))}
        flagged = dict(live.filter(verification_status='flagged').exclude(status='verified')
                       .values('batch').annotate(n=Count('id')).values_list('batch', 'n'))
        ids = set(waiting) | set(flagged)
        batches = {b.id: b for b in Batch.objects.filter(pk__in=ids).select_related('project')}
        rows = []
        for batch_id in ids:
            batch = batches.get(batch_id)
            if batch is None:
                continue
            w = waiting.get(batch_id)
            rows.append({
                'batch': BatchListSerializer(batch).data,
                'waiting': w['n'] if w else 0,
                'flagged': flagged.get(batch_id, 0),
                'oldest': w['oldest'] if w else None,
            })
        # Oldest waiting work first. Batches with only flagged images go last.
        rows.sort(key=lambda r: (r['oldest'] is None, r['oldest'] or timezone.now(), r['batch']['id']))
        return Response({
            'waiting': sum(r['waiting'] for r in rows),
            'flagged': sum(r['flagged'] for r in rows),
            'batches': rows,
        })

    @action(detail=False, methods=['post'])
    def bulk_move(self, request):
        """Move images to another batch. Admins only.

        Body: {"image_ids": [..], "target_batch_id": n}
        Answer: {"moved": n, "skipped": n, "missing": n, "target": {"id", "name"}}
        Boxes, status and the assigned annotator move with each image. An image whose file
        name is already in the target batch is skipped. See add_data.move_images.
        """
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response({'error': 'Only admins can move images'}, status=status.HTTP_403_FORBIDDEN)
        # {"new_batch_name": "..."} in place of target_batch_id: a new batch is made in the
        # same project, with the class list of the images' batch, and the images move there.
        if request.data.get('new_batch_name') is not None:
            try:
                target, result = add_data.move_to_new_batch(
                    request.data.get('image_ids'), request.data.get('new_batch_name'), request.user)
            except ValueError as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            logger.info('%s moved %s images to the new batch %s', request.user.username, result['moved'], target.id)
            return Response({**result, 'created': True, 'target': {'id': target.id, 'name': target.name}},
                            status=status.HTTP_201_CREATED)
        try:
            target = Batch.objects.get(pk=int(request.data.get('target_batch_id')), is_deleted=False)
        except (Batch.DoesNotExist, TypeError, ValueError):
            return Response({'error': 'Choose the batch to move the images to'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            result = add_data.move_images(request.data.get('image_ids'), target)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        logger.info('%s moved %s images to batch %s (%s skipped)',
                    request.user.username, result['moved'], target.id, result['skipped'])
        return Response({**result, 'target': {'id': target.id, 'name': target.name}})

    @action(detail=False, methods=['post'])
    def bulk_delete(self, request):
        """Soft delete multiple images by marking them as inactive"""
        image_ids = request.data.get('image_ids', [])
        
        if not image_ids:
            return Response(
                {'error': 'No image IDs provided'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get images and mark as inactive
        images = Image.objects.filter(id__in=image_ids)
        
        if not images.exists():
            return Response(
                {'error': 'No images found with provided IDs'},
                status=status.HTTP_404_NOT_FOUND
            )
        
        # Mark images as inactive (soft delete)
        updated_count = images.update(is_active=False, deleted_at=timezone.now())
        
        # Update batch stats for affected batches
        affected_batches = Batch.objects.filter(images__id__in=image_ids).distinct()
        for batch in affected_batches:
            self._update_batch_stats(batch)
        
        return Response({
            'message': f'Successfully marked {updated_count} image(s) as inactive',
            'deleted_count': updated_count
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'])
    def trash(self, request):
        """Get paginated list of trashed (soft-deleted) images"""
        # Only admins can access trash
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only admins can access trash'},
                status=status.HTTP_403_FORBIDDEN
            )

        images = Image.objects.filter(is_active=False).select_related(
            'batch'
        ).prefetch_related(
            'annotations'
        ).order_by('-deleted_at')

        # Pagination
        page = int(request.query_params.get('page', 1))
        page_size = int(request.query_params.get('page_size', 20))
        total_count = images.count()
        start_idx = (page - 1) * page_size
        end_idx = start_idx + page_size
        paginated_images = images[start_idx:end_idx]

        return Response({
            'results': TrashImageSerializer(paginated_images, many=True).data,
            'total_count': total_count,
            'page': page,
            'page_size': page_size,
            'has_next': end_idx < total_count,
            'has_previous': page > 1,
        })

    @action(detail=False, methods=['post'])
    def restore(self, request):
        """Restore trashed images back to their batches"""
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only admins can restore images'},
                status=status.HTTP_403_FORBIDDEN
            )

        image_ids = request.data.get('image_ids', [])
        if not image_ids:
            return Response(
                {'error': 'No image IDs provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        images = Image.objects.filter(id__in=image_ids, is_active=False)
        if not images.exists():
            return Response(
                {'error': 'No trashed images found with provided IDs'},
                status=status.HTTP_404_NOT_FOUND
            )

        restored_count = images.update(is_active=True, deleted_at=None)

        # Update batch stats and un-hide batches for affected batches
        affected_batches = Batch.objects.filter(images__id__in=image_ids).distinct()
        for batch in affected_batches:
            if batch.is_deleted:
                batch.is_deleted = False
                batch.save(update_fields=['is_deleted'])
            self._update_batch_stats(batch)

        return Response({
            'message': f'Successfully restored {restored_count} image(s)',
            'restored_count': restored_count
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def permanent_delete(self, request):
        """Permanently delete trashed images (hard delete with file removal)"""
        user_role = getattr(request.user, 'role', None)
        if user_role not in ['ml_engineer', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers and Super Admins can permanently delete'},
                status=status.HTTP_403_FORBIDDEN
            )

        image_ids = request.data.get('image_ids', [])
        if not image_ids:
            return Response(
                {'error': 'No image IDs provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        images = Image.objects.filter(id__in=image_ids, is_active=False)
        if not images.exists():
            return Response(
                {'error': 'No trashed images found with provided IDs'},
                status=status.HTTP_404_NOT_FOUND
            )

        # Track affected batches before deletion
        affected_batch_ids = list(images.values_list('batch_id', flat=True).distinct())
        deleted_count = 0

        for image in images:
            # Delete from R2 storage
            if image.s3_key:
                try:
                    r2_storage.delete_file(image.s3_key)
                except Exception as e:
                    logger.warning(f"Failed to delete image from R2 at {image.s3_key}: {e}")

            # Delete local image file
            if image.file_path and os.path.exists(image.file_path):
                try:
                    os.remove(image.file_path)
                except Exception as e:
                    logger.warning(f"Failed to delete image file at {image.file_path}: {e}")

            # Delete local annotation file
            if image.annotation_path and os.path.exists(image.annotation_path):
                try:
                    os.remove(image.annotation_path)
                except Exception as e:
                    logger.warning(f"Failed to delete annotation file at {image.annotation_path}: {e}")

            image.delete()
            deleted_count += 1

        # Clean up batches with no images left
        for batch_id in affected_batch_ids:
            try:
                batch = Batch.objects.get(id=batch_id)
                if batch.images.count() == 0 and add_data.files_used_by_other_batches(batch):
                    # Images that were moved to another batch still have their files in this
                    # batch's folder. Remove the empty batch, keep the folder.
                    batch.delete()
                elif batch.images.count() == 0:
                    # No images left at all — hard delete the batch
                    if batch.local_path and os.path.exists(batch.local_path):
                        try:
                            shutil.rmtree(batch.local_path)
                        except Exception as e:
                            logger.warning(f"Failed to delete batch files at {batch.local_path}: {e}")
                    batch_media_path = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch.id))
                    if os.path.exists(batch_media_path):
                        try:
                            shutil.rmtree(batch_media_path)
                        except Exception as e:
                            logger.warning(f"Failed to delete batch media at {batch_media_path}: {e}")
                    batch.delete()
                else:
                    batch.total_images = batch.images.filter(is_active=True).count()
                    self._update_batch_stats(batch)
            except Batch.DoesNotExist:
                pass

        return Response({
            'message': f'Permanently deleted {deleted_count} image(s)',
            'deleted_count': deleted_count
        }, status=status.HTTP_200_OK)


# ============== Assignments ==============

class AssignmentViewSet(viewsets.ModelViewSet):
    """ViewSet for managing image assignments"""
    queryset = Assignment.objects.all()
    serializer_class = AssignmentSerializer
    
    def create(self, request):
        """Create new assignment (assign images to annotator)"""
        serializer = AssignmentCreateSerializer(data=request.data)
        
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        
        try:
            batch = Batch.objects.get(id=data['batch_id'])
            annotator = User.objects.get(id=data['annotator_id'], role='data_annotator', is_active=True)
        except (Batch.DoesNotExist, User.DoesNotExist) as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Update images - only active images
        Image.objects.filter(
            id__in=data['image_ids'],
            batch=batch,
            is_active=True
        ).update(
            assigned_to=annotator,
            assigned_at=timezone.now()
        )
        
        # Create assignment record
        assignment = Assignment.objects.create(
            batch=batch,
            annotator=annotator,
            assigned_by=request.user,
            image_ids=data['image_ids'],
            total_assigned=len(data['image_ids'])
        )
        
        # Update batch status
        if batch.status == 'ready':
            batch.status = 'in_progress'
            batch.save()
        
        return Response(
            AssignmentSerializer(assignment).data,
            status=status.HTTP_201_CREATED
        )
    
    @action(detail=False, methods=['get'])
    def by_batch(self, request):
        """Get assignments for a specific batch"""
        batch_id = request.query_params.get('batch_id')
        if not batch_id:
            return Response(
                {'error': 'batch_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        assignments = Assignment.objects.filter(batch_id=batch_id)
        return Response(AssignmentSerializer(assignments, many=True).data)
    
    @action(detail=False, methods=['get'])
    def annotator_speeds(self, request):
        """Speed, daily output and backlog of each annotator, for the assign dialog. ?batch_id=."""
        if request.user.role not in ('super_admin', 'ml_engineer', 'data_admin'):
            return Response({'error': 'Only admins can see annotator speeds'}, status=status.HTTP_403_FORBIDDEN)
        try:
            batch = Batch.objects.get(id=int(request.query_params.get('batch_id')))
        except (TypeError, ValueError, Batch.DoesNotExist):
            return Response({'error': 'Batch not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response({
            'recent_days': workload.RECENT_DAYS,
            'default_seconds_per_image': workload.DEFAULT_SECONDS_PER_IMAGE,
            'annotators': workload.annotator_speeds(batch),
        })

    @action(detail=False, methods=['post'])
    def smart_assign(self, request):
        """Smart image assignment with various distribution algorithms"""
        serializer = SmartAssignmentSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        
        try:
            batch = Batch.objects.get(id=data['batch_id'])
        except Batch.DoesNotExist:
            return Response({'error': 'Batch not found'}, status=status.HTTP_404_NOT_FOUND)
        
        # Get images to assign - only active images
        if 'image_ids' in data and data['image_ids']:
            images = Image.objects.filter(id__in=data['image_ids'], batch=batch, is_active=True)
        else:
            # Get all unassigned active images
            images = Image.objects.filter(batch=batch, assigned_to__isnull=True, is_active=True)
        
        # Import order, so each person gets runs of neighbouring images (for video, a
        # continuous stretch of road).
        image_ids = list(images.order_by('id').values_list('id', flat=True))
        if data.get('total_count'):
            image_ids = image_ids[:data['total_count']]
        total_images = len(image_ids)

        if total_images == 0:
            return Response({'error': 'No images available for assignment'}, status=status.HTTP_400_BAD_REQUEST)
        
        mode = data['distribution_mode']
        allocations = data.get('annotator_allocations', [])
        
        # Build assignment plan based on mode
        assignment_plan = []  # List of (annotator_id, [image_ids])
        
        if mode == 'equal':
            # Divide equally among all provided annotators
            if not allocations:
                return Response({'error': 'Provide annotator_allocations for equal distribution'}, status=status.HTTP_400_BAD_REQUEST)
            
            annotator_ids = [a['annotator_id'] for a in allocations]
            per_annotator = total_images // len(annotator_ids)
            remainder = total_images % len(annotator_ids)
            
            idx = 0
            for i, annotator_id in enumerate(annotator_ids):
                count = per_annotator + (1 if i < remainder else 0)
                assignment_plan.append((annotator_id, image_ids[idx:idx+count]))
                idx += count
        
        elif mode == 'fixed_count':
            # Fixed count per annotator
            count = data.get('count_per_annotator', 10)
            annotator_ids = [a['annotator_id'] for a in allocations]
            
            idx = 0
            for annotator_id in annotator_ids:
                if idx >= total_images:
                    break
                end_idx = min(idx + count, total_images)
                assignment_plan.append((annotator_id, image_ids[idx:end_idx]))
                idx = end_idx
        
        elif mode == 'percentage':
            # By percentage
            idx = 0
            for allocation in allocations:
                annotator_id = allocation['annotator_id']
                percentage = allocation.get('percentage', 0)
                count = int(total_images * percentage / 100)
                if count > 0 and idx < total_images:
                    end_idx = min(idx + count, total_images)
                    assignment_plan.append((annotator_id, image_ids[idx:end_idx]))
                    idx = end_idx
            
            # Assign remaining to last annotator
            if idx < total_images and allocations:
                last_annotator = allocations[-1]['annotator_id']
                if assignment_plan and assignment_plan[-1][0] == last_annotator:
                    old_ids = assignment_plan[-1][1]
                    assignment_plan[-1] = (last_annotator, old_ids + image_ids[idx:])
                else:
                    assignment_plan.append((last_annotator, image_ids[idx:]))
        
        elif mode == 'speed_based':
            # Split so everyone finishes this batch at about the same time: by images a day,
            # counting what each person already has pending in this batch.
            annotator_ids = [a['annotator_id'] for a in allocations]
            counts = workload.plan_fastest_finish(workload.annotator_speeds(batch, annotator_ids), total_images)
            idx = 0
            for annotator_id in annotator_ids:
                count = counts.get(annotator_id, 0)
                if count > 0:
                    assignment_plan.append((annotator_id, image_ids[idx:idx + count]))
                    idx += count
        
        elif mode == 'round_robin':
            # Round robin distribution
            annotator_ids = [a['annotator_id'] for a in allocations]
            annotator_images = {aid: [] for aid in annotator_ids}
            
            for i, img_id in enumerate(image_ids):
                annotator_id = annotator_ids[i % len(annotator_ids)]
                annotator_images[annotator_id].append(img_id)
            
            for annotator_id, imgs in annotator_images.items():
                if imgs:
                    assignment_plan.append((annotator_id, imgs))
        
        # Execute assignments
        results = []
        for annotator_id, assigned_ids in assignment_plan:
            if not assigned_ids:
                continue
                
            try:
                annotator = User.objects.get(id=annotator_id, role='data_annotator', is_active=True)
            except User.DoesNotExist:
                continue
            
            # Update images
            Image.objects.filter(id__in=assigned_ids).update(
                assigned_to=annotator,
                assigned_at=timezone.now()
            )
            
            # Create assignment record
            assignment = Assignment.objects.create(
                batch=batch,
                annotator=annotator,
                assigned_by=request.user,
                image_ids=assigned_ids,
                total_assigned=len(assigned_ids)
            )
            
            results.append({
                'annotator_id': annotator_id,
                'annotator_name': annotator.username,
                'assigned_count': len(assigned_ids)
            })
        
        # Update batch status
        if batch.status == 'ready':
            batch.status = 'in_progress'
            batch.save()
        
        return Response({
            'success': True,
            'distribution_mode': mode,
            'total_assigned': sum(len(ids) for _, ids in assignment_plan),
            'assignments': results
        })
    
    @action(detail=False, methods=['post'])
    def reallocate_work(self, request):
        """Reallocate pending work from one annotator to another (load balancing)"""
        serializer = WorkReallocationSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        
        try:
            batch = Batch.objects.get(id=data['batch_id'])
            from_annotator = User.objects.get(id=data['from_annotator_id'])
            to_annotator = User.objects.get(id=data['to_annotator_id'], role='data_annotator', is_active=True)
        except (Batch.DoesNotExist, User.DoesNotExist) as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        
        # Get pending images from source annotator - only active images
        images_query = Image.objects.filter(
            batch=batch,
            assigned_to=from_annotator,
            is_active=True
        )
        
        if data.get('only_pending', True):
            images_query = images_query.filter(status__in=['inferred', 'being_annotated'])
        
        # Limit to requested count
        images_to_transfer = list(images_query.values_list('id', flat=True)[:data['image_count']])
        
        if not images_to_transfer:
            return Response({'error': 'No eligible images to transfer'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Transfer images
        Image.objects.filter(id__in=images_to_transfer).update(
            assigned_to=to_annotator,
            assigned_at=timezone.now()
        )
        
        # Create assignment record
        Assignment.objects.create(
            batch=batch,
            annotator=to_annotator,
            assigned_by=request.user,
            image_ids=images_to_transfer,
            total_assigned=len(images_to_transfer)
        )
        
        return Response({
            'success': True,
            'transferred_count': len(images_to_transfer),
            'from_annotator': from_annotator.username,
            'to_annotator': to_annotator.username
        })
    
    @action(detail=False, methods=['post'])
    def reassign_images(self, request):
        """
        Flexible image reassignment from one annotator to one or more others.
        Supports:
        - Reassign n images from X to Y (single mode)
        - Distribute n images from X among W, Y, Z (distribute mode)
        """
        from .serializers import ReassignImagesSerializer
        
        serializer = ReassignImagesSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        data = serializer.validated_data
        
        try:
            batch = Batch.objects.get(id=data['batch_id'])
            from_annotator = User.objects.get(id=data['from_annotator_id'])
        except (Batch.DoesNotExist, User.DoesNotExist) as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        
        # Get images to reassign from source annotator
        images_query = Image.objects.filter(
            batch=batch,
            assigned_to=from_annotator,
            is_active=True
        )
        
        # Filter by pending status if requested
        if data.get('only_pending', True):
            images_query = images_query.filter(status__in=['inferred', 'being_annotated'])
        
        # Limit to requested count
        available_count = images_query.count()
        requested_count = data['image_count']
        
        if available_count == 0:
            return Response({
                'error': f'No eligible images found for {from_annotator.username}'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        actual_count = min(requested_count, available_count)
        images_to_reassign = list(images_query.values_list('id', flat=True)[:actual_count])
        
        mode = data['mode']
        results = []
        
        if mode == 'single':
            # Reassign all to single annotator
            try:
                to_annotator = User.objects.get(id=data['to_annotator_id'], role='data_annotator', is_active=True)
            except User.DoesNotExist:
                return Response({'error': 'Target annotator not found'}, status=status.HTTP_400_BAD_REQUEST)
            
            # Update images
            Image.objects.filter(id__in=images_to_reassign).update(
                assigned_to=to_annotator,
                assigned_at=timezone.now()
            )
            
            # Create assignment record
            Assignment.objects.create(
                batch=batch,
                annotator=to_annotator,
                assigned_by=request.user,
                image_ids=images_to_reassign,
                total_assigned=len(images_to_reassign)
            )
            
            results.append({
                'annotator_id': to_annotator.id,
                'annotator_name': to_annotator.username,
                'assigned_count': len(images_to_reassign)
            })
        
        elif mode == 'distribute':
            # Distribute among multiple annotators
            target_annotators = data['target_annotators']
            distribution_method = data.get('distribution_method', 'equal')
            
            # Validate target annotators
            annotator_ids = [ta['annotator_id'] for ta in target_annotators]
            valid_annotators = list(User.objects.filter(
                id__in=annotator_ids,
                role='data_annotator',
                is_active=True
            ))
            
            if len(valid_annotators) < 2:
                return Response({
                    'error': 'Need at least 2 valid annotators for distribution'
                }, status=status.HTTP_400_BAD_REQUEST)
            
            # Build distribution plan
            total_images = len(images_to_reassign)
            distribution = []
            
            if distribution_method == 'equal':
                # Divide equally among all annotators
                per_annotator = total_images // len(valid_annotators)
                remainder = total_images % len(valid_annotators)
                
                idx = 0
                for i, annotator in enumerate(valid_annotators):
                    count = per_annotator + (1 if i < remainder else 0)
                    if count > 0:
                        distribution.append({
                            'annotator': annotator,
                            'image_ids': images_to_reassign[idx:idx+count]
                        })
                        idx += count
            
            elif distribution_method == 'percentage':
                # By percentage
                idx = 0
                for ta in target_annotators:
                    annotator_id = ta['annotator_id']
                    percentage = ta.get('percentage', 0)
                    
                    try:
                        annotator = User.objects.get(id=annotator_id, role='data_annotator', is_active=True)
                    except User.DoesNotExist:
                        continue
                    
                    count = int(total_images * percentage / 100)
                    if count > 0 and idx < total_images:
                        end_idx = min(idx + count, total_images)
                        distribution.append({
                            'annotator': annotator,
                            'image_ids': images_to_reassign[idx:end_idx]
                        })
                        idx = end_idx
                
                # Assign remainder to last annotator
                if idx < total_images and distribution:
                    distribution[-1]['image_ids'].extend(images_to_reassign[idx:])
            
            # Execute distribution
            for item in distribution:
                annotator = item['annotator']
                assigned_ids = item['image_ids']
                
                if not assigned_ids:
                    continue
                
                # Update images
                Image.objects.filter(id__in=assigned_ids).update(
                    assigned_to=annotator,
                    assigned_at=timezone.now()
                )
                
                # Create assignment record
                Assignment.objects.create(
                    batch=batch,
                    annotator=annotator,
                    assigned_by=request.user,
                    image_ids=assigned_ids,
                    total_assigned=len(assigned_ids)
                )
                
                results.append({
                    'annotator_id': annotator.id,
                    'annotator_name': annotator.username,
                    'assigned_count': len(assigned_ids)
                })
        
        return Response({
            'success': True,
            'mode': mode,
            'from_annotator': from_annotator.username,
            'total_reassigned': sum(r['assigned_count'] for r in results),
            'requested_count': requested_count,
            'available_count': available_count,
            'assignments': results
        })
    
    @action(detail=False, methods=['get'])
    def batch_annotator_summary(self, request):
        """
        Get summary of image assignments per annotator for a batch.
        Useful for the reassignment UI to show current state.
        """
        batch_id = request.query_params.get('batch_id')
        if not batch_id:
            return Response({'error': 'batch_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            batch = Batch.objects.get(id=batch_id)
        except Batch.DoesNotExist:
            return Response({'error': 'Batch not found'}, status=status.HTTP_404_NOT_FOUND)
        
        # Get all assigned images grouped by annotator
        from django.db.models import Count, Q
        
        # Get annotator summaries
        annotator_summary = Image.objects.filter(
            batch=batch,
            is_active=True,
            assigned_to__isnull=False
        ).values(
            'assigned_to__id',
            'assigned_to__username',
            'assigned_to__first_name',
            'assigned_to__last_name'
        ).annotate(
            total_assigned=Count('id'),
            pending=Count('id', filter=Q(status__in=['inferred', 'being_annotated'])),
            completed=Count('id', filter=Q(status__in=Image.DONE_STATUSES))
        ).order_by('-total_assigned')
        
        # Get unassigned count
        unassigned_count = Image.objects.filter(
            batch=batch,
            is_active=True,
            assigned_to__isnull=True
        ).count()
        
        # Format response
        annotators = []
        for item in annotator_summary:
            full_name = f"{item['assigned_to__first_name'] or ''} {item['assigned_to__last_name'] or ''}".strip()
            annotators.append({
                'id': item['assigned_to__id'],
                'username': item['assigned_to__username'],
                'full_name': full_name or item['assigned_to__username'],
                'total_assigned': item['total_assigned'],
                'pending': item['pending'],
                'completed': item['completed']
            })
        
        return Response({
            'batch_id': batch.id,
            'batch_name': batch.name,
            'annotators': annotators,
            'unassigned_count': unassigned_count,
            'total_images': batch.images.filter(is_active=True).count()
        })


# ============== Annotations ==============

class AnnotationViewSet(viewsets.ModelViewSet):
    """ViewSet for managing individual annotations"""
    queryset = Annotation.objects.all()
    serializer_class = AnnotationSerializer
    
    def get_queryset(self):
        queryset = Annotation.objects.all()
        
        image_id = self.request.query_params.get('image')
        if image_id:
            queryset = queryset.filter(image_id=image_id)
        
        return queryset
    
    @action(detail=True, methods=['post'])
    def suppress_issue(self, request, pk=None):
        """Suppress or unsuppress a quality issue on an annotation"""
        annotation = self.get_object()
        
        suppress = request.data.get('suppress', True)
        note = request.data.get('note', '')
        
        if suppress:
            annotation.quality_issue_suppressed = True
            annotation.quality_suppressed_by = request.user
            annotation.quality_suppressed_at = timezone.now()
            annotation.quality_suppression_note = note
        else:
            # Unsuppress
            annotation.quality_issue_suppressed = False
            annotation.quality_suppressed_by = None
            annotation.quality_suppressed_at = None
            annotation.quality_suppression_note = ''
        
        annotation.save()
        
        return Response(AnnotationSerializer(annotation).data)


# ============== YOLO Models ==============

class YOLOModelViewSet(viewsets.ModelViewSet):
    """ViewSet for managing YOLO models"""
    queryset = YOLOModel.objects.all()
    parser_classes = (MultiPartParser, FormParser)
    
    def get_serializer_class(self):
        if self.action == 'list':
            return YOLOModelListSerializer
        return YOLOModelSerializer
    
    def get_queryset(self):
        queryset = YOLOModel.objects.all()
        
        # Filter by active status
        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == 'true')
        
        return queryset
    
    def create(self, request):
        """Upload a new YOLO model"""
        name = request.data.get('name')
        version = request.data.get('version')
        description = request.data.get('description', '')
        model_file = request.FILES.get('file')
        class_names_str = request.data.get('class_names', '[]')
        
        if not all([name, version, model_file]):
            return Response(
                {'error': 'Name, version, and file are required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Check if version already exists for this model
        if YOLOModel.objects.filter(name=name, version=version).exists():
            return Response(
                {'error': f'Version {version} already exists for model {name}'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Validate file extension
        file_ext = os.path.splitext(model_file.name)[1].lower()
        if file_ext not in ['.pt', '.onnx']:
            return Response(
                {'error': 'Invalid file type. Only .pt and .onnx files are supported'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Create directory for models
        models_dir = os.path.join(settings.MEDIA_ROOT, 'yolo_models')
        os.makedirs(models_dir, exist_ok=True)
        
        # Save file with unique name
        safe_name = re.sub(r'[^a-zA-Z0-9_-]', '_', name)
        file_name = f"{safe_name}_v{version}{file_ext}"
        file_path = os.path.join(models_dir, file_name)
        
        # Handle duplicate filenames
        counter = 1
        while os.path.exists(file_path):
            file_name = f"{safe_name}_v{version}_{counter}{file_ext}"
            file_path = os.path.join(models_dir, file_name)
            counter += 1
        
        # Save the file
        with open(file_path, 'wb+') as destination:
            for chunk in model_file.chunks():
                destination.write(chunk)
        
        # Parse class names
        import json
        try:
            class_names = json.loads(class_names_str) if class_names_str else []
        except json.JSONDecodeError:
            # Try parsing as newline-separated text
            class_names = [line.strip() for line in class_names_str.split('\n') if line.strip()]
        
        # Create model record
        yolo_model = YOLOModel.objects.create(
            name=name,
            version=version,
            description=description,
            file_path=file_path,
            file_name=file_name,
            file_size=model_file.size,
            model_type=file_ext[1:],  # 'pt' or 'onnx'
            uploaded_by=request.user,
            class_names=class_names
        )
        
        return Response(
            YOLOModelSerializer(yolo_model).data,
            status=status.HTTP_201_CREATED
        )
    
    def update(self, request, *args, **kwargs):
        """Update model - ML Engineers and Data Admins only"""
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers, Data Admins, and Super Admins can update models'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().update(request, *args, **kwargs)
    
    def partial_update(self, request, *args, **kwargs):
        """Partial update model - ML Engineers and Data Admins only"""
        if not request.user.is_authenticated:
            return Response(
                {'error': 'Authentication required'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if getattr(request.user, 'role', None) not in ['ml_engineer', 'data_admin', 'super_admin']:
            return Response(
                {'error': 'Only ML Engineers, Data Admins, and Super Admins can update models'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().partial_update(request, *args, **kwargs)
    
    @action(detail=True, methods=['post'])
    def toggle_active(self, request, pk=None):
        """Toggle model active status"""
        model = self.get_object()
        model.is_active = not model.is_active
        model.save()
        return Response(YOLOModelSerializer(model).data)
    
    @action(detail=True, methods=['post'])
    def update_class_names(self, request, pk=None):
        """Update class names for a model"""
        model = self.get_object()
        class_names = request.data.get('class_names', [])
        
        if isinstance(class_names, str):
            class_names = [line.strip() for line in class_names.split('\n') if line.strip()]
        
        model.class_names = class_names
        model.save()
        return Response(YOLOModelSerializer(model).data)
    
    @action(detail=False, methods=['get'])
    def active_models(self, request):
        """Get only active models for dropdown selection.

        These dropdowns pick a model that finds boxes, so classifiers are left out.
        """
        models = YOLOModel.objects.filter(is_active=True, task='detect')
        return Response(YOLOModelListSerializer(models, many=True).data)


# ============== Analytics ==============

class AnalyticsView(APIView):
    """Analytics endpoints for ML Engineers"""

    RANGE_MAP = {
        '1h': timedelta(hours=1),
        '6h': timedelta(hours=6),
        '12h': timedelta(hours=12),
        '24h': timedelta(hours=24),
        '48h': timedelta(hours=48),
        '7d': timedelta(days=7),
        '14d': timedelta(days=14),
        '30d': timedelta(days=30),
        '90d': timedelta(days=90),
        '180d': timedelta(days=180),
        '1y': timedelta(days=365),
        '2y': timedelta(days=730),
        '5y': timedelta(days=1825),
        '10y': timedelta(days=3650),
    }

    AGGREGATE_MAP = {
        '1min': ('minute', 1), '2min': ('minute', 2), '5min': ('minute', 5),
        '10min': ('minute', 10), '15min': ('minute', 15), '30min': ('minute', 30),
        '1hour': ('hour', 1), '2hour': ('hour', 2), '3hour': ('hour', 3),
        '6hour': ('hour', 6), '12hour': ('hour', 12), '24hour': ('hour', 24),
        '1day': ('day', 1),
        '1week': ('week', 1), '2week': ('week', 2), '4week': ('week', 4),
        '1month': ('month', 1), '2month': ('month', 2), '3month': ('month', 3),
        '4month': ('month', 4), '6month': ('month', 6),
        '1year': ('year', 1), '2year': ('year', 2), '5year': ('year', 5), '10year': ('year', 10),
    }

    @staticmethod
    def _id_list(raw):
        """Turn "3" or "3,7" from the query string into [3] or [3, 7]. Bad values are skipped."""
        return [int(part) for part in (raw or '').split(',') if part.strip().isdigit()]

    def _floor_period(self, period, base_unit, multiplier):
        """Floor a datetime to the nearest N-unit boundary for multi-unit aggregation."""
        if base_unit == 'minute':
            return period.replace(minute=(period.minute // multiplier) * multiplier, second=0, microsecond=0)
        elif base_unit == 'hour':
            return period.replace(hour=(period.hour // multiplier) * multiplier, minute=0, second=0, microsecond=0)
        elif base_unit == 'week':
            ref = datetime(2000, 1, 3, tzinfo=timezone.utc)
            total_weeks = (period - ref).days // 7
            floored = (total_weeks // multiplier) * multiplier
            return ref + timedelta(weeks=floored)
        elif base_unit == 'month':
            total_months = period.year * 12 + (period.month - 1)
            floored_total = (total_months // multiplier) * multiplier
            return period.replace(
                year=floored_total // 12,
                month=floored_total % 12 + 1,
                day=1, hour=0, minute=0, second=0, microsecond=0
            )
        elif base_unit == 'year':
            return period.replace(
                year=(period.year // multiplier) * multiplier,
                month=1, day=1, hour=0, minute=0, second=0, microsecond=0
            )
        return period

    def _aggregate_trend(self, queryset_data, base_unit, multiplier):
        """Aggregate trend query results, merging periods for multi-unit intervals."""
        if multiplier == 1:
            return [
                {'period': item['period'].isoformat(), 'count': item['count']}
                for item in queryset_data
            ]

        merged = {}
        for item in queryset_data:
            floored = self._floor_period(item['period'], base_unit, multiplier)
            key = floored.isoformat()
            if key in merged:
                merged[key]['count'] += item['count']
            else:
                merged[key] = {'period': key, 'count': item['count']}

        return sorted(merged.values(), key=lambda x: x['period'])

    def get(self, request):
        user = request.user
        if not user.is_authenticated:
            return Response({'error': 'Authentication required'}, status=status.HTTP_401_UNAUTHORIZED)

        if getattr(user, 'role', None) not in ['ml_engineer', 'super_admin']:
            return Response({'error': 'Only ML Engineers can access analytics'}, status=status.HTTP_403_FORBIDDEN)

        # Get time range and aggregation from query params
        time_range = request.query_params.get('range', '30d')
        aggregate = request.query_params.get('aggregate', '1day')

        from django.db.models.functions import TruncMinute, TruncHour, TruncDay, TruncWeek, TruncMonth, TruncYear
        from django.db.models import Sum, Avg

        trunc_funcs = {
            'minute': TruncMinute, 'hour': TruncHour, 'day': TruncDay,
            'week': TruncWeek, 'month': TruncMonth, 'year': TruncYear,
        }

        # Determine time filter
        now = timezone.now()
        td = self.RANGE_MAP.get(time_range)
        time_filter = (now - td) if td else None  # None = all time

        # Determine aggregation
        base_unit, multiplier = self.AGGREGATE_MAP.get(aggregate, ('day', 1))
        trunc_func = trunc_funcs[base_unit]

        # === Filters (optional) ===
        # ?batch=3 or ?batch=3,7 and ?annotator=5. Every number on the page follows them.
        batch_ids = self._id_list(request.query_params.get('batch'))
        annotator_ids = self._id_list(request.query_params.get('annotator'))
        # ?task=detection or ?task=classification keeps only that task's batches.
        # Classification is far faster per image, so mixed numbers hide both.
        task = request.query_params.get('task')
        requested_batch_ids = batch_ids
        if task in workload.TASKS:
            task_batch_ids = set(Batch.objects.filter(workload.task_q(task, prefix='')).values_list('id', flat=True))
            batch_ids = [b for b in batch_ids if b in task_batch_ids] if batch_ids else sorted(task_batch_ids)
            batch_ids = batch_ids or [0]  # no batch of this task: match nothing
        else:
            task = None

        def ann_scope(qs):
            """Apply the filters to an Annotation queryset. The annotator is who made the box."""
            if batch_ids:
                qs = qs.filter(image__batch_id__in=batch_ids)
            if annotator_ids:
                qs = qs.filter(created_by_id__in=annotator_ids)
            return qs

        def img_scope(qs):
            """Apply the filters to an Image queryset. The annotator is who annotated the image."""
            if batch_ids:
                qs = qs.filter(batch_id__in=batch_ids)
            if annotator_ids:
                qs = qs.filter(annotated_by_id__in=annotator_ids)
            return qs

        # === Annotation Trends ===
        # Annotations created over time (boxes created)
        ann_qs = ann_scope(Annotation.objects.all())
        if time_filter:
            ann_qs = ann_qs.filter(created_at__gte=time_filter)
        annotation_trend = ann_qs.annotate(
            period=trunc_func('created_at')
        ).values('period').annotate(
            count=Count('id')
        ).order_by('period')

        # Images annotated over time
        img_qs = img_scope(Image.objects.filter(annotated_at__isnull=False))
        if time_filter:
            img_qs = img_qs.filter(annotated_at__gte=time_filter)
        image_trend = img_qs.annotate(
            period=trunc_func('annotated_at')
        ).values('period').annotate(
            count=Count('id')
        ).order_by('period')
        
        # === Overall Stats (filtered by time range) ===
        ann_stats_qs = ann_scope(Annotation.objects.all())
        if time_filter:
            ann_stats_qs = ann_stats_qs.filter(created_at__gte=time_filter)
        total_annotations = ann_stats_qs.count()

        # The pool of images the work is measured against. With an annotator filter this is
        # the images given to that person, plus any they annotated without an assignment.
        total_images_qs = Image.objects.filter(is_active=True)
        if batch_ids:
            total_images_qs = total_images_qs.filter(batch_id__in=batch_ids)
        if annotator_ids:
            total_images_qs = total_images_qs.filter(
                Q(assigned_to_id__in=annotator_ids) | Q(annotated_by_id__in=annotator_ids)
            )
        total_images = total_images_qs.count()

        annotated_qs = img_scope(Image.objects.filter(
            is_active=True,
            status__in=['annotated', 'verified']
        ))
        if time_filter:
            annotated_qs = annotated_qs.filter(annotated_at__gte=time_filter)
        annotated_images = annotated_qs.count()

        verified_qs = img_scope(Image.objects.filter(
            is_active=True,
            status='verified'
        ))
        if time_filter:
            verified_qs = verified_qs.filter(verified_at__gte=time_filter)
        verified_images = verified_qs.count()

        # === Quality Stats (filtered by time range) ===
        quality_ann_qs = ann_scope(Annotation.objects.all())
        if time_filter:
            quality_ann_qs = quality_ann_qs.filter(created_at__gte=time_filter)
        quality_distribution = quality_ann_qs.values('quality_status').annotate(
            count=Count('id')
        )
        quality_dict = {item['quality_status']: item['count'] for item in quality_distribution}
        
        total_quality_issues = (
            quality_dict.get('blurry', 0) + 
            quality_dict.get('pixelated', 0) + 
            quality_dict.get('small_object', 0)
        )
        
        # === Flagged Images Stats ===
        flagged_images = img_scope(Image.objects.filter(
            is_active=True,
            verification_status='flagged'
        )).count()
        rectified_images = img_scope(Image.objects.filter(
            is_active=True,
            verification_status='rectified'
        )).count()

        # Flagged images trend
        flagged_qs = img_scope(Image.objects.filter(flagged_at__isnull=False))
        if time_filter:
            flagged_qs = flagged_qs.filter(flagged_at__gte=time_filter)
        flagged_trend = flagged_qs.annotate(
            period=trunc_func('flagged_at')
        ).values('period').annotate(
            count=Count('id')
        ).order_by('period')

        # === Per-Annotator Trend (Images completed over time by annotator) ===
        ann_trend_qs = img_scope(Image.objects.filter(
            annotated_at__isnull=False,
            annotated_by__isnull=False
        ))
        if time_filter:
            ann_trend_qs = ann_trend_qs.filter(annotated_at__gte=time_filter)
        annotator_trend_raw = ann_trend_qs.annotate(
            period=trunc_func('annotated_at')
        ).values(
            'period',
            'annotated_by__id',
            'annotated_by__username',
            'annotated_by__first_name',
            'annotated_by__last_name'
        ).annotate(
            count=Count('id')
        ).order_by('period', 'annotated_by__id')
        
        # Group by annotator for frontend
        annotator_trends = {}
        annotator_colors = [
            '#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#8b5cf6',
            '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1'
        ]
        color_idx = 0
        # First pass: group raw data by annotator
        annotator_raw = {}
        for item in annotator_trend_raw:
            annotator_id = item['annotated_by__id']
            if annotator_id not in annotator_raw:
                name = f"{item['annotated_by__first_name'] or ''} {item['annotated_by__last_name'] or ''}".strip()
                if not name:
                    name = item['annotated_by__username']
                annotator_raw[annotator_id] = {
                    'name': name,
                    'color': annotator_colors[color_idx % len(annotator_colors)],
                    'data': []
                }
                color_idx += 1
            annotator_raw[annotator_id]['data'].append({
                'period': item['period'],
                'count': item['count']
            })
        # Second pass: aggregate each annotator's data for multi-unit intervals
        for annotator_id, info in annotator_raw.items():
            annotator_trends[annotator_id] = {
                'name': info['name'],
                'color': info['color'],
                'data': self._aggregate_trend(info['data'], base_unit, multiplier)
            }
        
        # === Class Distribution ===
        class_qs = ann_scope(Annotation.objects.all())
        if time_filter:
            class_qs = class_qs.filter(created_at__gte=time_filter)
        class_distribution = class_qs.values(
            'class_label__name', 'class_label__color'
        ).annotate(
            count=Count('id')
        ).order_by('-count')[:15]

        # === Annotator Performance ===
        # These are running totals kept per annotator and batch. They have no dates, so
        # they follow the batch and annotator filters but not the time range.
        annotator_stats_qs = AnnotatorStats.objects.filter(batch__isnull=False)
        if batch_ids:
            annotator_stats_qs = annotator_stats_qs.filter(batch_id__in=batch_ids)
        if annotator_ids:
            annotator_stats_qs = annotator_stats_qs.filter(annotator_id__in=annotator_ids)
        # One row per person and task: classification and detection speeds are never
        # added together. The speed is total time / total images, not an average of
        # batch averages (a batch of 5 images would count as much as one of 5,000).
        tasks_of = workload.batch_tasks()
        perf = {}
        for r in annotator_stats_qs.values(
            'annotator__id', 'annotator__username', 'annotator__first_name', 'annotator__last_name',
            'batch_id', 'total_images_annotated', 'total_boxes_created', 'total_time_spent_seconds',
        ):
            key = (r['annotator__id'], tasks_of.get(r['batch_id'], 'detection'))
            row = perf.setdefault(key, {**r, 'task': key[1], 'total_images': 0, 'total_boxes': 0, 'total_time': 0.0})
            row['total_images'] += r['total_images_annotated'] or 0
            row['total_boxes'] += r['total_boxes_created'] or 0
            row['total_time'] += r['total_time_spent_seconds'] or 0
        for row in perf.values():
            row['avg_speed'] = row['total_time'] / row['total_images'] if row['total_images'] else 0
        annotator_stats = sorted(
            (row for row in perf.values() if row['total_images']),
            key=lambda row: (row['task'] != 'detection', -row['total_images']),
        )
        
        # === Batch Stats ===
        batch_base_qs = Batch.objects.filter(is_deleted=False)
        if batch_ids:
            batch_base_qs = batch_base_qs.filter(id__in=batch_ids)

        batch_stats = batch_base_qs.filter(
            status__in=['ready', 'in_progress', 'completed']
        ).values('status').annotate(
            count=Count('id')
        )
        batch_dict = {item['status']: item['count'] for item in batch_stats}

        # === Breakdown by batch (the drill-down table) ===
        # One row per batch. With an annotator filter the work columns count only that
        # person's images. All counts come from one join on images, so they do not multiply.
        active_q = Q(images__is_active=True)
        who_q = Q(images__annotated_by_id__in=annotator_ids) if annotator_ids else Q()
        done_q = active_q & who_q & Q(images__status__in=['annotated', 'verified'])
        range_q = Q(images__annotated_at__gte=time_filter) if time_filter else Q()
        by_batch_rows = batch_base_qs.filter(
            status__in=['ready', 'in_progress', 'completed']
        ).annotate(
            n_total=Count('images', filter=active_q),
            n_done=Count('images', filter=done_q),
            n_done_in_range=Count('images', filter=done_q & range_q),
            n_verified=Count('images', filter=active_q & who_q & Q(images__status='verified')),
            n_flagged=Count('images', filter=active_q & who_q & Q(images__verification_status='flagged')),
            n_annotators=Count(
                'images__annotated_by',
                filter=active_q & Q(images__annotated_by__isnull=False),
                distinct=True,
            ),
        ).values(
            'id', 'name', 'status',
            'n_total', 'n_done', 'n_done_in_range', 'n_verified', 'n_flagged', 'n_annotators',
        ).order_by('-n_done_in_range', '-n_done', 'name')[:200]
        by_batch = [
            {
                'id': row['id'],
                'name': row['name'],
                'status': row['status'],
                'total_images': row['n_total'],
                'done': row['n_done'],
                'done_in_range': row['n_done_in_range'],
                'verified': row['n_verified'],
                'flagged': row['n_flagged'],
                'annotators': row['n_annotators'],
                'progress': round(row['n_done'] / row['n_total'] * 100, 1) if row['n_total'] else 0,
            }
            for row in by_batch_rows
            # With an annotator filter, hide the batches that person did not work on.
            if not annotator_ids or row['n_done'] or row['n_flagged']
        ]

        # === Choices for the filter dropdowns ===
        filter_batches_qs = Batch.objects.filter(
            is_deleted=False, status__in=['ready', 'in_progress', 'completed']
        )
        if task:
            filter_batches_qs = filter_batches_qs.filter(workload.task_q(task, prefix=''))
        filter_batches = list(filter_batches_qs.order_by('name').values('id', 'name'))
        filter_annotators = [
            {
                'id': u['id'],
                'name': f"{u['first_name'] or ''} {u['last_name'] or ''}".strip() or u['username'],
            }
            for u in User.objects.filter(is_active=True).order_by('username').values(
                'id', 'username', 'first_name', 'last_name'
            )
        ]

        # Active batches with progress
        active_batches = batch_base_qs.filter(
            status__in=['ready', 'in_progress']
        ).annotate(
            active_images=Count('images', filter=Q(images__is_active=True)),
            done_images=Count('images', filter=Q(
                images__is_active=True,
                images__status__in=['annotated', 'verified']
            ))
        ).values('id', 'name', 'active_images', 'done_images')[:10]
        
        # === QA Issues by Annotator ===
        # These counters live on the user and have no batch, so only the annotator filter applies.
        qa_users_qs = User.objects.filter(
            role='data_annotator',
            qa_annotations_validated__gt=0
        )
        if annotator_ids:
            qa_users_qs = qa_users_qs.filter(id__in=annotator_ids)
        qa_by_annotator = qa_users_qs.values(
            'username', 'first_name', 'last_name',
            'qa_annotations_validated', 'qa_issues_found',
            'qa_blurry_count', 'qa_pixelated_count', 'qa_small_object_count'
        ).order_by('-qa_issues_found')[:10]
        
        # Calculate error rates
        qa_stats = []
        for user_data in qa_by_annotator:
            validated = user_data['qa_annotations_validated']
            issues = user_data['qa_issues_found']
            error_rate = round((issues / validated) * 100, 2) if validated > 0 else 0
            qa_stats.append({
                'username': user_data['username'],
                'name': f"{user_data['first_name'] or ''} {user_data['last_name'] or ''}".strip() or user_data['username'],
                'validated': validated,
                'issues': issues,
                'error_rate': error_rate,
                'blurry': user_data['qa_blurry_count'],
                'pixelated': user_data['qa_pixelated_count'],
                'small_object': user_data['qa_small_object_count'],
            })
        
        # === Recent Activity ===
        recent_annotations = ann_scope(Annotation.objects.filter(
            created_at__gte=now - timedelta(hours=24)
        )).count()

        recent_images_done = img_scope(Image.objects.filter(
            annotated_at__gte=now - timedelta(hours=24),
            annotated_at__isnull=False
        )).count()

        return Response({
            'time_range': time_range,
            'aggregate': aggregate,
            'filters': {
                'batches': filter_batches,
                'annotators': filter_annotators,
                'applied': {'batch': requested_batch_ids, 'annotator': annotator_ids, 'task': task},
            },
            'by_batch': by_batch,
            'overview': {
                'total_annotations': total_annotations,
                'total_images': total_images,
                'annotated_images': annotated_images,
                'verified_images': verified_images,
                'completion_rate': round(annotated_images / total_images * 100, 1) if total_images > 0 else 0,
                'recent_annotations_24h': recent_annotations,
                'recent_images_24h': recent_images_done,
            },
            'quality': {
                'distribution': quality_dict,
                'total_issues': total_quality_issues,
                'issue_rate': round(total_quality_issues / total_annotations * 100, 2) if total_annotations > 0 else 0,
                'flagged_images': flagged_images,
                'rectified_images': rectified_images,
            },
            'trends': {
                'annotations': self._aggregate_trend(annotation_trend, base_unit, multiplier),
                'images': self._aggregate_trend(image_trend, base_unit, multiplier),
                'flagged': self._aggregate_trend(flagged_trend, base_unit, multiplier),
                'by_annotator': list(annotator_trends.values()),
            },
            'class_distribution': [
                {
                    'name': item['class_label__name'] or 'Unknown',
                    'color': item['class_label__color'] or '#888888',
                    'count': item['count']
                }
                for item in class_distribution
            ],
            'annotator_performance': [
                {
                    'id': item['annotator__id'],
                    'name': f"{item['annotator__first_name'] or ''} {item['annotator__last_name'] or ''}".strip() or item['annotator__username'],
                    'images': item['total_images'] or 0,
                    'boxes': item['total_boxes'] or 0,
                    'time_hours': round((item['total_time'] or 0) / 3600, 1),
                    'avg_speed': round(item['avg_speed'] or 0, 1),
                    'task': item['task'],
                }
                for item in annotator_stats
            ],
            'qa_stats': qa_stats,
            'batches': {
                'by_status': batch_dict,
                'active': list(active_batches),
            },
        })
