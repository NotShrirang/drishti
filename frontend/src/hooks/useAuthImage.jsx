import { useState, useEffect } from "react";
import api from "../services/api";

/**
 * Hook to fetch an image with authentication and return a blob URL
 */
export function useAuthImage(imageId) {
  const [imageUrl, setImageUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!imageId) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    let objectUrl = null;

    const fetchImage = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const response = await api.get(`/images/${imageId}/serve/`, {
          responseType: "blob",
        });

        if (isMounted) {
          // Create a blob URL from the response
          objectUrl = URL.createObjectURL(response.data);
          setImageUrl(objectUrl);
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

    // Cleanup function to revoke the object URL
    return () => {
      isMounted = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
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
