"""
Django settings for Drishti YOLO Annotation Tool
"""

from pathlib import Path
import os

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# The secret key signs login tokens and sessions. A real server must set its own SECRET_KEY
# in backend/.env. The default below is public, so it is only good for dev and load tests.
SECRET_KEY = os.getenv('SECRET_KEY') or 'django-insecure-drishti-yolo-annotation-tool-change-in-production'

# SECURITY WARNING: don't run with debug turned on in production!
# Off when ENV=prod (docker-compose.prod.yml and backend/Dockerfile set it), on otherwise.
# DEBUG also turns on the debug toolbar, which records every SQL query of every request.
# DJANGO_DEBUG=1 or 0 overrides it.
ENV = os.getenv('ENV', 'dev')
DEBUG = os.getenv('DJANGO_DEBUG', '0' if ENV == 'prod' else '1') == '1'

# Host names and IPs that users type to reach this server, comma separated.
# Example: ALLOWED_HOSTS=192.168.1.60,drishti.local. Not set means any host is accepted.
ALLOWED_HOSTS = [h.strip() for h in os.getenv('ALLOWED_HOSTS', '').split(',') if h.strip()] or ['*']

# Full addresses (with https://) that may submit forms to /admin, comma separated. Needed
# when the server sits behind an HTTPS proxy, or the admin login fails with a CSRF error.
# Example: CSRF_TRUSTED_ORIGINS=https://drishti.example.com
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.getenv('CSRF_TRUSTED_ORIGINS', '').split(',') if o.strip()]

# Application definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third party
    'rest_framework',
    'corsheaders',
    # Local
    'core',
]

# Dev only: debug toolbar and the Silk profiler. Silk writes every request into the main
# database, which deadlocks under load (loadtest/BUGS.md #3), so it is never on in prod.
if DEBUG:
    INSTALLED_APPS += ['debug_toolbar', 'silk']

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'core.middleware.RequestTimingMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'core.middleware.JWTAuthenticationMiddleware',  # JWT auth before Django's auth
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

# Add debug toolbar middleware in development
if DEBUG:
    # Silk goes right after CORS, early, so it wraps the full request.
    MIDDLEWARE.insert(MIDDLEWARE.index('corsheaders.middleware.CorsMiddleware') + 1, 'silk.middleware.SilkyMiddleware')
    MIDDLEWARE.insert(0, 'debug_toolbar.middleware.DebugToolbarMiddleware')

# Fault injection for the load test stack only (loadtest/). Never set this on a real server.
if os.getenv('DRISHTI_CHAOS_FILE'):
    MIDDLEWARE.insert(MIDDLEWARE.index('core.middleware.RequestTimingMiddleware') + 1, 'core.chaos.ChaosMiddleware')

ROOT_URLCONF = 'drishti.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'drishti.wsgi.application'

# Database
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("DB_NAME"),
        "USER": os.getenv("DB_USER"),
        "PASSWORD": os.getenv("DB_PASS"),
        "HOST": os.getenv("DB_HOST"),
        "PORT": os.getenv("DB_PORT"),
        # Keep each DB connection open for reuse instead of opening a new one for every
        # request (loadtest/BUGS.md #10). Off in dev, because runserver starts a new thread
        # per request and would leave connections open. DB_CONN_MAX_AGE (seconds) overrides it.
        "CONN_MAX_AGE": int(os.getenv("DB_CONN_MAX_AGE", "0" if DEBUG else "60")),
        # Test a reused connection first, so a DB restart does not cause failed requests.
        "CONN_HEALTH_CHECKS": True,
    }
}

# Custom User Model
AUTH_USER_MODEL = 'core.User'

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
]

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

CELERY_BROKER_URL = 'amqp://admin:admin@drishti-rabbitmq'

# Static files (CSS, JavaScript, Images)
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Media files (uploaded content)
MEDIA_URL = 'media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Create media directory if it doesn't exist
os.makedirs(MEDIA_ROOT / 'batches', exist_ok=True)

# Auto update files for the desktop annotator app (see core/desktop_views.py)
DESKTOP_RELEASES_DIR = Path(os.environ.get('DESKTOP_RELEASES_DIR', BASE_DIR / 'desktop_releases'))

# Model training (see core/training.py): data snapshots, logs and weights of every run.
# The web server and the trainer container must both see this folder at the same path.
TRAINING_DIR = Path(os.environ.get('TRAINING_DIR', BASE_DIR / 'training'))

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS settings
CORS_ALLOW_ALL_ORIGINS = True  # For development
CORS_ALLOW_CREDENTIALS = True
CORS_EXPOSE_HEADERS = ['X-Request-Duration-Ms', 'X-Query-Count']

# REST Framework settings
REST_FRAMEWORK = {
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.AllowAny',  # Auth handled by our JWT middleware
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': [],  # We use custom JWT middleware
}

# File upload settings
DATA_UPLOAD_MAX_MEMORY_SIZE = 1073741824  # 1 GB
FILE_UPLOAD_MAX_MEMORY_SIZE = 1073741824  # 1 GB

