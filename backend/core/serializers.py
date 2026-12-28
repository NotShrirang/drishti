from rest_framework import serializers
from django.contrib.auth import authenticate
from .models import User, Batch, ClassLabel, Image, Annotation, Assignment, YOLOModel, AnnotatorStats, Project


class UserSerializer(serializers.ModelSerializer):
    """Serializer for User model"""
    qa_error_rate = serializers.FloatField(read_only=True)
    
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name', 'role', 
                  'total_annotations', 'created_at', 'is_active',
                  'qa_annotations_validated', 'qa_issues_found', 'qa_blurry_count',
                  'qa_pixelated_count', 'qa_small_object_count', 'qa_error_rate']
        # is_active is read only: the API can deactivate a user (see UserViewSet.deactivate)
        # but only the Django admin panel can make a user active again.
        read_only_fields = ['id', 'created_at', 'total_annotations', 'is_active',
                           'qa_annotations_validated', 'qa_issues_found', 'qa_blurry_count',
                           'qa_pixelated_count', 'qa_small_object_count', 'qa_error_rate']


class UserCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating new users"""
    password = serializers.CharField(write_only=True, min_length=6)
    
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'password', 'first_name', 'last_name', 'role']
    
    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user


class LoginSerializer(serializers.Serializer):
    """Serializer for user login"""
    username = serializers.CharField()
    password = serializers.CharField(write_only=True)
    
    def validate(self, data):
        user = authenticate(username=data['username'], password=data['password'])
        if not user:
            raise serializers.ValidationError("Invalid credentials")
        if not user.is_active:
            raise serializers.ValidationError("User account is disabled")
        data['user'] = user
        return data


class UpdatePasswordSerializer(serializers.Serializer):
    """Serializer for updating user password"""
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=6)
    user = UserSerializer(read_only=True)


    def validate(self, data):
        user = self.context['request'].user
        if not user.check_password(data['old_password']):
            raise serializers.ValidationError("Old password is incorrect")
        data['user'] = user
        return data


class ClassLabelSerializer(serializers.ModelSerializer):
    """Serializer for ClassLabel model"""
    class Meta:
        model = ClassLabel
        fields = ['id', 'class_id', 'name', 'color', 'count']


class AnnotationSerializer(serializers.ModelSerializer):
    """Serializer for Annotation model"""
    class_name = serializers.CharField(source='class_label.name', read_only=True)
    class_color = serializers.CharField(source='class_label.color', read_only=True)
    class_id = serializers.IntegerField(source='class_label.class_id', read_only=True)
    quality_suppressed_by_name = serializers.CharField(source='quality_suppressed_by.username', read_only=True)
    image_filename = serializers.CharField(source='image.filename', read_only=True)
    
    class Meta:
        model = Annotation
        fields = ['id', 'image', 'image_filename', 'class_label', 'class_id', 'class_name', 'class_color',
                  'x_center', 'y_center', 'width', 'height', 'quality_status', 
                  'quality_score', 'quality_issue_suppressed', 'quality_suppressed_by',
                  'quality_suppressed_by_name', 'quality_suppressed_at', 'quality_suppression_note',
                  'created_at']


class AnnotationCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating annotations"""
    class Meta:
        model = Annotation
        fields = ['id', 'image', 'class_label', 'x_center', 'y_center', 'width', 'height']


class TrashImageSerializer(serializers.ModelSerializer):
    """Serializer for trashed images"""
    batch_name = serializers.CharField(source='batch.name', read_only=True)
    annotation_count = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Image
        fields = ['id', 'filename', 'width', 'height', 'annotation_count',
                  'deleted_at', 'batch', 'batch_name', 'image_url']

    def get_annotation_count(self, obj):
        return obj.annotations.count()

    def get_image_url(self, obj):
        if obj.s3_key:
            from core.storage import r2_storage
            return r2_storage.generate_presigned_url(obj.s3_key)
        return None


class ImageListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for image lists"""
    assigned_to_name = serializers.CharField(source='assigned_to.username', read_only=True)
    annotated_by_name = serializers.CharField(source='annotated_by.username', read_only=True)
    flagged_by_name = serializers.CharField(source='flagged_by.username', read_only=True)
    annotation_count = serializers.SerializerMethodField()
    class_ids = serializers.SerializerMethodField()
    quality_issues = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()
    # 'flagged' or 'verified' when the AI admin left the image that way. Else ''.
    ai_tag = serializers.SerializerMethodField()

    def get_ai_tag(self, obj):
        from core.ai_admin.store import ai_tag
        return ai_tag(obj)

    class Meta:
        model = Image
        fields = ['id', 'filename', 'status', 'verification_status', 'assigned_to', 'assigned_to_name', 
                  'annotated_by', 'annotated_by_name', 'flagged_by', 'flagged_by_name', 
                  'flagged_at', 'flag_reason', 'rectified_at',
                  'annotation_count', 'width', 'height', 'class_ids', 'quality_issues', 'image_url',
                  'class_label', 'class_id', 'ai_tag', 'ai_status']

    # Classification projects: the class of the image (its class_id), or None.
    class_id = serializers.IntegerField(source='class_label.class_id', read_only=True, default=None)

    def get_annotation_count(self, obj):
        # Use prefetched annotations if available (avoids N+1 query)
        if hasattr(obj, '_prefetched_objects_cache') and 'annotations' in obj._prefetched_objects_cache:
            return len(obj._prefetched_objects_cache['annotations'])
        return obj.annotations.count()

    def get_class_ids(self, obj):
        """Return unique class IDs present in this image's annotations"""
        # A classified image has one class and no boxes.
        if obj.class_label_id:
            return [obj.class_label.class_id]
        if hasattr(obj, '_prefetched_objects_cache') and 'annotations' in obj._prefetched_objects_cache:
            return list(set(a.class_label.class_id for a in obj._prefetched_objects_cache['annotations']))
        return list(obj.annotations.values_list('class_label__class_id', flat=True).distinct())

    def get_quality_issues(self, obj):
        """Return count of annotations with quality issues"""
        if hasattr(obj, '_prefetched_objects_cache') and 'annotations' in obj._prefetched_objects_cache:
            return sum(1 for a in obj._prefetched_objects_cache['annotations'] if a.quality_status not in ('okay', 'unknown'))
        return obj.annotations.exclude(quality_status__in=['okay', 'unknown']).count()
    
    def get_image_url(self, obj):
        """Return presigned URL for R2 storage, or None to fall back to /serve/ endpoint"""
        if obj.s3_key:
            from core.storage import r2_storage
            return r2_storage.generate_presigned_url(obj.s3_key)
        return None


class ImageDetailSerializer(serializers.ModelSerializer):
    """Detailed serializer for single image with annotations"""
    annotations = AnnotationSerializer(many=True, read_only=True)
    assigned_to_name = serializers.CharField(source='assigned_to.username', read_only=True)
    annotated_by_name = serializers.CharField(source='annotated_by.username', read_only=True)
    verified_by_name = serializers.CharField(source='verified_by.username', read_only=True)
    flagged_by_name = serializers.CharField(source='flagged_by.username', read_only=True)
    rectified_by_name = serializers.CharField(source='rectified_by.username', read_only=True)
    batch_name = serializers.CharField(source='batch.name', read_only=True)
    class_labels = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()
    # 'detection' or 'classification'. For classification the class is in class_label / class_id.
    task_type = serializers.CharField(source='batch.task_type', read_only=True)
    class_id = serializers.IntegerField(source='class_label.class_id', read_only=True, default=None)
    # Set when the AI admin verified or flagged this image: {'label', 'verdict', 'source', 'reason',
    # 'key_frame', 'key_frame_name'}. None when a person did, or nobody yet.
    ai_review = serializers.SerializerMethodField()

    class Meta:
        model = Image
        fields = ['id', 'filename', 'file_path', 'width', 'height', 'status', 'verification_status', 'ai_review',
                  'ai_status',
                  'assigned_to', 'assigned_to_name', 'annotated_by', 'annotated_by_name',
                  'verified_by', 'verified_by_name', 'flagged_by', 'flagged_by_name',
                  'rectified_by', 'rectified_by_name', 'flag_reason',
                  'batch', 'batch_name', 'annotations', 'class_labels',
                  'task_type', 'class_label', 'class_id',
                  'annotated_at', 'verified_at', 'flagged_at', 'rectified_at', 'created_at', 'image_url',
                  'boxes_hash', 'version']

    # A fingerprint of the boxes. Send it back as "base_boxes_hash" with a save, so a
    # save does not overwrite boxes that someone else changed since (see core/box_hash.py).
    boxes_hash = serializers.SerializerMethodField()

    def get_boxes_hash(self, obj):
        from core.box_hash import hash_of_image
        return hash_of_image(obj)

    def get_ai_review(self, obj):
        # Only images that the AI admin left as they are now. This costs one query, and only
        # for those images: a person's name on the image means there is nothing to look up.
        from core.ai_admin.store import AI_USERNAME
        by_ai = (obj.status == 'verified' and obj.verified_by_id
                 and obj.verified_by.username == AI_USERNAME) or \
                (obj.verification_status == 'flagged' and obj.flagged_by_id
                 and obj.flagged_by.username == AI_USERNAME)
        if not by_ai:
            return None
        decision = (obj.ai_reviews.filter(applied=True, reverted_at__isnull=True)
                    .select_related('key_frame').order_by('-id').first())
        if decision is None:
            return None
        # An admin can accept a result by hand, so the image says what was done, not the verdict.
        label = 'Verified by AI Admin' if obj.status == 'verified' else 'Flagged by AI Admin'
        return {'label': label, 'verdict': decision.verdict, 'source': decision.source, 'reason': decision.reason,
                'key_frame': decision.key_frame_id,
                'key_frame_name': decision.key_frame.filename if decision.key_frame else ''}

    def get_class_labels(self, obj):
        # Use the batch's related class_labels instead of a separate query
        # This allows prefetch_related to optimize when loading multiple images
        # Falls back gracefully if batch isn't prefetched
        if hasattr(obj, 'batch') and obj.batch:
            # Use the related manager - will use prefetched data if available
            labels = obj.batch.class_labels.all()
        else:
            labels = ClassLabel.objects.none()
        return ClassLabelSerializer(labels, many=True).data
    
    def get_image_url(self, obj):
        """Return presigned URL for R2 storage, or None to fall back to /serve/ endpoint"""
        if obj.s3_key:
            from core.storage import r2_storage
            return r2_storage.generate_presigned_url(obj.s3_key)
        return None


class BatchListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for batch lists"""
    downloaded_by_name = serializers.CharField(source='downloaded_by.username', read_only=True)
    progress_percentage = serializers.SerializerMethodField()
    total_images = serializers.SerializerMethodField()
    annotated_images = serializers.SerializerMethodField()
    verified_images = serializers.SerializerMethodField()
    yolo_model_name = serializers.CharField(source='yolo_model.name', read_only=True)
    qa_issues = serializers.SerializerMethodField()
    project_name = serializers.CharField(source='project.name', read_only=True, default=None)

    class Meta:
        model = Batch
        fields = ['id', 'name', 'project', 'project_name', 'status', 'progress_message', 'error_message',
                  'total_images', 'annotated_images', 'verified_images', 
                  'downloaded_by', 'downloaded_by_name', 
                  'downloaded_at', 'progress_percentage', 'batch_type',
                  'yolo_model', 'yolo_model_name', 'total_videos', 'processed_videos', 'qa_issues',
                  'task_type']

    task_type = serializers.CharField(read_only=True)
    
    QA_ISSUE_STATUSES = ['blurry', 'pixelated', 'small_object']

    def _stats(self, obj):
        """The image counts and QA issue count of a batch.

        Counted for every batch of the list at once, with 2 queries in total.
        One query per batch and number made the batch list slow with many batches.
        """
        from django.db.models import Count, Q

        root = self.root
        cache = getattr(root, '_batch_stats', None)
        if cache is None:
            instance = root.instance
            if isinstance(instance, Batch) or instance is None:
                batch_ids = [obj.id]
            else:
                batch_ids = [b.id for b in instance]
                if obj.id not in batch_ids:
                    batch_ids.append(obj.id)

            images = Image.objects.filter(batch_id__in=batch_ids, is_active=True)
            request = self.context.get('request')
            if request and hasattr(request, 'user') and request.user.is_authenticated:
                if getattr(request.user, 'role', None) == 'data_annotator':
                    images = images.filter(assigned_to=request.user)

            cache = {b: {'total': 0, 'annotated': 0, 'verified': 0, 'qa': 0} for b in batch_ids}
            rows = images.values('batch_id').annotate(
                # Count the batch column, not the id: the index on (batch, is_active, status)
                # then answers the query alone, without reading the table rows.
                total=Count('batch_id'),
                annotated=Count('batch_id', filter=Q(status__in=Image.DONE_STATUSES)),
                verified=Count('batch_id', filter=Q(status='verified')),
            )
            for r in rows:
                cache[r['batch_id']].update(
                    total=r['total'], annotated=r['annotated'], verified=r['verified'])

            issues = Annotation.objects.filter(
                image__batch_id__in=batch_ids, image__is_active=True,
                quality_status__in=self.QA_ISSUE_STATUSES,
            ).values('image__batch_id').annotate(n=Count('id'))
            for r in issues:
                cache[r['image__batch_id']]['qa'] = r['n']
            root._batch_stats = cache
        return cache.get(obj.id) or {'total': 0, 'annotated': 0, 'verified': 0, 'qa': 0}

    def get_total_images(self, obj):
        return self._stats(obj)['total']
    
    def get_annotated_images(self, obj):
        return self._stats(obj)['annotated']
    
    def get_verified_images(self, obj):
        return self._stats(obj)['verified']
    
    def get_progress_percentage(self, obj):
        total = self.get_total_images(obj)
        if total == 0:
            return 0
        annotated = self.get_annotated_images(obj)
        return round((annotated / total) * 100, 1)
    
    def get_qa_issues(self, obj):
        """Return count of annotations with quality issues"""
        
        return self._stats(obj)['qa']


class BatchDetailSerializer(serializers.ModelSerializer):
    """Detailed serializer for single batch"""
    class_labels = ClassLabelSerializer(many=True, read_only=True)
    downloaded_by_name = serializers.CharField(source='downloaded_by.username', read_only=True)
    yolo_model_name = serializers.CharField(source='yolo_model.name', read_only=True)
    # Writable: PATCH {"project": id} moves the batch to another project.
    project = serializers.PrimaryKeyRelatedField(
        queryset=Project.objects.filter(is_deleted=False), required=False
    )
    project_name = serializers.CharField(source='project.name', read_only=True, default=None)
    task_type = serializers.CharField(read_only=True)

    def validate_project(self, value):
        # A batch keeps its task type, so it can only move to a project of the same type.
        if self.instance is not None and value.task_type != self.instance.task_type:
            raise serializers.ValidationError(
                'This project has another task type. A batch can only move between projects of the same type.'
            )
        return value

    class Meta:
        model = Batch
        fields = ['id', 'name', 'task_type', 'project', 'project_name', 'gdrive_link', 'gdrive_id', 'local_path', 'status',
                  'progress_message', 'error_message', 'total_images', 'annotated_images', 
                  'verified_images', 'downloaded_by', 'downloaded_by_name', 
                  'downloaded_at', 'class_labels', 'created_at', 'updated_at', 'batch_type',
                  'extract_every_n_frames', 'yolo_model', 'yolo_model_name', 
                  'total_videos', 'processed_videos', 'processing_progress']


class BatchCreateSerializer(serializers.Serializer):
    """Serializer for creating a new batch from GDrive link"""
    name = serializers.CharField(max_length=255)
    gdrive_link = serializers.URLField()
    class_labels = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {class_id: int, name: str, color: str}"
    )


class ClassLabelUpdateSerializer(serializers.Serializer):
    """Serializer for updating class labels"""
    labels = serializers.ListField(
        child=serializers.DictField(),
        help_text="List of {class_id: int, name: str, color: str}"
    )


class AssignmentSerializer(serializers.ModelSerializer):
    """Serializer for Assignment model"""
    annotator_name = serializers.CharField(source='annotator.username', read_only=True)
    assigned_by_name = serializers.CharField(source='assigned_by.username', read_only=True)
    batch_name = serializers.CharField(source='batch.name', read_only=True)
    
    class Meta:
        model = Assignment
        fields = ['id', 'batch', 'batch_name', 'annotator', 'annotator_name',
                  'assigned_by', 'assigned_by_name', 'total_assigned', 'completed',
                  'assigned_at']


class AssignmentCreateSerializer(serializers.Serializer):
    """Serializer for creating assignments"""
    batch_id = serializers.IntegerField()
    annotator_id = serializers.IntegerField()
    image_ids = serializers.ListField(child=serializers.IntegerField())


class AnnotatorStatsSerializer(serializers.Serializer):
    """Serializer for annotator statistics"""
    user = UserSerializer()
    total_assigned = serializers.IntegerField()
    total_completed = serializers.IntegerField()
    pending = serializers.IntegerField()
    batches = serializers.ListField()


class BulkAnnotationSaveSerializer(serializers.Serializer):
    """Serializer for saving multiple annotations at once"""
    image_id = serializers.IntegerField()
    annotations = serializers.ListField(
        child=serializers.DictField(),
        help_text="List of {class_label_id: int, x_center: float, y_center: float, width: float, height: float}"
    )
    status = serializers.ChoiceField(
        choices=['being_annotated', 'annotated'],
        required=False,
        default='annotated'
    )


# ============== YOLO Model Serializers ==============

class YOLOModelSerializer(serializers.ModelSerializer):
    """Serializer for YOLOModel"""
    uploaded_by_name = serializers.CharField(source='uploaded_by.username', read_only=True)
    file_size_display = serializers.SerializerMethodField()
    
    class Meta:
        model = YOLOModel
        fields = ['id', 'name', 'version', 'description', 'file_path', 'file_name',
                  'file_size', 'file_size_display', 'model_type', 'task', 'uploaded_by',
                  'uploaded_by_name', 'is_active', 'class_names', 'created_at', 'updated_at']
        read_only_fields = ['id', 'file_path', 'file_size', 'task', 'created_at', 'updated_at']
    
    def get_file_size_display(self, obj):
        """Return human-readable file size"""
        size = obj.file_size
        for unit in ['B', 'KB', 'MB', 'GB']:
            if size < 1024:
                return f"{size:.1f} {unit}"
            size /= 1024
        return f"{size:.1f} TB"


class YOLOModelListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for model lists"""
    uploaded_by_name = serializers.CharField(source='uploaded_by.username', read_only=True)
    file_size_display = serializers.SerializerMethodField()
    
    class Meta:
        model = YOLOModel
        fields = ['id', 'name', 'version', 'model_type', 'task', 'file_size', 'file_size_display',
                  'is_active', 'uploaded_by_name', 'class_names', 'created_at', 'description']
    
    def get_file_size_display(self, obj):
        """Return human-readable file size"""
        size = obj.file_size
        if size == 0:
            return "Unknown"
        for unit in ['B', 'KB', 'MB', 'GB']:
            if size < 1024:
                return f"{size:.1f} {unit}"
            size /= 1024
        return f"{size:.1f} TB"


