from django.db import models
from django.contrib.auth.models import AbstractUser
from django.utils import timezone
import datetime
import os


class User(AbstractUser):
    """Custom User model with roles"""
    ROLE_CHOICES = [
        ('super_admin', 'Super Admin'),
        ('ml_engineer', 'ML Engineer'),
        ('data_admin', 'Data Admin'),
        ('data_annotator', 'Data Annotator'),
    ]
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='data_annotator')
    created_at = models.DateTimeField(auto_now_add=True)
    
    # Stats
    total_annotations = models.IntegerField(default=0)
    
    # QA Stats
    qa_annotations_validated = models.IntegerField(default=0)
    qa_issues_found = models.IntegerField(default=0)
    qa_blurry_count = models.IntegerField(default=0)
    qa_pixelated_count = models.IntegerField(default=0)
    qa_small_object_count = models.IntegerField(default=0)
    
    class Meta:
        db_table = 'users'
    
    def __str__(self):
        return f"{self.username} ({self.get_role_display()})"
    
    @property
    def qa_error_rate(self):
        """Calculate QA error rate as percentage"""
        if self.qa_annotations_validated == 0:
            return 0.0
        return round((self.qa_issues_found / self.qa_annotations_validated) * 100, 2)


class Project(models.Model):
    """A group of batches. Every batch belongs to one project."""
    # What annotators do in the batches of this project.
    # detection: draw boxes. classification: give each image one class, with no boxes.
    TASK_TYPE_CHOICES = [
        ('detection', 'Object detection'),
        ('classification', 'Classification'),
    ]

    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    task_type = models.CharField(max_length=20, choices=TASK_TYPE_CHOICES, default='detection')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='projects')
    # The project that gets every batch created without a project (old apps, scripts).
    # It can be renamed but not deleted.
    is_default = models.BooleanField(default=False)
    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # The AI admin (see core/ai_admin/) is switched on per batch, see Batch.ai_review_mode.
    # The labelling rules for the batches of this project that have no rules of their own.
    ai_review_rules = models.TextField(blank=True, default='')
    # Not empty: the AI admin paused its live work on this project by itself, and this says why.
    ai_review_paused = models.CharField(max_length=255, blank=True, default='')

    DEFAULT_NAME = 'General'

    class Meta:
        db_table = 'projects'
        ordering = ['name']

    def __str__(self):
        return self.name

    @classmethod
    def get_default(cls):
        project = cls.objects.filter(is_default=True, is_deleted=False).order_by('id').first()
        if project is None:
            project = cls.objects.create(name=cls.DEFAULT_NAME, is_default=True)
        return project


