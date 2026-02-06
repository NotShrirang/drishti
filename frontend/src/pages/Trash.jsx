import { useState, useEffect, useRef, useCallback } from "react";
import {
  Trash2,
  RotateCcw,
  X,
  Loader2,
  Image as ImageIcon,
  Box,
  FolderOpen,
  Clock,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { imagesAPI } from "../services/api";
import { AuthImage } from "../hooks/useAuthImage";

function timeAgo(dateString) {
  if (!dateString) return "Unknown";
  const now = new Date();
  const date = new Date(dateString);
  const seconds = Math.floor((now - date) / 1000);
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export default function Trash() {
  const [images, setImages] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [selectedImages, setSelectedImages] = useState([]);
  const [selectedImage, setSelectedImage] = useState(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const scrollContainerRef = useRef(null);
  const observer = useRef(null);

  const fetchTrash = useCallback(async (page = 1, append = false) => {
    if (page === 1) setIsLoading(true);
    else setIsLoadingMore(true);

    try {
      const res = await imagesAPI.getTrash({ page, page_size: 20 });
      const data = res.data;
      if (append) {
        setImages((prev) => [...prev, ...data.results]);
      } else {
        setImages(data.results);
      }
      setTotalCount(data.total_count);
      setHasNextPage(data.has_next);
      setCurrentPage(page);
    } catch (error) {
      console.error("Failed to fetch trash:", error);
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    fetchTrash(1);
  }, [fetchTrash]);

  // Infinite scroll observer
  const lastImageElementRef = useCallback(
    (node) => {
      if (isLoadingMore) return;
      if (observer.current) observer.current.disconnect();
      observer.current = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && hasNextPage) {
            fetchTrash(currentPage + 1, true);
          }
        },
        { rootMargin: "100px" },
      );
      if (node) observer.current.observe(node);
    },
    [isLoadingMore, hasNextPage, currentPage, fetchTrash],
  );

  const toggleImageSelection = (imageId) => {
    setSelectedImages((prev) =>
      prev.includes(imageId)
        ? prev.filter((id) => id !== imageId)
        : [...prev, imageId],
    );
  };

  const selectAllLoaded = () => {
    setSelectedImages(images.map((img) => img.id));
  };

  const deselectAll = () => {
    setSelectedImages([]);
  };

  const handleRestore = async (imageIds) => {
    if (!imageIds.length) return;
    if (
      !window.confirm(
        `Restore ${imageIds.length} image(s) back to their batch(es)?`,
      )
    )
      return;

    setIsRestoring(true);
    try {
      await imagesAPI.restore({ image_ids: imageIds });
      setImages((prev) => prev.filter((img) => !imageIds.includes(img.id)));
      setTotalCount((prev) => prev - imageIds.length);
      setSelectedImages((prev) =>
        prev.filter((id) => !imageIds.includes(id)),
      );
      if (selectedImage && imageIds.includes(selectedImage.id)) {
        setSelectedImage(null);
      }
    } catch (error) {
      console.error("Failed to restore:", error);
      alert("Failed to restore images");
    } finally {
      setIsRestoring(false);
    }
  };

  const handlePermanentDelete = async (imageIds) => {
    if (!imageIds.length) return;
    if (
      !window.confirm(
        `Permanently delete ${imageIds.length} image(s)? This cannot be undone.`,
      )
    )
      return;

    setIsDeleting(true);
    try {
      await imagesAPI.permanentDelete({ image_ids: imageIds });
      setImages((prev) => prev.filter((img) => !imageIds.includes(img.id)));
      setTotalCount((prev) => prev - imageIds.length);
      setSelectedImages((prev) =>
        prev.filter((id) => !imageIds.includes(id)),
      );
      if (selectedImage && imageIds.includes(selectedImage.id)) {
        setSelectedImage(null);
      }
    } catch (error) {
      console.error("Failed to permanently delete:", error);
      alert("Failed to permanently delete images");
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Trash2 className="w-6 h-6 text-slate-500" />
            Trash
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {totalCount} deleted image{totalCount !== 1 ? "s" : ""}
          </p>
        </div>

        {/* Bulk Actions */}
        {selectedImages.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-600 mr-2">
              {selectedImages.length} selected
            </span>
            <button
              onClick={() => handleRestore(selectedImages)}
              disabled={isRestoring}
              className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50"
            >
              {isRestoring ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RotateCcw className="w-4 h-4" />
              )}
              Restore
            </button>
            <button
              onClick={() => handlePermanentDelete(selectedImages)}
              disabled={isDeleting}
              className="flex items-center gap-1.5 px-3 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50"
            >
              {isDeleting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              Delete Forever
            </button>
          </div>
        )}
      </div>

      {/* Select All / Deselect All */}
      {images.length > 0 && (
        <div className="flex items-center gap-3 mb-4">
          {selectedImages.length === images.length ? (
            <button
              onClick={deselectAll}
              className="text-sm text-blue-600 hover:text-blue-800 font-medium"
            >
              Deselect All
            </button>
          ) : (
            <button
              onClick={selectAllLoaded}
              className="text-sm text-blue-600 hover:text-blue-800 font-medium"
            >
              Select All ({images.length})
            </button>
          )}
          {selectedImages.length > 0 && (
            <button
              onClick={deselectAll}
              className="text-sm text-slate-500 hover:text-slate-700"
            >
              Clear Selection
            </button>
          )}
        </div>
      )}

      {/* Image Grid */}
      {images.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Trash2 className="w-16 h-16 text-slate-300 mb-4" />
          <p className="text-slate-500 text-lg mb-2">Trash is empty</p>
          <p className="text-slate-400 text-sm">
            Deleted images will appear here
          </p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 max-h-[calc(100vh-220px)] overflow-y-auto p-1"
        >
          {images.map((image, index) => (
            <div key={image.id} className="flex flex-col gap-2">
              <div className="relative">
                {/* Checkbox */}
                <div className="absolute top-2 left-2 z-10">
                  <input
                    type="checkbox"
                    checked={selectedImages.includes(image.id)}
                    onChange={(e) => {
                      e.stopPropagation();
                      toggleImageSelection(image.id);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-5 h-5 text-blue-600 rounded border-2 border-white shadow-lg cursor-pointer"
                  />
                </div>

                <button
                  onClick={() => setSelectedImage(image)}
                  className="group relative bg-slate-100 rounded-xl overflow-hidden aspect-square border-2 border-transparent hover:border-blue-400 transition-all shadow-sm hover:shadow-lg block w-full"
                  ref={
                    index === images.length - 5 && hasNextPage
                      ? lastImageElementRef
                      : null
                  }
                >
                  <AuthImage
                    imageId={image.id}
                    directUrl={image.image_url}
                    alt={image.filename}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />

                  {/* Hover overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="bg-white/95 backdrop-blur-sm rounded-lg px-3 py-2 flex items-center gap-2 shadow-lg">
                      <ImageIcon className="w-4 h-4 text-blue-600" />
                      <span className="text-sm font-medium text-slate-700">
                        View
                      </span>
                    </div>
                  </div>

                  {/* Batch Name Badge - Top Right */}
                  <div className="absolute top-2 right-2">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-white/90 backdrop-blur-sm text-slate-600 border">
                      <FolderOpen className="w-3 h-3" />
                      <span className="max-w-[80px] truncate">
                        {image.batch_name}
                      </span>
                    </span>
                  </div>

                  {/* Deleted time - Bottom Left */}
                  <div className="absolute bottom-2 left-2">
                    <div className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-red-600 text-white">
                      <Clock className="w-3 h-3" />
                      {timeAgo(image.deleted_at)}
                    </div>
                  </div>
                </button>
              </div>

              {/* Metadata */}
              <div className="px-1">
                <p
                  className="text-slate-800 text-xs truncate font-medium mb-1"
                  title={image.filename}
                >
                  {image.filename}
                </p>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-400">
                    {image.width && image.height
                      ? `${image.width}\u00d7${image.height}`
                      : "---"}
                  </span>
                  {image.annotation_count > 0 ? (
                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 text-[10px] font-bold">
                      <Box className="w-2.5 h-2.5" />
                      {image.annotation_count}
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-300 italic">
                      Empty
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}

          {/* Loading more */}
          {isLoadingMore && (
            <div className="col-span-full flex items-center justify-center py-8">
              <div className="flex items-center gap-3 text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span className="text-sm font-medium">
                  Loading more images...
                </span>
              </div>
            </div>
          )}

          {/* End of list */}
          {!hasNextPage && images.length > 0 && (
            <div className="col-span-full flex items-center justify-center py-6">
              <p className="text-sm text-slate-400">All trashed images loaded</p>
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Image Modal */}
      {selectedImage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
          {/* Modal Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-slate-900/80 backdrop-blur-sm border-b border-slate-700">
            <div className="flex items-center gap-4">
              <button
                onClick={() => handleRestore([selectedImage.id])}
                disabled={isRestoring}
                className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50"
              >
                {isRestoring ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                Restore
              </button>
              <button
                onClick={() => handlePermanentDelete([selectedImage.id])}
                disabled={isDeleting}
                className="flex items-center gap-1.5 px-3 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {isDeleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                Delete Forever
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-sm text-slate-300 hidden md:flex items-center gap-4">
                <span className="font-medium">{selectedImage.filename}</span>
                <span className="text-slate-500">|</span>
                <span className="flex items-center gap-1">
                  <FolderOpen className="w-3.5 h-3.5" />
                  {selectedImage.batch_name}
                </span>
                <span className="text-slate-500">|</span>
                <span className="flex items-center gap-1 text-red-400">
                  <Clock className="w-3.5 h-3.5" />
                  Deleted {timeAgo(selectedImage.deleted_at)}
                </span>
              </div>
              <button
                onClick={() => setSelectedImage(null)}
                className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Image */}
          <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
            {/* Previous */}
            {images.findIndex((img) => img.id === selectedImage.id) > 0 && (
              <button
                onClick={() => {
                  const idx = images.findIndex(
                    (img) => img.id === selectedImage.id,
                  );
                  setSelectedImage(images[idx - 1]);
                }}
                className="absolute left-4 p-2 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <AuthImage
              imageId={selectedImage.id}
              directUrl={selectedImage.image_url}
              alt={selectedImage.filename}
              className="max-w-full max-h-full object-contain"
            />

            {/* Next */}
            {images.findIndex((img) => img.id === selectedImage.id) <
              images.length - 1 && (
              <button
                onClick={() => {
                  const idx = images.findIndex(
                    (img) => img.id === selectedImage.id,
                  );
                  setSelectedImage(images[idx + 1]);
                }}
                className="absolute right-4 p-2 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Mobile info bar */}
          <div className="md:hidden px-4 py-2 bg-slate-900/80 border-t border-slate-700 text-sm text-slate-300">
            <p className="font-medium truncate">{selectedImage.filename}</p>
            <div className="flex items-center gap-3 text-xs text-slate-400 mt-1">
              <span className="flex items-center gap-1">
                <FolderOpen className="w-3 h-3" />
                {selectedImage.batch_name}
              </span>
              <span className="flex items-center gap-1 text-red-400">
                <Clock className="w-3 h-3" />
                {timeAgo(selectedImage.deleted_at)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
