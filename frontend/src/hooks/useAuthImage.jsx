import { useState, useEffect, useRef } from "react";
import api from "../services/api";
import { imagePrefetchCache } from "../services/imagePrefetchCache";

/**
 * Hook to fetch an image with authentication and return a blob URL
 * Now integrated with prefetch cache for faster loading
 */
export function useAuthImage(imageId) {
  const [imageUrl, setImageUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const objectUrlRef = useRef(null);

  useEffect(() => {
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

        // Not in cache, fetch normally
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
      // Only revoke URLs we created ourselves (not from cache)
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [imageId]);

  return { imageUrl, isLoading, error };
}

/**
 * Component wrapper for authenticated images
 */
export function AuthImage({ imageId, alt, className, ...props }) {
  const { imageUrl, isLoading, error } = useAuthImage(imageId);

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

  return <img src={imageUrl} alt={alt} className={className} {...props} />;
}