class Batch(models.Model):
    """Batch of images downloaded from GDrive"""
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('downloading', 'Downloading'),
        ('extracting', 'Extracting'),
        ('splitting_frames', 'Splitting Frames'),
        ('inferencing', 'Running Inference'),
        ('processing', 'Processing'),
        ('ready', 'Ready'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]
    
    BATCH_TYPE_CHOICES = [
        ('annotated_frames', 'Annotated Frames'),
        ('raw_videos', 'Raw Videos'),
    ]
    
    name = models.CharField(max_length=255)
    # Empty only for a moment: save() puts a batch without a project into the default one.
    project = models.ForeignKey(Project, on_delete=models.PROTECT, null=True, blank=True, related_name='batches')
    gdrive_link = models.URLField(max_length=500)
    gdrive_id = models.CharField(max_length=100)
    local_path = models.CharField(max_length=500)
    
    # Batch type
    batch_type = models.CharField(max_length=20, choices=BATCH_TYPE_CHOICES, default='annotated_frames')
    
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    progress_message = models.CharField(max_length=255, blank=True, default='')
    error_message = models.TextField(blank=True, default='')
    
    # Video processing settings (for raw_videos type)
    extract_every_n_frames = models.IntegerField(default=20)
    yolo_model = models.ForeignKey(
        'YOLOModel', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='batches'
    )
    
    # The AI admin (see core/ai_admin/). It works batch by batch, because the classes and the
    # labelling rules can differ between the batches of a project.
    # off: it does not look at this batch. shadow: it writes its decisions but changes no
    # image (the page calls this "Test run"). live: it verifies and flags.
    AI_REVIEW_MODES = [
        ('off', 'Off'),
        ('shadow', 'Shadow'),
        ('live', 'Live'),
    ]
    ai_review_mode = models.CharField(max_length=10, choices=AI_REVIEW_MODES, default='off')
    # The labelling rules of this batch, in plain text. Empty: the rules of the project are used.
    ai_review_rules = models.TextField(blank=True, default='')

    # Metadata
    downloaded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='batches')
    downloaded_at = models.DateTimeField(default=timezone.now)
    
    # Stats
    total_images = models.IntegerField(default=0)
    annotated_images = models.IntegerField(default=0)
    verified_images = models.IntegerField(default=0)
    
    # Video stats
    total_videos = models.IntegerField(default=0)
    processed_videos = models.IntegerField(default=0)
    
    # Detailed progress tracking (for real-time updates)
    processing_progress = models.JSONField(default=dict, blank=True)
    # Structure: {
    #   'stage': 'downloading|splitting|inferencing|processing',
    #   'current_video': 'video_name.mp4',
    #   'current_video_index': 1,
    #   'total_frames_extracted': 100,
    #   'current_frame': 50,
    #   'total_frames_to_extract': 200,
    #   'inference_done': 75,
    #   'inference_total': 100,
    #   'images_ready': 50,  # Images available for annotation
    #   'started_at': '2024-01-01T00:00:00Z',
    #   'eta_seconds': 120
    # }
    
    # Soft delete flag
    is_deleted = models.BooleanField(default=False)

    # "Add data to a batch": the new data is imported into a hidden batch (is_deleted=True)
    # that points to the real batch here. When the import is ready, its images move into
    # the real batch and append_done becomes True. See core/add_data.py.
    append_to = models.ForeignKey(
        'self', on_delete=models.SET_NULL, null=True, blank=True, related_name='additions'
    )
    append_done = models.BooleanField(default=False)
    # Leave out images whose file name is already in the real batch.
    append_skip_duplicates = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'batches'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.total_images} images)"

    @property
    def task_type(self):
        """The task type of the project: 'detection' or 'classification'."""
        return self.project.task_type if self.project_id else 'detection'

    def save(self, *args, **kwargs):
        if self.project_id is None:
            self.project = Project.get_default()
            fields = kwargs.get('update_fields')
            if fields is not None:
                kwargs['update_fields'] = list(fields) + ['project']
        super().save(*args, **kwargs)


class ClassLabel(models.Model):
    """Class labels for YOLO annotations"""
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='class_labels')
    class_id = models.IntegerField()
    name = models.CharField(max_length=100)
    color = models.CharField(max_length=7, default='#00FF00')  # Hex color
    count = models.IntegerField(default=0)  # Number of annotations with this class
    
    class Meta:
        db_table = 'class_labels'
        unique_together = ['batch', 'class_id']
        ordering = ['class_id']
    
    def __str__(self):
        return f"{self.name} (ID: {self.class_id})"