class VideoBatchCreateSerializer(serializers.Serializer):
    """Serializer for creating a batch from raw videos"""
    name = serializers.CharField(max_length=255)
    gdrive_link = serializers.URLField()
    # Empty or missing: inference is switched off, frames come in with no boxes.
    yolo_model_id = serializers.IntegerField(required=False, allow_null=True)
    extract_every_n_frames = serializers.IntegerField(default=20, min_value=1, max_value=1000)
    class_labels = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {class_id: int, name: str, color: str}"
    )


class BatchUploadSerializer(serializers.Serializer):
    """Serializer for creating a batch from uploaded zip file"""
    name = serializers.CharField(max_length=255)
    # Not needed when the file was uploaded in pieces before ("upload_id" in the request).
    file = serializers.FileField(required=False)
    class_labels = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {class_id: int, name: str, color: str}"
    )


class VideoBatchUploadSerializer(serializers.Serializer):
    """Serializer for creating a batch from uploaded video/zip file"""
    name = serializers.CharField(max_length=255)
    # Not needed when the file was uploaded in pieces before ("upload_id" in the request).
    file = serializers.FileField(required=False)
    # Empty or missing: inference is switched off, frames come in with no boxes.
    yolo_model_id = serializers.IntegerField(required=False, allow_null=True)
    extract_every_n_frames = serializers.IntegerField(default=20, min_value=1, max_value=1000)
    class_labels = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {class_id: int, name: str, color: str}"
    )


