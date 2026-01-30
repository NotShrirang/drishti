import api from './api';
import { imagesAPI } from './api';

/**
 * Image Prefetch Cache Service
 * 
 * Prefetches upcoming images in the background to provide instant loading
 * when users navigate to the next frame. This significantly improves UX
 * when multiple users are using the system simultaneously.
 * 
 * Supports both:
 * - R2 presigned URLs (direct URLs, browser handles caching)
 * - Legacy blob fetching (for images without R2 URL)
 */

class ImagePrefetchCache {
  constructor() {
    // Cache for prefetched images: Map<imageId, { url: string, isBlob: boolean, timestamp: number }>
    this.imageCache = new Map();

    // Cache for prefetched metadata: Map<imageId, { data: object, timestamp: number }>
    this.metadataCache = new Map();

    // Track ongoing prefetch requests to avoid duplicates
    this.pendingRequests = new Set();

    // Configuration
    this.config = {
      // Number of images to prefetch ahead
      prefetchCount: 5,
      // Number of images to prefetch behind (for back navigation)
      prefetchBehindCount: 5,
      // Cache expiry time in milliseconds (3.5 hours - less than R2 presigned URL expiry of 4 hours)
      cacheExpiry: 3.5 * 60 * 60 * 1000,
      // Maximum cache size (number of images)
      maxCacheSize: 30,
    };

    // Cleanup old cache entries periodically
    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);
  }

  /**
   * Get a cached image URL if available
   * @param {number} imageId 
   * @returns {string|null} URL or null if not cached
   */
  getCachedImageUrl(imageId) {
    const cached = this.imageCache.get(imageId);
    if (cached && Date.now() - cached.timestamp < this.config.cacheExpiry) {
      return cached.url;
    }
    return null;
  }

  /**
   * Get cached metadata if available
   * @param {number} imageId 
   * @returns {object|null} Metadata or null if not cached
   */
  getCachedMetadata(imageId) {
    const cached = this.metadataCache.get(imageId);
    if (cached && Date.now() - cached.timestamp < this.config.cacheExpiry) {
      return cached.data;
    }
    return null;
  }

  /**
   * Check if an image is currently being prefetched
   * @param {number} imageId 
   * @returns {boolean}
   */
  isPending(imageId) {
    return this.pendingRequests.has(imageId);
  }

  /**
   * Check if an image is pre-decoded and ready for instant display
   * @param {number} imageId 
   * @returns {boolean}
   */
  isDecoded(imageId) {
    const cached = this.imageCache.get(imageId);
    if (cached && Date.now() - cached.timestamp < this.config.cacheExpiry) {
      return cached.decoded === true;
    }
    return false;
  }

  /**
   * Get cached image dimensions if available (for layout optimization)
   * @param {number} imageId 
   * @returns {{width: number, height: number}|null}
   */
  getCachedDimensions(imageId) {
    const cached = this.imageCache.get(imageId);
    if (cached && cached.dimensions && Date.now() - cached.timestamp < this.config.cacheExpiry) {
      return cached.dimensions;
    }
    return null;
  }

  /**
   * Prefetch a single image using presigned URL (preferred) or blob fetch (fallback)
   * @param {number} imageId 
   * @param {string} presignedUrl - Optional presigned URL from image metadata
   * @returns {Promise<void>}
   */
  async prefetchImage(imageId, presignedUrl = null) {
    // Skip if already cached or pending
    if (this.imageCache.has(imageId) || this.pendingRequests.has(imageId)) {
      return;
    }

    this.pendingRequests.add(imageId);

    try {
      const timestamp = Date.now();

      // If we have a presigned URL, use it directly (triggers browser cache)
      if (presignedUrl) {
        // Preload and pre-decode image for instant rendering
        const dimensions = await this._preloadImage(presignedUrl);

        // Cache the URL reference with decoded flag
        this.imageCache.set(imageId, {
          url: presignedUrl,
          isBlob: false,
          timestamp,
          decoded: true,
          dimensions
        });

        this.enforceMaxSize();
        return;
      }

      // No presigned URL - fetch metadata first to check for image_url
      const metadataResponse = await imagesAPI.getById(imageId);
      const metadata = metadataResponse.data;

      // Cache metadata
      this.metadataCache.set(imageId, {
        data: metadata,
        timestamp
      });

      // If metadata has image_url (R2 presigned URL), use it
      if (metadata.image_url) {
        const dimensions = await this._preloadImage(metadata.image_url);

        this.imageCache.set(imageId, {
          url: metadata.image_url,
          isBlob: false,
          timestamp,
          decoded: true,
          dimensions
        });

        this.enforceMaxSize();
        return;
      }

      // Fallback: fetch blob via /serve/ endpoint (legacy images)
      const blobResponse = await api.get(`/images/${imageId}/serve/`, { responseType: 'blob' });
      const blob = blobResponse.data;
      const url = URL.createObjectURL(blob);

      // Pre-decode the blob URL as well
      const dimensions = await this._preloadImage(url);

      this.imageCache.set(imageId, {
        url,
        isBlob: true,
        timestamp,
        decoded: true,
        dimensions
      });

      this.enforceMaxSize();

    } catch (error) {
      // Silently fail - prefetching is optional optimization
      console.debug(`Prefetch failed for image ${imageId}:`, error.message);
    } finally {
      this.pendingRequests.delete(imageId);
    }
  }

  /**
   * Preload and pre-decode an image URL for instant rendering
   * Uses the modern decode() API to fully decode the image in memory
   * @param {string} url 
   * @returns {Promise<{width: number, height: number}>} Image dimensions
   */
  async _preloadImage(url) {
    const img = new Image();
    img.src = url;

    // Use decode() API for pre-decoding - this ensures the image is fully
    // decoded in memory and will render instantly when displayed
    await img.decode();

    return {
      width: img.naturalWidth,
      height: img.naturalHeight
    };
  }

  /**
   * Prefetch images around the current index
   * @param {Array} images - Array of all images in the batch (with image_url if available)
   * @param {number} currentIndex - Current image index
   */
  prefetchAroundIndex(images, currentIndex) {
    if (!images || images.length === 0) return;

    const imagesToPrefetch = [];

    // Prefetch ahead (next N images) - higher priority
    for (let i = 1; i <= this.config.prefetchCount; i++) {
      const nextIndex = currentIndex + i;
      if (nextIndex < images.length) {
        imagesToPrefetch.push(images[nextIndex]);
      }
    }

    // Prefetch behind (previous N images) - lower priority
    for (let i = 1; i <= this.config.prefetchBehindCount; i++) {
      const prevIndex = currentIndex - i;
      if (prevIndex >= 0) {
        imagesToPrefetch.push(images[prevIndex]);
      }
    }

    // Start prefetching in background (don't await)
    imagesToPrefetch.forEach(image => {
      // Use setTimeout to avoid blocking the main thread
      // Pass presigned URL if available for faster prefetch
      setTimeout(() => this.prefetchImage(image.id, image.image_url), 0);
    });
  }

  /**
   * Cache an image that was just loaded (for back navigation)
   * @param {number} imageId 
   * @param {object} metadata 
   * @param {string} blobUrl 
   */
  cacheLoadedImage(imageId, metadata, blobUrl) {
    const timestamp = Date.now();

    if (metadata) {
      this.metadataCache.set(imageId, { data: metadata, timestamp });
    }

    // Note: We can't cache the blob URL from useAuthImage because it will be revoked
    // when the component unmounts. The prefetched images are already cached separately.
  }

  /**
   * Invalidate cache for a specific image (after modifications)
   * @param {number} imageId 
   */
  invalidate(imageId) {
    const cached = this.imageCache.get(imageId);
    // Only revoke blob URLs, not presigned URLs
    if (cached?.url && cached.isBlob) {
      URL.revokeObjectURL(cached.url);
    }
    this.imageCache.delete(imageId);
    this.metadataCache.delete(imageId);
  }

  /**
   * Invalidate all cache entries for a batch
   * @param {Array} imageIds 
   */
  invalidateBatch(imageIds) {
    imageIds.forEach(id => this.invalidate(id));
  }

  /**
   * Clear all caches
   */
  clearAll() {
    // Revoke only blob URLs to free memory (not presigned URLs)
    this.imageCache.forEach(cached => {
      if (cached.url && cached.isBlob) {
        URL.revokeObjectURL(cached.url);
      }
    });
    this.imageCache.clear();
    this.metadataCache.clear();
    this.pendingRequests.clear();
  }

  /**
   * Enforce maximum cache size by removing oldest entries
   */
  enforceMaxSize() {
    if (this.imageCache.size <= this.config.maxCacheSize) return;

    // Convert to array and sort by timestamp (oldest first)
    const entries = Array.from(this.imageCache.entries())
      .sort((a, b) => a[1].timestamp - b[1].timestamp);

    // Remove oldest entries until we're under the limit
    const toRemove = entries.slice(0, entries.length - this.config.maxCacheSize);
    toRemove.forEach(([id, cached]) => {
      // Only revoke blob URLs
      if (cached.url && cached.isBlob) {
        URL.revokeObjectURL(cached.url);
      }
      this.imageCache.delete(id);
      this.metadataCache.delete(id);
    });
  }

  /**
   * Clean up expired cache entries
   */
  cleanup() {
    const now = Date.now();

    // Clean image cache
    this.imageCache.forEach((cached, id) => {
      if (now - cached.timestamp > this.config.cacheExpiry) {
        // Only revoke blob URLs
        if (cached.url && cached.isBlob) {
          URL.revokeObjectURL(cached.url);
        }
        this.imageCache.delete(id);
      }
    });

    // Clean metadata cache
    this.metadataCache.forEach((cached, id) => {
      if (now - cached.timestamp > this.config.cacheExpiry) {
        this.metadataCache.delete(id);
      }
    });
  }

  /**
   * Get cache statistics for debugging
   */
  getStats() {
    let decodedCount = 0;
    this.imageCache.forEach(cached => {
      if (cached.decoded) decodedCount++;
    });

    return {
      cachedImages: this.imageCache.size,
      decodedImages: decodedCount,
      cachedMetadata: this.metadataCache.size,
      pendingRequests: this.pendingRequests.size,
      config: this.config
    };
  }

  /**
   * Destroy the cache (cleanup on unmount)
   */
  destroy() {
    clearInterval(this.cleanupInterval);
    this.clearAll();
  }
}

// Export singleton instance
export const imagePrefetchCache = new ImagePrefetchCache();

export default imagePrefetchCache;