# Cloudflare R2 Storage Settings
R2_ACCESS_KEY_ID = os.getenv('R2_ACCESS_KEY_ID', '')
R2_SECRET_ACCESS_KEY = os.getenv('R2_SECRET_ACCESS_KEY', '')
R2_BUCKET_NAME = os.getenv('R2_BUCKET_NAME', 'drishti-bucket')
R2_ENDPOINT = os.getenv('R2_ENDPOINT', '')
R2_PRESIGNED_URL_EXPIRY = int(os.getenv('R2_PRESIGNED_URL_EXPIRY', '14400'))  # 4 hours default

# ─── Django Silk — API Profiling ────────────────────────────────────────────
# Silk saves every SQL query of a recorded request, and its cleanup deletes old requests
# (with all their queries) inside a normal request. With 10K requests kept, that cleanup was
# a huge DELETE that deadlocked with other requests and froze the API. Keep it small.
SILKY_PYTHON_PROFILER = False              # cProfile on every request is too slow for big requests
SILKY_PYTHON_PROFILER_BINARY = False
SILKY_MAX_RECORDED_REQUESTS = 1_000        # Keep the last 1K requests in DB
SILKY_MAX_RECORDED_REQUESTS_CHECK_PERCENT = 10  # Check cleanup on 10% of requests
SILKY_META = False                         # Don't record Silk's own overhead

if DEBUG:
    SILKY_INTERCEPT_PERCENT = 100              # Record 100% of requests (reduce in prod)
else:
    SILKY_INTERCEPT_PERCENT = 0

SILKY_MAX_REQUEST_BODY_SIZE = 1024         # Cap stored request body at 1KB
SILKY_MAX_RESPONSE_BODY_SIZE = 1024        # Cap stored response body at 1KB
SILKY_AUTHENTICATION = False               # No Django session auth required (app uses JWT)
SILKY_AUTHORISATION = False                # Access controlled by nginx/network instead
# Requests Silk never records:
# - "Import from Cloudflare R2": their bodies carry the user's bucket keys, and Silk stores
#   request bodies in the database.
# - Django admin: one page can run tens of thousands of queries (the delete confirmation
#   lists every image of a batch). Silk then saves each query in one long transaction that
#   holds locks every other request needs, and the whole API hangs until it ends.
# - Assignments: one assign can carry 17K+ image ids in one SQL statement. Silk stores that
#   text in the database, which is slow and blocks the rest of the API.
SILKY_INTERCEPT_FUNC = lambda request: (  # noqa: E731
    not request.path.startswith('/admin/')
    and '/import-r2/' not in request.path
    and not request.path.startswith('/api/assignments/')
)

# ─── Django Debug Toolbar ───────────────────────────────────────────────────
INTERNAL_IPS = ['127.0.0.1', '172.0.0.0/8']
DEBUG_TOOLBAR_CONFIG = {
    'SHOW_TOOLBAR_CALLBACK': lambda request: DEBUG,
    'RESULTS_CACHE_SIZE': 100,
}

# ─── Structured Logging ────────────────────────────────────────────────────
LOG_DIR = BASE_DIR / 'logs'
os.makedirs(LOG_DIR, exist_ok=True)

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '[{asctime}] {levelname} {name} {message}',
            'style': '{',
            'datefmt': '%Y-%m-%d %H:%M:%S',
        },
        'api_timing': {
            'format': '[{asctime}] [API] {message}',
            'style': '{',
            'datefmt': '%Y-%m-%d %H:%M:%S',
        },
        'raw': {
            'format': '{message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
        # Prints the message as it is, with nothing added, so each line is valid JSON.
        'request_json': {
            'class': 'logging.StreamHandler',
            'stream': 'ext://sys.stdout',
            'formatter': 'raw',
        },
        'app_file': {
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': str(LOG_DIR / 'app.log'),
            'maxBytes': 10 * 1024 * 1024,  # 10 MB
            'backupCount': 5,
            'formatter': 'verbose',
        },
        'api_timing_file': {
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': str(LOG_DIR / 'api_timing.log'),
            'maxBytes': 10 * 1024 * 1024,  # 10 MB
            'backupCount': 5,
            'formatter': 'api_timing',
        },
        'error_file': {
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': str(LOG_DIR / 'error.log'),
            'maxBytes': 10 * 1024 * 1024,  # 10 MB
            'backupCount': 5,
            'formatter': 'verbose',
            'level': 'ERROR',
        },
    },
    'loggers': {
        'django': {
            'handlers': ['console', 'app_file', 'error_file'],
            'level': 'WARNING',
        },
        'django.request': {
            'handlers': ['console', 'app_file', 'error_file'],
            'level': 'WARNING',
            'propagate': False,
        },
        'core': {
            'handlers': ['console', 'app_file', 'error_file'],
            'level': 'INFO',
            'propagate': False,
        },
        # Text line per request, in logs/api_timing.log.
        'core.middleware.timing': {
            'handlers': ['api_timing_file'],
            'level': 'INFO',
            'propagate': False,
        },
        # JSON line per request on stdout. The monitoring stack (monitoring/) reads it
        # from the container log and Grafana builds the dashboards from it.
        'drishti.request': {
            'handlers': ['request_json'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}

# Enable SQL query logging in DEBUG mode (shows every query in console)
if DEBUG:
    LOGGING['loggers']['django.db.backends'] = {
        'handlers': ['console'],
        'level': 'WARNING',  # Set to DEBUG to see all SQL queries
    }