class Image(models.Model):
    """Individual image in a batch"""
    STATUS_CHOICES = [
        ('inferred', 'Inferred'),
        ('being_annotated', 'Being Annotated'),
        ('annotated', 'Annotated'),
        ('verified', 'Verified'),
        # A reviewer decided there is nothing to annotate in this image. It leaves the
        # annotation and verification work lists, and counts as done in progress numbers.
        ('skipped', 'Skipped'),
    ]

    # Statuses that count as "done" in progress numbers.
    DONE_STATUSES = ['annotated', 'verified', 'skipped']

    VERIFICATION_STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('verified', 'Verified'),
        ('flagged', 'Flagged as Wrong'),
        ('rectified', 'Rectified'),
    ]
    
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='images')
    filename = models.CharField(max_length=255)
    file_path = models.CharField(max_length=500)
    annotation_path = models.CharField(max_length=500, blank=True, null=True)
    
    # S3/R2 storage key (if stored in cloud storage)
    s3_key = models.CharField(max_length=500, blank=True, null=True)
    
    # Image dimensions (populated after processing)
    width = models.IntegerField(default=0)
    height = models.IntegerField(default=0)
    
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='inferred')
    
    # Verification tracking
    verification_status = models.CharField(
        max_length=20, 
        choices=VERIFICATION_STATUS_CHOICES, 
        default='pending'
    )
    flagged_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='flagged_images'
    )
    flagged_at = models.DateTimeField(null=True, blank=True)
    flag_reason = models.TextField(blank=True, default='')
    
    rectified_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='rectified_images'
    )
    rectified_at = models.DateTimeField(null=True, blank=True)
    
    # Assignment
    assigned_to = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='assigned_images'
    )

    # Classification projects only: the one class of this image. Empty means "no class yet".
    # Detection projects leave it empty and use boxes (Annotation rows).
    class_label = models.ForeignKey(
        'ClassLabel', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='classified_images'
    )

    # Annotation tracking
    annotated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='annotated_images'
    )
    verified_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='verified_images'
    )
    
    # What the AI admin did to the boxes of this image. A status next to the review status:
    # 'fixed' = an admin accepted a box fix of the AI admin, 'disputed' = the annotator raised
    # a ticket against the AI admin that is still open.
    AI_STATUS_CHOICES = [('', 'None'), ('fixed', 'Fixed by AI Admin'), ('disputed', 'Disputed')]
    ai_status = models.CharField(max_length=10, choices=AI_STATUS_CHOICES, blank=True, default='')

    # Timestamps
    assigned_at = models.DateTimeField(null=True, blank=True)
    annotated_at = models.DateTimeField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    
    # Track if stats have been recorded for this image (to avoid double-counting)
    stats_recorded = models.BooleanField(default=False)

    # Goes up by one with every change to the status, the review, the class or the boxes
    # (see core/image_events.py). An app sends the version it saw with a change, so the
    # server can tell when someone else changed the image in between.
    version = models.PositiveIntegerField(default=0)

    # Soft delete flag
    is_active = models.BooleanField(default=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'images'
        ordering = ['filename']
        indexes = [
            # Composite index for batch stats queries (status filtering within a batch)
            models.Index(fields=['batch', 'status'], name='images_batch_status_idx'),
            # Composite index for user work queries (assigned images by status)
            models.Index(fields=['assigned_to', 'status'], name='images_assigned_status_idx'),
            # Index for status-only filtering
            models.Index(fields=['status'], name='images_status_idx'),
            # Composite index for active images in batch (used in stats)
            models.Index(fields=['batch', 'is_active', 'status'], name='images_batch_active_status_idx'),
            # The dashboard counts the work of today and of the last days.
            models.Index(fields=['annotated_at'], name='images_annotated_at_idx'),
            models.Index(fields=['verified_at'], name='images_verified_at_idx'),
            # Only the few flagged images, so counting them does not read the whole table.
            models.Index(fields=['assigned_to'], name='images_flagged_idx',
                         condition=models.Q(verification_status='flagged')),
        ]
    
    def __str__(self):
        return f"{self.filename} ({self.get_status_display()})"

    def save(self, *args, **kwargs):
        # "version" only changes through core/image_events.py, with an UPDATE that adds one in
        # the database. A plain save() of an image that was loaded earlier must not write an
        # old number back, so it writes every field except the version.
        if not self._state.adding and not args and kwargs.get('update_fields') is None \
                and not kwargs.get('force_insert'):
            kwargs['update_fields'] = [
                f.name for f in self._meta.concrete_fields if not f.primary_key and f.name != 'version'
            ]
        super().save(*args, **kwargs)


class Annotation(models.Model):
    """Individual bounding box annotation"""
    QUALITY_STATUS_CHOICES = [
        ('unknown', 'Unknown'),
        ('okay', 'Okay'),
        ('blurry', 'Blurry'),
        ('pixelated', 'Pixelated'),
        ('small_object', 'Small Object'),
    ]
    
    image = models.ForeignKey(Image, on_delete=models.CASCADE, related_name='annotations')
    class_label = models.ForeignKey(ClassLabel, on_delete=models.CASCADE, related_name='annotations')
    
    # YOLO format: x_center, y_center, width, height (normalized 0-1)
    x_center = models.FloatField()
    y_center = models.FloatField()
    width = models.FloatField()
    height = models.FloatField()
    
    # Quality validation status
    quality_status = models.CharField(
        max_length=20, 
        choices=QUALITY_STATUS_CHOICES, 
        default='unknown'
    )
    quality_score = models.FloatField(default=0.0)  # Score from validation (e.g., blur score)
    
    # Quality issue suppression
    quality_issue_suppressed = models.BooleanField(default=False)
    quality_suppressed_by = models.ForeignKey(
        User, 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True,
        related_name='suppressed_quality_issues'
    )
    quality_suppressed_at = models.DateTimeField(null=True, blank=True)
    quality_suppression_note = models.TextField(blank=True, default='')
    
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='created_annotations')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'annotations'
        indexes = [
            # Only the boxes with a quality issue. They are few, so counting them per batch
            # reads this small index and not the whole table.
            models.Index(
                fields=['image'], name='annotations_qa_issue_idx',
                condition=models.Q(quality_status__in=['blurry', 'pixelated', 'small_object']),
            ),
        ]
    
    def to_yolo_format(self):
        """Return annotation in YOLO format string"""
        return f"{self.class_label.class_id} {self.x_center} {self.y_center} {self.width} {self.height}"
    
    def get_area_ratio(self):
        """Calculate bbox area as ratio of image area"""
        return self.width * self.height
    
    def __str__(self):
        return f"{self.class_label.name} on {self.image.filename}"