# ============== Annotator Stats Serializers ==============

class AnnotatorStatsSerializer(serializers.ModelSerializer):
    """Serializer for annotator performance stats"""
    annotator_name = serializers.CharField(source='annotator.username', read_only=True)
    annotator_id = serializers.IntegerField(source='annotator.id', read_only=True)
    batch_name = serializers.CharField(source='batch.name', read_only=True)
    
    # Formatted speed displays
    speed_per_frame = serializers.SerializerMethodField()
    speed_per_box = serializers.SerializerMethodField()
    boxes_per_minute = serializers.SerializerMethodField()
    
    class Meta:
        model = AnnotatorStats
        fields = [
            'id', 'annotator', 'annotator_id', 'annotator_name', 
            'batch', 'batch_name',
            'total_images_annotated', 'total_boxes_created', 'total_time_spent_seconds',
            'avg_seconds_per_frame', 'avg_boxes_per_second', 'avg_seconds_per_box',
            'speed_per_frame', 'speed_per_box', 'boxes_per_minute',
            'last_annotation_at', 'updated_at'
        ]
    
    def get_speed_per_frame(self, obj):
        """Return human-readable speed per frame"""
        secs = obj.avg_seconds_per_frame
        if secs == 0:
            return "N/A"
        if secs < 60:
            return f"{secs:.1f}s"
        mins = secs / 60
        return f"{mins:.1f}m"
    
    def get_speed_per_box(self, obj):
        """Return human-readable speed per box"""
        secs = obj.avg_seconds_per_box
        if secs == 0:
            return "N/A"
        if secs < 60:
            return f"{secs:.1f}s"
        mins = secs / 60
        return f"{mins:.1f}m"
    
    def get_boxes_per_minute(self, obj):
        """Return boxes per minute"""
        if obj.avg_boxes_per_second == 0:
            return "N/A"
        bpm = obj.avg_boxes_per_second * 60
        return f"{bpm:.1f}"


