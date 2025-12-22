from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User, Batch, ClassLabel, Image, Annotation, Assignment


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    list_display = ['username', 'email', 'role', 'total_annotations', 'is_active']
    list_filter = ['role', 'is_active']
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