class Assignment(models.Model):
    """Track image assignments to annotators"""
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='assignments')
    annotator = models.ForeignKey(User, on_delete=models.CASCADE, related_name='assignments')
    assigned_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='made_assignments')
    
    # Store image IDs as JSON array for bulk assignment
    image_ids = models.JSONField(default=list)
    
    assigned_at = models.DateTimeField(auto_now_add=True)
    
    # Stats
    total_assigned = models.IntegerField(default=0)
    completed = models.IntegerField(default=0)
    
    class Meta:
        db_table = 'assignments'
        ordering = ['-assigned_at']
    
    def __str__(self):
        return f"{self.annotator.username} - {self.batch.name} ({self.completed}/{self.total_assigned})"


class AnnotatorStats(models.Model):
    """Track annotator performance stats for efficient real-time updates"""
    annotator = models.ForeignKey(User, on_delete=models.CASCADE, related_name='stats')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='annotator_stats', null=True, blank=True)
    
    # Performance metrics (batch-specific if batch is set, else overall)
    total_images_annotated = models.IntegerField(default=0)
    total_boxes_created = models.IntegerField(default=0)
    total_time_spent_seconds = models.FloatField(default=0)  # Total annotation time
    
    # Computed speeds (updated on save for efficiency)
    avg_seconds_per_frame = models.FloatField(default=0)
    avg_boxes_per_second = models.FloatField(default=0)
    avg_seconds_per_box = models.FloatField(default=0)
    
    # Session tracking
    last_annotation_at = models.DateTimeField(null=True, blank=True)
    current_session_start = models.DateTimeField(null=True, blank=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'annotator_stats'
        unique_together = ['annotator', 'batch']
    
    def update_stats(self, time_spent_seconds: float, boxes_count: int):
        """Update stats after an annotation is saved"""
        self.total_images_annotated += 1
        self.total_boxes_created += boxes_count
        self.total_time_spent_seconds += time_spent_seconds
        
        # Recompute averages
        if self.total_images_annotated > 0:
            self.avg_seconds_per_frame = self.total_time_spent_seconds / self.total_images_annotated
        if self.total_time_spent_seconds > 0:
            self.avg_boxes_per_second = self.total_boxes_created / self.total_time_spent_seconds
        if self.total_boxes_created > 0:
            self.avg_seconds_per_box = self.total_time_spent_seconds / self.total_boxes_created
        
        self.last_annotation_at = timezone.now()
        self.save()
    
    def __str__(self):
        batch_str = f" - {self.batch.name}" if self.batch else " (overall)"
        return f"{self.annotator.username}{batch_str}: {self.avg_seconds_per_frame:.1f}s/frame"


class YOLOModel(models.Model):
    """YOLO model files for inference"""
    name = models.CharField(max_length=255)
    version = models.CharField(max_length=50)
    description = models.TextField(blank=True, default='')
    
    # File info
    file_path = models.CharField(max_length=500)
    file_name = models.CharField(max_length=255)
    file_size = models.BigIntegerField(default=0)  # Size in bytes
    
    # Model type
    MODEL_TYPES = [
        ('pt', 'PyTorch (.pt)'),
        ('onnx', 'ONNX (.onnx)'),
    ]
    model_type = models.CharField(max_length=10, choices=MODEL_TYPES, default='pt')

    # What the model does. detect: it finds boxes, and batches can use it for inference.
    # classify: it gives a whole image one class. It is never offered for finding boxes.
    TASKS = [
        ('detect', 'Object detection'),
        ('classify', 'Classification'),
    ]
    task = models.CharField(max_length=10, choices=TASKS, default='detect')

    # Metadata
    uploaded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='uploaded_models')
    is_active = models.BooleanField(default=True)
    
    # Class labels for this model (JSON list of class names)
    class_names = models.JSONField(default=list, blank=True)

    # The training run this model came from ("Add to Models" on the run page). Empty for an upload.
    source_run = models.ForeignKey(
        'TrainingRun', on_delete=models.SET_NULL, null=True, blank=True, related_name='models')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'yolo_models'
        ordering = ['-created_at']
        unique_together = ['name', 'version']
    
    def __str__(self):
        return f"{self.name} v{self.version} ({self.model_type})"
    
    def delete(self, *args, **kwargs):
        # Delete the file when model record is deleted
        if self.file_path and os.path.exists(self.file_path):
            os.remove(self.file_path)
        super().delete(*args, **kwargs)


