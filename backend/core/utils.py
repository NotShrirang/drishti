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
            
            # Save the frame
            cv2.imwrite(frame_path, frame)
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
    from ultralytics import YOLO
    
    os.makedirs(output_dir, exist_ok=True)
    
    # Load model (cached by ultralytics)
    model = YOLO(model_path)
    
    # Get class names from model
    class_names = model.names if hasattr(model, 'names') else {}
    
    # Run inference
    results = model(image_path, conf=conf_threshold, verbose=False)
    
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
    from ultralytics import YOLO
    
    os.makedirs(output_dir, exist_ok=True)
    
    # Load model once
    model = YOLO(model_path)
    
    # Get class names from model
    class_names = model.names if hasattr(model, 'names') else {}
    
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
        
        # Run inference
        results = model(image_path, conf=conf_threshold, verbose=False)
        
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


# For standalone testing
if __name__ == "__main__":
    print("This module provides utility functions for video processing.")
    print("Import it and use the functions:")
    print("  - extract_frames_from_video()")
    print("  - get_video_files()")
    print("  - run_yolo_inference()")
    print("  - run_yolo_inference_batch()")
    print("  - run_yolo_inference_incremental()")
