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

# uv installs packages much faster than pip. It downloads many at the same time.
COPY --from=ghcr.io/astral-sh/uv:0.9.13 /uv /usr/local/bin/uv

COPY requirements.txt .
# --system installs into the image's Python, because there is no virtual environment here.
# --no-cache keeps the download cache out of the image, so the image stays smaller.
RUN uv pip install --system --no-cache -r requirements.txt
WORKDIR /opt
CMD ["gunicorn", "drishti.wsgi:application", "--bind", "0.0.0.0:8000", "--reload", "--workers", "8", "--threads", "8", "--timeout", "120"]