class ScheduledDowntime(models.Model):
    """A planned stop of the server, for example for a deploy.

    The desktop and mobile apps ask GET /api/downtime/ about once a minute. When a row is
    coming up, they tell the user and save images for offline work before the server stops.

    A row is "active" from the moment it is created until one of these happens:
    it is cancelled, the server is marked as back (ended_at), or the planned end has passed.
    """
    starts_at = models.DateTimeField(db_index=True)
    # How long the stop should take. The apps show it as "about N minutes".
    expected_minutes = models.PositiveIntegerField(default=5)
    # Shown to users. One point per line.
    notes = models.TextField(blank=True, default='')
    cancelled = models.BooleanField(default=False)
    # Set when the server is back, so the apps stop showing the note before the planned end.
    ended_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='scheduled_downtimes')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'scheduled_downtimes'
        ordering = ['starts_at']

    @property
    def ends_at(self):
        return self.starts_at + datetime.timedelta(minutes=self.expected_minutes)

    @classmethod
    def current(cls, now=None):
        """The active downtime that starts first, or None."""
        now = now or timezone.now()
        for row in cls.objects.filter(cancelled=False, ended_at__isnull=True).order_by('starts_at'):
            if row.ends_at > now:
                return row
        return None

    def __str__(self):
        return f"Downtime at {self.starts_at:%Y-%m-%d %H:%M} UTC, about {self.expected_minutes} min"


class TrainingJob(models.Model):
    """A saved training recipe: which data, which model, which parameters, how many GPUs.

    A job does nothing by itself. Each "Run now" makes a TrainingRun with a frozen copy of
    the job's config, so later edits of the job never change an old run.
    See core/training.py for the shape of "config".
    """
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    # The kind of training. Only 'yolo_detect' for now.
    template = models.CharField(max_length=40, default='yolo_detect')
    config = models.JSONField(default=dict, blank=True)
    gpu_count = models.PositiveIntegerField(default=1)
    # Higher runs first in the queue.
    priority = models.IntegerField(default=0)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='training_jobs')
    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'training_jobs'
        ordering = ['name']

    def __str__(self):
        return self.name


class TrainingRun(models.Model):
    """One execution of a TrainingJob.

    The trainer process (manage.py trainer) picks up queued runs, gives them GPUs and
    starts one process per run (manage.py train_run). The web server only reads and
    writes these rows and the files in the run's folder.
    """
    STATUS_CHOICES = [
        ('queued', 'Queued'),
        ('running', 'Running'),
        ('stopping', 'Stopping'),
        ('succeeded', 'Succeeded'),
        ('failed', 'Failed'),
        ('stopped', 'Stopped'),
    ]
    ACTIVE_STATUSES = ['queued', 'running', 'stopping']
    FINISHED_STATUSES = ['succeeded', 'failed', 'stopped']

    job = models.ForeignKey(TrainingJob, on_delete=models.CASCADE, related_name='runs')
    # 1, 2, 3, ... inside one job.
    number = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='queued', db_index=True)
    # Frozen copy of the job's config, with the changes made for this run.
    config = models.JSONField(default=dict, blank=True)
    gpu_count = models.PositiveIntegerField(default=1)
    # The GPU numbers this run got, for example [1, 2]. Empty while it waits, or on a CPU.
    gpu_ids = models.JSONField(default=list, blank=True)
    priority = models.IntegerField(default=0)
    # The steps of the run: [{"key": "snapshot", "status": "succeeded", "started_at": ..., "finished_at": ...}, ...]
    steps = models.JSONField(default=list, blank=True)
    # What the snapshot step found: image counts, classes, skipped files.
    snapshot = models.JSONField(default=dict, blank=True)
    # Epochs done and planned.
    epoch = models.PositiveIntegerField(default=0)
    epochs = models.PositiveIntegerField(default=0)
    # The metrics of the best epoch, for lists and comparing.
    best = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True, default='')
    stop_requested = models.BooleanField(default=False)
    # Continue from the last saved checkpoint of this run instead of starting again.
    resume = models.BooleanField(default=False)
    pid = models.IntegerField(null=True, blank=True)
    # How often the trainer put this run back in the queue after the trainer itself restarted.
    restarts = models.PositiveIntegerField(default=0)
    # The folder of this run, with its data snapshot, log and weights.
    run_dir = models.CharField(max_length=500, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='training_runs')
    queued_at = models.DateTimeField(default=timezone.now)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'training_runs'
        ordering = ['-id']
        unique_together = ['job', 'number']

    def __str__(self):
        return f"{self.job.name} run {self.number} ({self.status})"


