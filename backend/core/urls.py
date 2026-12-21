from django.urls import path, include
from rest_framework.routers import DefaultRouter
from . import (views, desktop_views, dashboard_views, downtime_views, project_views, training_views,
               uploads, ai_admin_views, crop_views, mcp_views)

router = DefaultRouter()
router.register(r'users', views.UserViewSet)
router.register(r'projects', project_views.ProjectViewSet)
router.register(r'batches', views.BatchViewSet)
router.register(r'images', views.ImageViewSet)
router.register(r'assignments', views.AssignmentViewSet)
router.register(r'annotations', views.AnnotationViewSet)
router.register(r'yolo-models', views.YOLOModelViewSet)

urlpatterns = [
    path('', include(router.urls)),
    path('auth/login/', views.LoginView.as_view(), name='login'),
    path('auth/register/', views.RegisterView.as_view(), name='register'),
    path('auth/me/', views.CurrentUserView.as_view(), name='current-user'),
    path('auth/update-password/', views.UpdatePasswordView.as_view(), name='update-password'),
    path('analytics/', views.AnalyticsView.as_view(), name='analytics'),
    path('dashboard/', dashboard_views.dashboard, name='dashboard'),
    # Upload of one big file in pieces (up to 60 GB). See uploads.py.
    path('uploads/', uploads.start, name='upload-start'),
    path('uploads/<str:upload_id>/', uploads.detail, name='upload-detail'),
    # Auto update for the desktop annotator app. Public, see desktop_views.py.
    path('desktop/latest/', desktop_views.desktop_latest, name='desktop-latest'),
    path('desktop/files/<str:name>', desktop_views.desktop_file, name='desktop-file'),
    # Installer list for the web app's Downloads page. Public, so it works before login.
    path('downloads/', desktop_views.downloads, name='downloads'),
    # Planned server downtime. The desktop and mobile apps poll this. See downtime_views.py.
    path('downtime/', downtime_views.downtime, name='downtime'),
    path('downtime/<int:pk>/', downtime_views.downtime_cancel, name='downtime-cancel'),
    # Model training: jobs, runs and GPUs. See training_views.py.
    path('training/options/', training_views.options, name='training-options'),
    path('training/preview/', training_views.preview, name='training-preview'),
    path('training/jobs/', training_views.jobs, name='training-jobs'),
    path('training/jobs/<int:pk>/', training_views.job_detail, name='training-job'),
    path('training/jobs/<int:pk>/run/', training_views.job_run, name='training-job-run'),
    path('training/jobs/<int:pk>/clone/', training_views.job_clone, name='training-job-clone'),
    path('training/runs/', training_views.runs, name='training-runs'),
    path('training/compare/', training_views.compare, name='training-compare'),
    path('training/runs/<int:pk>/', training_views.run_detail, name='training-run'),
    path('training/runs/<int:pk>/stop/', training_views.run_stop, name='training-run-stop'),
    path('training/runs/<int:pk>/retry/', training_views.run_retry, name='training-run-retry'),
    path('training/runs/<int:pk>/register/', training_views.run_register, name='training-run-register'),
    path('training/runs/<int:pk>/validate/', training_views.run_validate, name='training-run-validate'),
    path('training/runs/<int:pk>/logs/', training_views.run_logs, name='training-run-logs'),
    path('training/runs/<int:pk>/files/', training_views.run_files, name='training-run-files'),
    path('training/runs/<int:pk>/files/<path:path>', training_views.run_file, name='training-run-file'),
    path('training/compute/', training_views.compute, name='training-compute'),
    # The AI admin: checks annotated images by itself. See ai_admin_views.py.
    path('ai-admin/status/', ai_admin_views.status, name='ai-admin-status'),
    path('ai-admin/judge/', ai_admin_views.judge, name='ai-admin-judge'),
    path('ai-admin/projects/<int:pk>/', ai_admin_views.project, name='ai-admin-project'),
    path('ai-admin/batches/<int:pk>/', ai_admin_views.batch, name='ai-admin-batch'),
    path('ai-admin/live/', ai_admin_views.live, name='ai-admin-live'),
    path('ai-admin/presence/', ai_admin_views.presence, name='ai-admin-presence'),
    path('ai-admin/frames/', ai_admin_views.frames, name='ai-admin-frames'),
    path('ai-admin/decisions/', ai_admin_views.decisions, name='ai-admin-decisions'),
    path('ai-admin/decisions/<int:pk>/', ai_admin_views.decision_detail, name='ai-admin-decision'),
    path('ai-admin/decisions/<int:pk>/action/', ai_admin_views.decision_action, name='ai-admin-decision-action'),
    path('ai-admin/apply-verified/', ai_admin_views.apply_verified, name='ai-admin-apply-verified'),
    path('ai-admin/tickets/', ai_admin_views.tickets, name='ai-admin-tickets'),
    path('ai-admin/tickets/<int:pk>/resolve/', ai_admin_views.ticket_resolve, name='ai-admin-ticket-resolve'),
    path('ai-admin/overlay/', ai_admin_views.overlay, name='ai-admin-overlay'),
    path('ai-admin/stats/', ai_admin_views.stats, name='ai-admin-stats'),
    path('notifications/', ai_admin_views.notifications, name='notifications'),
    path('ai-admin/undo/', ai_admin_views.undo, name='ai-admin-undo'),
    path('ai-admin/recheck/', ai_admin_views.recheck, name='ai-admin-recheck'),
    path('ai-admin/compare/', ai_admin_views.compare, name='ai-admin-compare'),
    # Make a classification batch from the boxes of detection batches. See crops.py.
    path('crops/options/', crop_views.options, name='crops-options'),
    path('crops/preview/', crop_views.preview, name='crops-preview'),
    path('crops/', crop_views.create, name='crops-create'),
    path('mcp/connections/', mcp_views.connections, name='mcp-connections'),
    path('mcp/connections/<int:pk>/revoke/', mcp_views.revoke, name='mcp-revoke'),
]

