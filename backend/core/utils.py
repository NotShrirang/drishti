"""
Utility functions for video processing and frame extraction.
"""
import cv2
import os
import time
import shutil
from pathlib import Path
from typing import List, Optional, Callable, Dict, Any

# Supported video formats
VIDEO_EXTENSIONS = ['.mp4', '.avi', '.mov', '.mkv', '.flv', '.wmv', '.webm', 
                   '.MP4', '.AVI', '.MOV', '.MKV', '.FLV', '.WMV', '.WEBM']


def get_video_info(video_path: str) -> dict:
    """Get video metadata like total frames, fps, duration."""
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return {'total_frames': 0, 'fps': 0, 'duration': 0}
    
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps = cap.get(cv2.CAP_PROP_FPS)
    duration = total_frames / fps if fps > 0 else 0
    
    cap.release()
    return {
        'total_frames': total_frames,
        'fps': fps,
        'duration': duration
    }


def extract_frames_from_video(
    video_path: str,
    output_dir: str,
    video_name: str,
    extract_every_n_frames: int = 20,
    progress_callback: Optional[Callable[[int, int, int], None]] = None
) -> List[str]:
    """
    Extract frames from a video file and save them to the output directory.
    
    Args:
        video_path: Path to the video file
        output_dir: Directory to save extracted frames
        video_name: Name of the video (without extension) for frame naming
        extract_every_n_frames: Extract every N-th frame (default 20)
        progress_callback: Optional callback(current_frame, total_frames, saved_count)
    
    Returns:
        List of saved frame file paths
    """
    os.makedirs(output_dir, exist_ok=True)
    
    # Open the video
    cap = cv2.VideoCapture(video_path)
    
    if not cap.isOpened():
        raise Exception(f"Could not open video: {video_path}")
    
    # Get video properties
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    
    frame_count = 0
    saved_count = 0
    saved_paths = []
    last_callback_time = time.time()
    
    while True:
        ret, frame = cap.read()
        
        if not ret:
            break
        
        # Extract every N-th frame
        if frame_count % extract_every_n_frames == 0:
            # Create frame filename with zero-padding
            frame_filename = f"{video_name}_frame_{saved_count:06d}.jpg"
            frame_path = os.path.join(output_dir, frame_filename)
            
            # Save the frame with explicit high JPEG quality (100 = highest quality, no compression)
            cv2.imwrite(frame_path, frame, [cv2.IMWRITE_JPEG_QUALITY, 100])
            saved_paths.append(frame_path)
            saved_count += 1
        
        frame_count += 1
        
        # Call progress callback frequently (every 0.5 seconds or every 50 frames)
        current_time = time.time()
        if progress_callback and (current_time - last_callback_time > 0.5 or frame_count % 50 == 0):
            progress_callback(frame_count, total_frames, saved_count)
            last_callback_time = current_time
    
    # Final callback
    if progress_callback:
        progress_callback(total_frames, total_frames, saved_count)
    
    cap.release()
    return saved_paths


def get_video_files(directory: str) -> List[str]:
    """
    Get list of video files in a directory (recursive).
    
    Args:
        directory: Path to directory to scan
        
    Returns:
        List of video file paths
    """
    video_files = []
    
    if not os.path.exists(directory):
        return video_files
    
    # Walk through directory recursively
    for root, dirs, files in os.walk(directory):
        for file in files:
            file_ext = os.path.splitext(file)[1]
            if file_ext.lower() in [ext.lower() for ext in VIDEO_EXTENSIONS]:
                video_files.append(os.path.join(root, file))
    
    return video_files


def count_frames_to_extract(video_files: List[str], extract_every_n: int) -> int:
    """Count total frames that will be extracted from all videos."""
    total = 0
    for video_path in video_files:
        info = get_video_info(video_path)
        frames_from_video = info['total_frames'] // extract_every_n
        total += max(1, frames_from_video)
    return total