class TrainingMetric(models.Model):
    """The numbers of one epoch of a run (losses, mAP, learning rate)."""
    run = models.ForeignKey(TrainingRun, on_delete=models.CASCADE, related_name='metrics')
    epoch = models.PositiveIntegerField()
    values = models.JSONField(default=dict)

    class Meta:
        db_table = 'training_metrics'
        ordering = ['epoch']
        unique_together = ['run', 'epoch']


# ---------------------------------------------------------------- AI admin
# The AI admin checks annotated images by itself. See core/ai_admin/ and docs/ai-admin.md.

class AIAdminState(models.Model):
    """One row (id 1): what the web page asked for, and what the AI admin worker reports.

    The web server only writes "judge_wanted". The worker (manage.py ai_admin) starts and
    stops the judge model to match it, and writes everything else.
    """
    JUDGE_STATUSES = [
        ('off', 'Off'),
        # Switched on, but no GPU has room now. It starts by itself when one has.
        ('waiting', 'Waiting for a GPU'),
        ('starting', 'Loading'),
        ('ready', 'Ready'),
        ('stopping', 'Stopping'),
        ('failed', 'Failed'),
    ]
    # The on/off switch of the page.
    judge_wanted = models.BooleanField(default=False)
    judge_status = models.CharField(max_length=10, choices=JUDGE_STATUSES, default='off')
    # A sentence for the page: why it failed, or why it cannot start.
    judge_message = models.TextField(blank=True, default='')
    # The GPU the judge model runs on. 'full' = the whole card, 'shared' = only a part of it.
    gpu_index = models.IntegerField(null=True, blank=True)
    gpu_mode = models.CharField(max_length=10, blank=True, default='')
    judge_started_at = models.DateTimeField(null=True, blank=True)
    # The worker writes the time every few seconds. Old time = the worker is not running.
    worker_seen_at = models.DateTimeField(null=True, blank=True)
    # What the worker does now: GPUs, queue size, and the image of each slot (for the live view).
    worker_info = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'ai_admin_state'

    @classmethod
    def get(cls):
        state, _ = cls.objects.get_or_create(pk=1)
        return state


class FrameNode(models.Model):
    """The place of one image in the frame graph.

    Images that come from the same video form a sequence. "position" is the order inside
    it, so the frames before and after an image are the rows with position - 1 and + 1.
    """
    image = models.OneToOneField(Image, on_delete=models.CASCADE, related_name='frame_node')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='frame_nodes')
    # The name of the video (the filename without "_frame_000123.jpg").
    sequence = models.CharField(max_length=255)
    position = models.IntegerField()
    # A 64-bit fingerprint of the picture, as 16 hex characters. Two frames that look alike
    # have fingerprints that differ in only a few bits. Empty until the image was read once.
    fingerprint = models.CharField(max_length=16, blank=True, default='')

    class Meta:
        db_table = 'ai_frame_nodes'
        indexes = [
            models.Index(fields=['batch', 'sequence', 'position'], name='ai_frame_seq_idx'),
        ]


class BoxTrack(models.Model):
    """Which track a box belongs to. A track is one object followed over the frames of a sequence."""
    annotation = models.OneToOneField(Annotation, on_delete=models.CASCADE, related_name='track_link')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='box_tracks')
    sequence = models.CharField(max_length=255)
    # A number that is the same for all boxes of one object. Unique inside (batch, sequence).
    track = models.IntegerField()

    class Meta:
        db_table = 'ai_box_tracks'
        indexes = [
            models.Index(fields=['batch', 'sequence', 'track'], name='ai_track_seq_idx'),
        ]


