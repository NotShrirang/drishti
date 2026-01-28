"""
Celery configuration for Django project.
This module sets up the Celery application and configures it to work with Django.
It includes the broker URL and backend settings, and it automatically discovers tasks defined in the Django app.

Date: 1st June 2025
Author: Shrirang Mahajan
"""

from celery import Celery
from celery import shared_task
from django.conf import settings
import os

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'django_template.settings')

app = Celery('django_template', )
app = Celery('tasks', broker=settings.CELERY_BROKER_URL, backend='rpc://')

app.config_from_object('django.conf:settings', namespace='CELERY')

app.autodiscover_tasks()


@shared_task
def debug_task(self):
    print("done")