def load_yolo(model_path: str):
    """
    Load a YOLO detection model from a .pt or .onnx file.

    Returns (model, device, max_batch):
      - device: 'cuda' or 'cpu', to pass to model(..., device=device).
      - max_batch: how many images one call may take. None means any number.
        ONNX files exported with a fixed batch size (Ultralytics exports batch 1 by default)
        only take that many, so callers must not send more.

    .pt models are moved to the GPU when there is one. ONNX models run through onnxruntime:
    on the GPU when onnxruntime-gpu can use CUDA, else on the CPU.
    """
    from ultralytics import YOLO
    import torch

    cuda = torch.cuda.is_available()

    if not model_path.lower().endswith('.onnx'):
        model = YOLO(model_path)
        if cuda:
            model.to('cuda')
        return model, ('cuda' if cuda else 'cpu'), None

    try:
        import onnxruntime as ort
    except ImportError:
        raise RuntimeError(
            'This is an ONNX model, but the server does not have onnxruntime installed. '
            'Rebuild the backend image so it installs requirements.txt.'
        )
    # onnxruntime-gpu can use the CUDA and cuDNN libraries that come with torch.
    if hasattr(ort, 'preload_dlls'):
        try:
            ort.preload_dlls()
        except Exception:
            pass
    device = 'cuda' if cuda and 'CUDAExecutionProvider' in ort.get_available_providers() else 'cpu'

    # Read the input shape once to see if the batch size is fixed.
    max_batch = None
    try:
        session = ort.InferenceSession(model_path, providers=['CPUExecutionProvider'])
        first_dim = session.get_inputs()[0].shape[0]
        if isinstance(first_dim, int) and first_dim > 0:
            max_batch = first_dim
        del session
    except Exception as e:
        raise RuntimeError(f'Could not read the ONNX model: {e}')

    model = YOLO(model_path, task='detect')
    return model, device, max_batch


def run_yolo_inference_incremental(
    model_path: str,
    image_path: str,
    output_dir: str,
    conf_threshold: float = 0.25
) -> Dict[str, Any]:
    """
    Run YOLO inference on a single image and save annotation.
    
    Args:
        model_path: Path to YOLO model file (.pt or .onnx)
        image_path: Path to single image to process
        output_dir: Directory to save images and annotation files
        conf_threshold: Confidence threshold for detections
        
    Returns:
        Dictionary with image info and detections
    """
    os.makedirs(output_dir, exist_ok=True)

    # Load the model (.pt or .onnx) on the GPU when there is one
    model, device, _ = load_yolo(model_path)

    # Get class names from model
    class_names = model.names if hasattr(model, 'names') else {}
    
    # Run inference with explicit device
    results = model(image_path, conf=conf_threshold, verbose=False, device=device)
    
    # Get filename
    filename = os.path.basename(image_path)
    name_without_ext = os.path.splitext(filename)[0]
    
    # Copy image to output directory
    output_image_path = os.path.join(output_dir, filename)
    if image_path != output_image_path:
        shutil.copy2(image_path, output_image_path)
    
    # Create annotation file in YOLO format
    annotation_path = os.path.join(output_dir, f"{name_without_ext}.txt")
    
    detections = []
    with open(annotation_path, 'w') as f:
        for result in results:
            if result.boxes is not None:
                for box in result.boxes:
                    cls_id = int(box.cls[0])
                    x_center, y_center, width, height = box.xywhn[0].tolist()
                    f.write(f"{cls_id} {x_center:.6f} {y_center:.6f} {width:.6f} {height:.6f}\n")
                    detections.append({
                        'class_id': cls_id,
                        'x_center': x_center,
                        'y_center': y_center,
                        'width': width,
                        'height': height
                    })
    
    # Get image dimensions
    img = cv2.imread(output_image_path)
    img_height, img_width = img.shape[:2] if img is not None else (0, 0)
    
    return {
        'image_path': output_image_path,
        'annotation_path': annotation_path,
        'filename': filename,
        'width': img_width,
        'height': img_height,
        'detections': detections,
        'class_names': class_names
    }