class ReviewDecision(models.Model):
    """One decision of the AI admin about one image.

    In shadow mode the decision is only stored. In live mode it is also applied to the
    image ("applied"), and "previous" keeps what the image looked like before, for undo.
    """
    VERDICTS = [
        ('verified', 'Verified'),
        ('flagged', 'Flagged'),
        # The checks did not agree. In live mode the image is flagged as "please recheck".
        ('unsure', 'Unsure'),
        # Flagged twice already and still not right. Left for a human reviewer.
        ('needs_human', 'Needs a human'),
    ]
    SOURCES = [
        ('rules', 'Rule checks'),
        ('tracks', 'Track checks'),
        ('judge', 'Judge model'),
        # The verdict was copied from a frame that looks the same ("key_frame").
        ('similarity', 'Similar frame'),
    ]
    image = models.ForeignKey(Image, on_delete=models.CASCADE, related_name='ai_reviews')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='ai_reviews')
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='ai_reviews')
    mode = models.CharField(max_length=10)  # 'shadow' or 'live'
    verdict = models.CharField(max_length=12, choices=VERDICTS)
    source = models.CharField(max_length=12, choices=SOURCES)
    # The text the annotator reads when the image is flagged.
    reason = models.TextField(blank=True, default='')
    key_frame = models.ForeignKey(Image, on_delete=models.SET_NULL, null=True, blank=True, related_name='ai_copies')
    # How many times the AI admin flagged this image before this decision.
    round = models.PositiveIntegerField(default=0)
    # What each check found: {"rules": [...], "tracks": [...], "judge": {...}}.
    checks = models.JSONField(default=dict, blank=True)
    # The steps of the judge model: its tool calls and their answers, in order.
    trace = models.JSONField(default=list, blank=True)
    # A hash of the boxes at the time of the decision. A changed hash means the decision is old.
    boxes_hash = models.CharField(max_length=32, blank=True, default='')
    applied = models.BooleanField(default=False)
    # The admin who accepted this result by hand. Empty when the AI admin applied it itself (live).
    applied_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    previous = models.JSONField(default=dict, blank=True)
    reverted_at = models.DateTimeField(null=True, blank=True)
    reverted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # A similar frame that was sent to the judge anyway, to measure how safe copying is.
    audit = models.BooleanField(default=False)
    # For an audit: did the judge give the same verdict as the copy? Empty when not an audit.
    audit_agrees = models.BooleanField(null=True, blank=True)
    model = models.CharField(max_length=100, blank=True, default='')
    seconds = models.FloatField(default=0.0)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'ai_review_decisions'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['image', 'mode', '-id'], name='ai_review_image_idx'),
            models.Index(fields=['project', 'mode', '-id'], name='ai_review_project_idx'),
            models.Index(fields=['batch', '-id'], name='ai_review_batch_idx'),
        ]


class AIAdminEvent(models.Model):
    """A step of the AI admin, for the live view of the page. Old rows are deleted by the worker."""
    # Which of the parallel work places did this. 0 is the fast lane (rules and similar frames).
    slot = models.PositiveSmallIntegerField(default=0)
    # 'open', 'check', 'tool', 'verdict'.
    kind = models.CharField(max_length=12)
    image_id = models.IntegerField(null=True, blank=True)
    batch_id = models.IntegerField(null=True, blank=True)
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'ai_admin_events'
        ordering = ['id']


class BoxFix(models.Model):
    """One box that an admin let the AI admin fix: a changed class or a deleted box.

    Box ids are not stable (every save of an image makes new boxes), so the box is stored by
    its content. "before" is enough to put the box back.
    """
    KINDS = [('class', 'Class changed'), ('delete', 'Box deleted')]
    decision = models.ForeignKey(ReviewDecision, on_delete=models.CASCADE, related_name='fixes')
    image = models.ForeignKey(Image, on_delete=models.CASCADE, related_name='ai_fixes')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='+')
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='+')
    kind = models.CharField(max_length=10, choices=KINDS)
    # {'class_label_id', 'class_name', 'x_center', 'y_center', 'width', 'height', 'created_by_id'}
    before = models.JSONField(default=dict)
    # For a changed class: {'class_label_id', 'class_name'}. Empty for a deleted box.
    after = models.JSONField(default=dict, blank=True)
    # The box as it is now. Empty for a deleted box, and wrong after a person saved the image.
    annotation_id = models.IntegerField(null=True, blank=True)
    # Why the AI admin called the box wrong.
    note = models.TextField(blank=True, default='')
    # Who drew the box, and the admin who accepted the fix.
    annotator = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='ai_fixes')
    applied_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    reverted_at = models.DateTimeField(null=True, blank=True)
    reverted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'ai_box_fixes'
        ordering = ['-id']


class AITicket(models.Model):
    """An annotator says the AI admin was wrong about a box. A data admin decides."""
    STATUSES = [('open', 'Open'), ('annotator_right', 'The annotator was right'), ('ai_right', 'The AI admin was right')]
    image = models.ForeignKey(Image, on_delete=models.CASCADE, related_name='ai_tickets')
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name='+')
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='+')
    decision = models.ForeignKey(ReviewDecision, on_delete=models.SET_NULL, null=True, blank=True, related_name='tickets')
    fix = models.ForeignKey(BoxFix, on_delete=models.SET_NULL, null=True, blank=True, related_name='tickets')
    # The box the ticket is about, as it was when raised: {'class_name', 'corners'}. Can be empty.
    box = models.JSONField(default=dict, blank=True)
    raised_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name='ai_tickets')
    reason = models.TextField()
    status = models.CharField(max_length=16, choices=STATUSES, default='open', db_index=True)
    note = models.TextField(blank=True, default='')
    resolved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'ai_tickets'
        ordering = ['-id']


