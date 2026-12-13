from django.urls import path, include
from rest_framework.routers import DefaultRouter
from . import views, desktop_views, dashboard_views, downtime_views, project_views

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
    # Auto update for the desktop annotator app. Public, see desktop_views.py.
    path('desktop/latest/', desktop_views.desktop_latest, name='desktop-latest'),
    path('desktop/files/<str:name>', desktop_views.desktop_file, name='desktop-file'),
    # Installer list for the web app's Downloads page. Public, so it works before login.
    path('downloads/', desktop_views.downloads, name='downloads'),
    # Planned server downtime. The desktop and mobile apps poll this. See downtime_views.py.
    path('downtime/', downtime_views.downtime, name='downtime'),
    path('downtime/<int:pk>/', downtime_views.downtime_cancel, name='downtime-cancel'),
]

