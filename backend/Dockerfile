FROM python:3.11-slim
ENV ENV=prod

# Install system dependencies for OpenCV and other packages
RUN apt-get update && apt-get install -y \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt
WORKDIR /opt
CMD ["gunicorn", "drishti.wsgi:application", "--bind", "0.0.0.0:8000", "--reload", "--workers", "8", "--threads", "8", "--timeout", "120"]