class Notification(models.Model):
    """A short message for one user, shown under the bell at the top of the app."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notifications')
    # 'ai_fix', 'ticket_raised', 'ticket_resolved', 'training_done', 'training_failed'.
    kind = models.CharField(max_length=20)
    text = models.TextField()
    image = models.ForeignKey(Image, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    batch = models.ForeignKey(Batch, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Set for the training kinds: a click opens the run page.
    training_run = models.ForeignKey('TrainingRun', on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='+')
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'notifications'
        ordering = ['-id']
        indexes = [models.Index(fields=['user', '-id'], name='notifications_user_idx')]


# ============== MCP server (tools for Claude) ==============
# See core/mcp_server/ and docs/mcp.md.

class McpClient(models.Model):
    """An app that registered itself with the MCP server's OAuth (for example Claude)."""
    client_id = models.CharField(max_length=64, primary_key=True)
    # The full registration (OAuthClientInformationFull as JSON).
    info = models.JSONField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'mcp_clients'


class McpGrant(models.Model):
    """One sign-in of one user in one MCP client. Revoking it ends all its tokens."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='mcp_grants')
    client_id = models.CharField(max_length=64)
    client_name = models.CharField(max_length=200, blank=True, default='')
    scopes = models.JSONField(default=list)
    created_at = models.DateTimeField(default=timezone.now)
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'mcp_grants'
        ordering = ['-id']


class McpToken(models.Model):
    """A secret of the OAuth flow. Only its SHA-256 is stored.

    'request' is a sign-in in progress (the login page), 'code' an authorization code,
    'access' and 'refresh' the tokens. A request and a code are used once.
    """
    KINDS = [('request', 'Request'), ('code', 'Code'), ('access', 'Access'), ('refresh', 'Refresh')]
    kind = models.CharField(max_length=10, choices=KINDS)
    token_hash = models.CharField(max_length=64, unique=True)
    client_id = models.CharField(max_length=64)
    grant = models.ForeignKey(McpGrant, on_delete=models.CASCADE, null=True, blank=True, related_name='tokens')
    # What the step needs later: the PKCE challenge, the redirect address, the scopes.
    data = models.JSONField(default=dict)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'mcp_tokens'
        indexes = [models.Index(fields=['expires_at'], name='mcp_tokens_expires_idx')]


class McpCallLog(models.Model):
    """One tool call through the MCP server: who, which tool, with what, and the result."""
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='+')
    grant = models.ForeignKey(McpGrant, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    tool = models.CharField(max_length=80)
    arguments = models.JSONField(default=dict)
    ok = models.BooleanField(default=True)
    error = models.TextField(blank=True, default='')
    duration_ms = models.IntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'mcp_call_logs'
        ordering = ['-id']


class ImageEvent(models.Model):
    """One change to an image, or one change the server refused. Written by core/image_events.py.

    "before" and "after" hold the status, the review state, the class and (for saves) the
    boxes. A change from an app that sends a device id and a sequence number is applied only
    once, and never after a newer change from the same device.
    """

    OUTCOMES = [
        ('applied', 'Applied'),
        ('duplicate', 'Sent again, already applied'),
        ('stale', 'Older than a change already applied'),
        ('overtaken', 'Someone else changed the image first'),
        ('ignored', 'Not allowed in this state'),
    ]

    image = models.ForeignKey(Image, on_delete=models.CASCADE, related_name='events')
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    action = models.CharField(max_length=32)
    outcome = models.CharField(max_length=16, choices=OUTCOMES, default='applied')
    # desktop, web, mobile, ai_admin or other.
    source = models.CharField(max_length=16, blank=True, default='')
    # Set by apps that send X-Drishti-Device and X-Drishti-Seq.
    device = models.CharField(max_length=64, blank=True, default='')
    seq = models.BigIntegerField(null=True, blank=True)
    base_version = models.IntegerField(null=True, blank=True)
    version_after = models.IntegerField(default=0)
    before = models.JSONField(default=dict, blank=True)
    after = models.JSONField(default=dict, blank=True)
    note = models.CharField(max_length=300, blank=True, default='')
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'image_events'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['image', '-id'], name='image_events_image_idx'),
            models.Index(fields=['image', 'device', 'seq'], name='image_events_device_seq_idx'),
            models.Index(fields=['user', '-id'], name='image_events_user_idx'),
        ]