def run_yolo_inference_batch(
    model_path: str,
    images_dir: str,
    output_dir: str,
    conf_threshold: float = 0.25,
    progress_callback: Optional[Callable[[int, int, str], None]] = None,
    image_callback: Optional[Callable[[Dict[str, Any]], None]] = None
) -> dict:
    """
    Run YOLO inference on images with real-time progress and incremental callbacks.
    
    Args:
        model_path: Path to YOLO model file (.pt or .onnx)
        images_dir: Directory containing images to process
        output_dir: Directory to save images and annotation files
        conf_threshold: Confidence threshold for detections
        progress_callback: Optional callback(current_image, total_images, current_filename)
        image_callback: Optional callback called for each processed image with result dict
        
    Returns:
        Dictionary with stats: {total_images, total_detections, class_counts}
    """
    os.makedirs(output_dir, exist_ok=True)

    if model_path:
        # Load the model once (.pt or .onnx) on the GPU when there is one
        model, device, _ = load_yolo(model_path)
        print(f"Using device for YOLO inference: {device}")
        # Get class names from model
        class_names = model.names if hasattr(model, 'names') else {}
    else:
        # No model: inference is switched off. Every image is saved with no boxes.
        model, device, class_names = None, None, {}

    # Get all image files
    image_extensions = {'.jpg', '.jpeg', '.png', '.bmp', '.webp'}
    image_files = []
    
    for file in sorted(os.listdir(images_dir)):
        if os.path.splitext(file)[1].lower() in image_extensions:
            image_files.append(os.path.join(images_dir, file))
    
    total_detections = 0
    class_counts = {}
    
    for idx, image_path in enumerate(image_files):
        filename = os.path.basename(image_path)
        
        # Progress callback
        if progress_callback:
            progress_callback(idx + 1, len(image_files), filename)
        
        # Run inference with explicit device
        results = model(image_path, conf=conf_threshold, verbose=False, device=device) if model else []

        name_without_ext = os.path.splitext(filename)[0]

        # Copy image to output directory
        output_image_path = os.path.join(output_dir, filename)
        if image_path != output_image_path:
            shutil.copy2(image_path, output_image_path)
        
        # Create annotation file in YOLO format
        annotation_path = os.path.join(output_dir, f"{name_without_ext}.txt")
        
        detections = []
        with open(annotation_path, 'w') as f:
            for result in results:
                if result.boxes is not None:
                    for box in result.boxes:
                        cls_id = int(box.cls[0])
                        x_center, y_center, width, height = box.xywhn[0].tolist()
                        f.write(f"{cls_id} {x_center:.6f} {y_center:.6f} {width:.6f} {height:.6f}\n")
                        detections.append({
                            'class_id': cls_id,
                            'x_center': x_center,
                            'y_center': y_center,
                            'width': width,
                            'height': height
                        })
                        total_detections += 1
                        class_counts[cls_id] = class_counts.get(cls_id, 0) + 1
        
        # Get image dimensions
        img = cv2.imread(output_image_path)
        img_height, img_width = img.shape[:2] if img is not None else (0, 0)
        
        # Image callback for incremental database updates
        if image_callback:
            image_callback({
                'image_path': output_image_path,
                'annotation_path': annotation_path,
                'filename': filename,
                'width': img_width,
                'height': img_height,
                'detections': detections,
                'class_names': class_names
            })
    
    return {
        'total_images': len(image_files),
        'total_detections': total_detections,
        'class_counts': class_counts,
        'class_names': class_names
    }


def run_yolo_inference(
    model_path: str,
    images_dir: str,
    output_dir: str,
    conf_threshold: float = 0.25,
    progress_callback: Optional[Callable[[int, int], None]] = None
) -> dict:
    """
    Run YOLO inference on images and save annotations (legacy interface).
    
    Args:
        model_path: Path to YOLO model file (.pt or .onnx)
        images_dir: Directory containing images to process
        output_dir: Directory to save images and annotation files
        conf_threshold: Confidence threshold for detections
        progress_callback: Optional callback(current_image, total_images)
        
    Returns:
        Dictionary with stats: {total_images, total_detections, class_counts}
    """
    # Wrap old callback to new format
    def wrapped_callback(current, total, filename):
        if progress_callback:
            progress_callback(current, total)
    
    return run_yolo_inference_batch(
        model_path=model_path,
        images_dir=images_dir,
        output_dir=output_dir,
        conf_threshold=conf_threshold,
        progress_callback=wrapped_callback
    )


