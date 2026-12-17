from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User, Batch, ClassLabel, Image, Annotation, Assignment, YOLOModel, AnnotatorStats, ScheduledDowntime


@admin.register(ScheduledDowntime)
class ScheduledDowntimeAdmin(admin.ModelAdmin):
    list_display = ['id', 'starts_at', 'expected_minutes', 'cancelled', 'ended_at', 'created_by', 'created_at']
    list_filter = ['cancelled']


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    list_display = ['username', 'email', 'role', 'total_annotations', 'is_active']
    list_filter = ['role', 'is_active']
    # The web app can deactivate a user but not bring one back. This panel is the only
    # place for that: tick the users and choose the action, or tick "Active" on the user.
    actions = ['reactivate_users']

    @admin.action(description='Reactivate selected users')
    def reactivate_users(self, request, queryset):
        count = queryset.filter(is_active=False).update(is_active=True)
        self.message_user(request, f'{count} user(s) reactivated.')

    fieldsets = UserAdmin.fieldsets + (
        ('Drishti', {'fields': ('role', 'total_annotations')}),
    )
    add_fieldsets = UserAdmin.add_fieldsets + (
        ('Drishti', {'fields': ('role',)}),
    )


@admin.register(Batch)
class BatchAdmin(admin.ModelAdmin):
    list_display = ['name', 'status', 'total_images', 'annotated_images', 'downloaded_by', 'downloaded_at']
    list_filter = ['status']
    search_fields = ['name', 'gdrive_id']


@admin.register(ClassLabel)
class ClassLabelAdmin(admin.ModelAdmin):
    list_display = ['name', 'class_id', 'batch', 'color', 'count']
    list_filter = ['batch']


@admin.register(Image)
class ImageAdmin(admin.ModelAdmin):
    list_display = ['filename', 'batch', 'status', 'assigned_to', 'annotated_by']
    list_filter = ['status', 'batch']
    search_fields = ['filename']


@admin.register(Annotation)
class AnnotationAdmin(admin.ModelAdmin):
    list_display = ['image', 'class_label', 'x_center', 'y_center', 'width', 'height']
    list_filter = ['class_label']


@admin.register(Assignment)
class AssignmentAdmin(admin.ModelAdmin):
    list_display = ['batch', 'annotator', 'assigned_by', 'total_assigned', 'completed', 'assigned_at']
    list_filter = ['batch', 'annotator']


@admin.register(YOLOModel)
class YOLOModelAdmin(admin.ModelAdmin):
    list_display = ['name', 'version', 'model_type', 'is_active', 'uploaded_by', 'created_at']
    list_filter = ['is_active']
    search_fields = ['name', 'version']


@admin.register(AnnotatorStats)
class AnnotatorStatsAdmin(admin.ModelAdmin):
    list_display = ["annotator", "batch", "total_images_annotated", "total_boxes_created", "total_time_spent_seconds", "avg_seconds_per_frame", "avg_boxes_per_second", "avg_seconds_per_box", "last_annotation_at", "current_session_start", "created_at", "updated_at"]
    list_filter = ["annotator", "batch"]
    search_fields = ["annotator", "batch"]