import { useState, useEffect, useRef } from "react";
import api from "../services/api";
import { imagePrefetchCache } from "../services/imagePrefetchCache";

/**
 * Hook to fetch an image with authentication and return a URL
 *
 * @param {number} imageId - The image ID to fetch
 * @param {string} directUrl - Optional direct URL (presigned R2 URL) to use instead of fetching
 *
 * When directUrl is provided (from image_url in API response), it will be used directly
 * without any fetch. This is the optimized path for R2 storage.
 *
 * Falls back to blob fetch via /serve/ endpoint for legacy images without R2 URL.
 */
export function useAuthImage(imageId, directUrl = null) {
  const [imageUrl, setImageUrl] = useState(directUrl);
  const [isLoading, setIsLoading] = useState(!directUrl);
  const [error, setError] = useState(null);
  const objectUrlRef = useRef(null);

  useEffect(() => {
    // If we have a direct URL (presigned R2 URL), use it immediately
    if (directUrl) {
      setImageUrl(directUrl);
      setIsLoading(false);
      setError(null);
      return;
    }

    if (!imageId) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;

    const fetchImage = async () => {
      try {
        setIsLoading(true);
        setError(null);

        // Check if image is already in prefetch cache
        const cachedUrl = imagePrefetchCache.getCachedImageUrl(imageId);

        if (cachedUrl) {
          // Use cached image - instant loading!
          if (isMounted) {
            setImageUrl(cachedUrl);
            setIsLoading(false);
          }
          return;
        }

        // Not in cache, fetch normally via /serve/ endpoint (fallback for legacy images)
        const response = await api.get(`/images/${imageId}/serve/`, {
          responseType: "blob",
        });

        if (isMounted) {
          // Create a blob URL from the response
          const newUrl = URL.createObjectURL(response.data);
          objectUrlRef.current = newUrl;
          setImageUrl(newUrl);
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || "Failed to load image");
          console.error("Failed to load image:", err);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchImage();

    // Cleanup function to revoke the object URL (only for non-cached URLs)
    return () => {
      isMounted = false;
      // Only revoke URLs we created ourselves (not from cache or direct URLs)
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [imageId, directUrl]);

  return { imageUrl, isLoading, error };
}

/**
 * Component wrapper for authenticated images
 *
 * @param {number} imageId - The image ID
 * @param {string} directUrl - Optional direct URL (presigned R2 URL) to use instead of fetching
 * @param {string} alt - Alt text for the image
 * @param {string} className - CSS classes
 */
export function AuthImage({
  imageId,
  directUrl,
  alt,
  className,
  loading,
  ...props
}) {
  const { imageUrl, isLoading, error } = useAuthImage(imageId, directUrl);

  if (isLoading) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-200 ${className}`}
        {...props}
      >
        <div className="w-6 h-6 border-2 border-slate-400/30 border-t-slate-400 rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !imageUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-200 text-slate-400 ${className}`}
        {...props}
      >
        <span className="text-xs">Failed to load</span>
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={alt}
      className={className}
      loading={loading}
      style={{
        imageRendering: "-webkit-optimize-contrast",
        WebkitBackfaceVisibility: "hidden",
        backfaceVisibility: "hidden",
        ...props.style,
      }}
      {...props}
    />
  );
}