def get_image_dimensions(image_path: str) -> tuple:
    """
    Get dimensions of an image.
    
    Args:
        image_path: Path to image file
        
    Returns:
        Tuple of (width, height)
    """
    try:
        img = cv2.imread(image_path)
        if img is not None:
            height, width = img.shape[:2]
            return width, height
    except Exception:
        pass
    return 0, 0


# ============== Annotation Quality Validation Functions ==============

import numpy as np


def calculate_blur_score(image_crop: np.ndarray) -> float:
    """
    Calculate blur score using Laplacian variance.
    Higher score = sharper image, lower score = blurrier image.
    
    Args:
        image_crop: BGR image crop (numpy array)
        
    Returns:
        Blur score (Laplacian variance)
    """
    if image_crop is None or image_crop.size == 0:
        return 0.0
    
    # Convert to grayscale if needed
    if len(image_crop.shape) == 3:
        gray = cv2.cvtColor(image_crop, cv2.COLOR_BGR2GRAY)
    else:
        gray = image_crop
    
    # Calculate Laplacian variance
    laplacian = cv2.Laplacian(gray, cv2.CV_64F)
    variance = laplacian.var()
    
    return float(variance)


def calculate_pixelation_score(image_crop: np.ndarray) -> float:
    """
    Calculate pixelation score using edge density and gradient analysis.
    Lower score = more pixelated (fewer/blockier edges), higher = more detailed.
    
    Args:
        image_crop: BGR image crop (numpy array)
        
    Returns:
        Pixelation score (edge density ratio)
    """
    if image_crop is None or image_crop.size == 0:
        return 0.0
    
    # Convert to grayscale
    if len(image_crop.shape) == 3:
        gray = cv2.cvtColor(image_crop, cv2.COLOR_BGR2GRAY)
    else:
        gray = image_crop
    
    # Apply Sobel edge detection
    sobelx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
    sobely = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)
    
    # Calculate gradient magnitude
    gradient_magnitude = np.sqrt(sobelx**2 + sobely**2)
    
    # Normalize by image area
    edge_density = gradient_magnitude.mean()
    
    # Also check for blocky patterns using DCT-like analysis
    # High frequency content ratio
    if gray.shape[0] >= 8 and gray.shape[1] >= 8:
        # Simple frequency analysis using DFT
        dft = np.fft.fft2(gray.astype(float))
        dft_shift = np.fft.fftshift(dft)
        magnitude_spectrum = np.abs(dft_shift)
        
        # Calculate ratio of high-frequency to low-frequency content
        h, w = gray.shape
        center_h, center_w = h // 2, w // 2
        
        # Low frequency region (center 1/4)
        low_freq_region = magnitude_spectrum[
            center_h - h//4:center_h + h//4,
            center_w - w//4:center_w + w//4
        ]
        
        # High frequency region (outer edges)
        high_freq = magnitude_spectrum.sum() - low_freq_region.sum()
        total_freq = magnitude_spectrum.sum()
        
        if total_freq > 0:
            high_freq_ratio = high_freq / total_freq
            # Combine edge density and frequency ratio
            return float(edge_density * (1 + high_freq_ratio))
    
    return float(edge_density)