class SmartAssignmentSerializer(serializers.Serializer):
    """Serializer for smart image assignment with distribution algorithms"""
    batch_id = serializers.IntegerField()
    distribution_mode = serializers.ChoiceField(choices=[
        ('equal', 'Divide Equally'),
        ('fixed_count', 'Fixed Count Per Annotator'),
        ('percentage', 'By Percentage'),
        ('speed_based', 'Speed-Based Distribution'),
        ('round_robin', 'Round Robin'),
    ])
    
    # For fixed_count mode
    count_per_annotator = serializers.IntegerField(required=False, min_value=1)

    # Assign only this many of the available images (the first ones, in import order).
    # The distribution mode then splits these. Empty: all of them.
    total_count = serializers.IntegerField(required=False, min_value=1)
    
    # For percentage/fixed_count modes - list of {annotator_id, percentage/count}
    annotator_allocations = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {annotator_id: int, percentage: float (0-100) or count: int}"
    )
    
    # Optional: specific image IDs to assign (if not provided, assigns unassigned images)
    image_ids = serializers.ListField(
        child=serializers.IntegerField(),
        required=False
    )
    
    # For reassignment/load balancing
    source_annotator_id = serializers.IntegerField(required=False)
    target_annotator_id = serializers.IntegerField(required=False)
    reassign_count = serializers.IntegerField(required=False, min_value=1)


class WorkReallocationSerializer(serializers.Serializer):
    """Serializer for reallocating work from one annotator to another"""
    batch_id = serializers.IntegerField()
    from_annotator_id = serializers.IntegerField()
    to_annotator_id = serializers.IntegerField()
    image_count = serializers.IntegerField(min_value=1)
    
    # Only reallocate pending images
    only_pending = serializers.BooleanField(default=True)


class ReassignImagesSerializer(serializers.Serializer):
    """Serializer for flexible image reassignment from one annotator to others"""
    batch_id = serializers.IntegerField()
    from_annotator_id = serializers.IntegerField()
    image_count = serializers.IntegerField(min_value=1)
    
    # Distribution mode: 'single' = all to one annotator, 'distribute' = split among multiple
    mode = serializers.ChoiceField(choices=[
        ('single', 'Reassign to Single Annotator'),
        ('distribute', 'Distribute Among Multiple'),
    ])
    
    # For 'single' mode: single target annotator
    to_annotator_id = serializers.IntegerField(required=False)
    
    # For 'distribute' mode: list of annotators with optional percentages
    target_annotators = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        help_text="List of {annotator_id: int, percentage: float (optional, for percentage distribution)}"
    )
    
    # Distribution method for 'distribute' mode
    distribution_method = serializers.ChoiceField(
        choices=[
            ('equal', 'Divide Equally'),
            ('percentage', 'By Percentage'),
        ],
        required=False,
        default='equal'
    )
    
    # Only reassign pending images (not already annotated)
    only_pending = serializers.BooleanField(default=True)
    
    def validate(self, data):
        mode = data.get('mode')
        if mode == 'single' and not data.get('to_annotator_id'):
            raise serializers.ValidationError("to_annotator_id is required for single mode")
        if mode == 'distribute':
            if not data.get('target_annotators'):
                raise serializers.ValidationError("target_annotators is required for distribute mode")
            if len(data['target_annotators']) < 2:
                raise serializers.ValidationError("Need at least 2 annotators for distribution")
        return data

