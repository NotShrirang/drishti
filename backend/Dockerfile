FROM nvidia/cuda:12.1.0-cudnn8-runtime-ubuntu22.04
ENV ENV=prod

# Install Python 3.11 and system dependencies
RUN apt-get update && apt-get install -y \
    python3.11 \
    python3.11-dev \
    python3-pip \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Set Python 3.11 as default
RUN update-alternatives --install /usr/bin/python python /usr/bin/python3.11 1 && \
    update-alternatives --install /usr/bin/python3 python3 /usr/bin/python3.11 1

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt
WORKDIR /opt
CMD ["gunicorn", "drishti.wsgi:application", "--bind", "0.0.0.0:8000", "--reload", "--workers", "8", "--threads", "8", "--timeout", "120"]