def validate_annotation_quality(
    image_path: str,
    x_center: float,
    y_center: float,
    width: float,
    height: float,
    blur_threshold: float = 50.0,
    pixelation_threshold: float = 8.0,
    min_area_ratio: float = 0.002  # 0.2% of frame
) -> Dict[str, Any]:
    """
    Validate quality of a single annotation (bounding box).
    
    Args:
        image_path: Path to the image file
        x_center, y_center, width, height: Normalized bbox coordinates (0-1)
        blur_threshold: Laplacian variance below this is considered blurry
        pixelation_threshold: Edge density below this is considered pixelated
        min_area_ratio: Minimum bbox area as ratio of image area (default 1%)
        
    Returns:
        Dictionary with quality assessment:
        {
            'status': 'okay' | 'blurry' | 'pixelated' | 'small_object',
            'blur_score': float,
            'pixelation_score': float,
            'area_ratio': float,
            'is_blurry': bool,
            'is_pixelated': bool,
            'is_small': bool
        }
    """
    result = {
        'status': 'okay',
        'blur_score': 0.0,
        'pixelation_score': 0.0,
        'area_ratio': 0.0,
        'is_blurry': False,
        'is_pixelated': False,
        'is_small': False
    }
    
    # Read image
    img = cv2.imread(image_path)
    if img is None:
        result['status'] = 'unknown'
        return result
    
    img_height, img_width = img.shape[:2]
    
    # Calculate pixel coordinates
    box_width_px = int(width * img_width)
    box_height_px = int(height * img_height)
    x1 = int((x_center - width / 2) * img_width)
    y1 = int((y_center - height / 2) * img_height)
    x2 = x1 + box_width_px
    y2 = y1 + box_height_px
    
    # Clamp to image boundaries
    x1 = max(0, x1)
    y1 = max(0, y1)
    x2 = min(img_width, x2)
    y2 = min(img_height, y2)
    
    # Check if valid crop
    if x2 <= x1 or y2 <= y1:
        result['status'] = 'unknown'
        return result
    
    # Extract crop
    crop = img[y1:y2, x1:x2]
    
    # Skip very small crops (less than 8x8)
    if crop.shape[0] < 8 or crop.shape[1] < 8:
        result['status'] = 'small_object'
        result['is_small'] = True
        result['area_ratio'] = width * height
        return result
    
    # Calculate area ratio
    area_ratio = width * height
    result['area_ratio'] = area_ratio
    
    # Check if object is too small
    if area_ratio < min_area_ratio:
        result['is_small'] = True
    
    # Calculate blur score
    blur_score = calculate_blur_score(crop)
    result['blur_score'] = blur_score
    
    if blur_score < blur_threshold:
        result['is_blurry'] = True
    
    # Calculate pixelation score
    pixelation_score = calculate_pixelation_score(crop)
    result['pixelation_score'] = pixelation_score
    
    if pixelation_score < pixelation_threshold:
        result['is_pixelated'] = True
    
    # Determine final status (priority: small_object > blurry > pixelated > okay)
    if result['is_small']:
        result['status'] = 'small_object'
    elif result['is_blurry']:
        result['status'] = 'blurry'
    elif result['is_pixelated']:
        result['status'] = 'pixelated'
    else:
        result['status'] = 'okay'
    
    return result


def validate_image_annotations(
    image_path: str,
    annotations: List[Dict[str, float]],
    blur_threshold: float = 50.0,
    pixelation_threshold: float = 8.0,
    min_area_ratio: float = 0.002
) -> List[Dict[str, Any]]:
    """
    Validate all annotations in an image.
    
    Args:
        image_path: Path to the image file
        annotations: List of annotation dicts with x_center, y_center, width, height
        blur_threshold: Laplacian variance below this is considered blurry
        pixelation_threshold: Edge density below this is considered pixelated
        min_area_ratio: Minimum bbox area as ratio of image area
        
    Returns:
        List of validation results for each annotation
    """
    results = []
    
    for ann in annotations:
        result = validate_annotation_quality(
            image_path=image_path,
            x_center=ann['x_center'],
            y_center=ann['y_center'],
            width=ann['width'],
            height=ann['height'],
            blur_threshold=blur_threshold,
            pixelation_threshold=pixelation_threshold,
            min_area_ratio=min_area_ratio
        )
        result['annotation_id'] = ann.get('id')
        results.append(result)
    
    return results


# For standalone testing
if __name__ == "__main__":
    print("This module provides utility functions for video processing.")
    print("Import it and use the functions:")
    print("  - extract_frames_from_video()")
    print("  - get_video_files()")
    print("  - run_yolo_inference()")
    print("  - run_yolo_inference_batch()")
    print("  - run_yolo_inference_incremental()")
    print("  - validate_annotation_quality()")
    print("  - validate_image_annotations()")
