import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import {
  batchesAPI,
  usersAPI,
  assignmentsAPI,
  imagesAPI,
} from "../services/api";
import { AuthImage } from "../hooks/useAuthImage.jsx";
import {
  ArrowLeft,
  Image,
  Users,
  Tag,
  Play,
  CheckCircle,
  Clock,
  UserPlus,
  X,
  Save,
  Loader2,
  Eye,
  EyeOff,
  Zap,
  ArrowRight,
  Shuffle,
  Percent,
  Hash,
  Target,
  AlertCircle,
  ChevronDown,
  Timer,
  Box,
  TrendingUp,
  RefreshCw,
  Filter,
  User,
  Trash2,
  AlertTriangle,
} from "lucide-react";

export default function BatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hasAdminAccess, isMLEngineer, user } = useAuthStore();
  const [batch, setBatch] = useState(null);
  const [images, setImages] = useState([]);
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showLabelsModal, setShowLabelsModal] = useState(false);
  const [showReallocationModal, setShowReallocationModal] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [imageFilter, setImageFilter] = useState("all"); // all, assigned, unassigned
  const [statusFilter, setStatusFilter] = useState("all");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [totalImagesCount, setTotalImagesCount] = useState(0);
  const scrollContainerRef = useRef(null);
  const observerRef = useRef(null);

  useEffect(() => {
    loadBatchData();
  }, [id]);

  const loadBatchData = async () => {
    try {
      const [batchRes, statsRes] = await Promise.all([
        batchesAPI.getById(id),
        batchesAPI.getStats(id),
      ]);
      setBatch(batchRes.data);
      setStats(statsRes.data);

      // Load first page of images
      await loadImagesInternal(1, true);
    } catch (error) {
      console.error("Failed to load batch:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadImagesInternal = async (page = 1, reset = false) => {
    if (isLoadingMore && !reset) return;

    try {
      if (page === 1) {
        setIsLoading(true);
      } else {
        setIsLoadingMore(true);
      }

      const params = {
        page,
        page_size: 20,
      };

      // Add filters - only on images tab
      if (activeTab === "images") {
        if (statusFilter !== "all") {
          params.status = statusFilter;
        }
        // Note: imageFilter (assigned/unassigned) is applied client-side for now
      }

      const response = await batchesAPI.getImages(id, params);

      if (reset) {
        setImages(response.data.results);
      } else {
        setImages((prev) => [...prev, ...response.data.results]);
      }

      setHasNextPage(response.data.has_next);
      setCurrentPage(page);
      setTotalImagesCount(response.data.total_count);
    } catch (error) {
      console.error("Failed to load images:", error);
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    // Reset pagination when filters change
    if (activeTab === "images") {
      setCurrentPage(1);
      setImages([]);
      loadImagesInternal(1, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageFilter, statusFilter, activeTab]);

  const loadMoreImages = useCallback(() => {
    if (hasNextPage && !isLoadingMore) {
      loadImagesInternal(currentPage + 1, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNextPage, isLoadingMore, currentPage]);

  const getStatusColor = (status) => {
    const colors = {
      inferred: "bg-slate-100 text-slate-600 border-slate-200",
      being_annotated: "bg-amber-50 text-amber-700 border-amber-200",
      annotated: "bg-emerald-50 text-emerald-700 border-emerald-200",
      verified: "bg-violet-50 text-violet-700 border-violet-200",
      completed: "bg-sky-50 text-sky-700 border-sky-200",
    };
    return colors[status] || "bg-slate-100 text-slate-600 border-slate-200";
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case "inferred":
        return <Clock className="w-3 h-3" />;
      case "being_annotated":
        return <RefreshCw className="w-3 h-3 animate-spin" />;
      case "annotated":
        return <CheckCircle className="w-3 h-3" />;
      case "verified":
        return <Target className="w-3 h-3" />;
      case "completed":
        return <CheckCircle className="w-3 h-3" />;
      default:
        return <Clock className="w-3 h-3" />;
    }
  };

  const handleMarkCompleted = async () => {
    try {
      await batchesAPI.markCompleted(id);
      loadBatchData();
    } catch (error) {
      console.error("Failed to mark as completed:", error);
    }
  };

  const handleDeleteBatch = async () => {
    setIsDeleting(true);
    try {
      await batchesAPI.delete(id);
      navigate("/batches");
    } catch (error) {
      console.error("Failed to delete batch:", error);
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const handleDeleteImage = async (imageId) => {
    if (
      window.confirm(
        "Are you sure you want to delete this image? This action cannot be undone."
      )
    ) {
      try {
        await imagesAPI.delete(imageId);
        // Remove from local state
        setImages((prev) => prev.filter((img) => img.id !== imageId));
        // Update batch count locally
        setBatch((prev) => ({
          ...prev,
          total_images: prev.total_images - 1,
        }));
        // Reload stats to be sure
        const statsRes = await batchesAPI.getStats(id);
        setStats(statsRes.data);
      } catch (error) {
        console.error("Failed to delete image:", error);
        alert("Failed to delete image");
      }
    }
  };

  const formatSpeed = (seconds) => {
    if (!seconds || seconds === 0) return "N/A";
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    const mins = seconds / 60;
    return `${mins.toFixed(1)}m`;
  };

  const formatTime = (seconds) => {
    if (!seconds) return "0s";
    if (seconds < 60) return `${Math.round(seconds)}s`;
    if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
    return `${(seconds / 3600).toFixed(1)}h`;
  };

  // Filter images (client-side for assigned/unassigned filter)
  const filteredImages = images.filter((img) => {
    if (imageFilter === "assigned" && !img.assigned_to) return false;
    if (imageFilter === "unassigned" && img.assigned_to) return false;
    return true;
  });

  // Check if batch is processing
  const isProcessing =
    batch &&
    [
      "pending",
      "downloading",
      "extracting",
      "splitting_frames",
      "inferencing",
      "processing",
      "in_progress",
    ].includes(batch.status);

  // Set up intersection observer for infinite scroll
  const lastImageElementRef = useCallback(
    (node) => {
      if (isLoading || isLoadingMore) return;
      if (observerRef.current) observerRef.current.disconnect();

      observerRef.current = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && hasNextPage) {
            // Calculate next page based on current page state
            // Note: using function update in setState inside loadImagesInternal would be safer,
            // but calling it directly here with currentPage + 1 works because
            // this callback is recreated when currentPage changes
            loadImagesInternal(currentPage + 1, false);
          }
        },
        {
          root: null, // Use browser viewport for robustness on mobile
          rootMargin: "100px",
          threshold: 0.1,
        }
      );

      if (node) observerRef.current.observe(node);
    },
    [isLoading, isLoadingMore, hasNextPage, currentPage, activeTab]
  );

  // Clean up observer on unmount
  useEffect(() => {
    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-500">Batch not found</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => navigate("/batches")}
          className="flex items-center gap-2 text-slate-500 hover:text-slate-700 mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Batches
        </button>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-800">{batch.name}</h1>
            <p className="text-slate-500 mt-1">
              Downloaded on {new Date(batch.downloaded_at).toLocaleDateString()}{" "}
              by {batch.downloaded_by_name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={`/annotate/${batch.id}`}
              className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <Play className="w-5 h-5" />
              Start Annotating
            </Link>
            {hasAdminAccess() && batch.status !== "completed" && (
              <button
                onClick={handleMarkCompleted}
                className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-lg transition-colors"
              >
                <CheckCircle className="w-5 h-5" />
                Mark Completed
              </button>
            )}
            {isMLEngineer() && (
              <button
                onClick={() => setShowDeleteModal(true)}
                className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2.5 rounded-lg transition-colors"
              >
                <Trash2 className="w-5 h-5" />
                Delete Batch
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Processing Status Banner */}
      {isProcessing && (
        <ProcessingStatusBanner
          batchId={batch.id}
          initialStatus={batch.status}
          initialMessage={batch.progress_message}
          onComplete={loadBatchData}
        />
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white p-4 rounded-xl border border-slate-200 hover:border-blue-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-xl">
              <Image className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {stats?.user_counts?.total_images ?? batch.total_images}
              </p>
              <p className="text-sm text-slate-500">
                {hasAdminAccess() ? "Total Images" : "Assigned Images"}
              </p>
            </div>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-600 rounded-xl">
              <CheckCircle className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {stats?.user_counts?.annotated_images ?? batch.annotated_images}
              </p>
              <p className="text-sm text-slate-500">Annotated</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-600 rounded-xl">
              <Clock className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {stats?.user_counts?.pending_images ??
                  batch.total_images - batch.annotated_images}
              </p>
              <p className="text-sm text-slate-500">Pending</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 hover:border-violet-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-violet-600 rounded-xl">
              <Tag className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {batch.class_labels?.length || 0}
              </p>
              <p className="text-sm text-slate-500">Classes</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm">
        <div className="border-b border-slate-200 overflow-x-auto">
          <nav className="flex min-w-max">
            {["overview", "images", "labels"].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-6 py-4 text-sm font-medium capitalize transition-all ${
                  activeTab === tab
                    ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                    : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
                }`}
              >
                {tab}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 md:p-6">
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Status Distribution */}
              {stats && (
                <div>
                  <h3 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
                    <Target className="w-4 h-4 text-slate-400" />
                    Status Distribution
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {[
                      { key: "inferred", label: "Inferred", color: "slate" },
                      {
                        key: "being_annotated",
                        label: "In Progress",
                        color: "amber",
                      },
                      {
                        key: "annotated",
                        label: "Annotated",
                        color: "emerald",
                      },
                      { key: "verified", label: "Verified", color: "violet" },
                      { key: "completed", label: "Completed", color: "sky" },
                    ].map(({ key, label, color }) => (
                      <div
                        key={key}
                        className={`text-center p-4 bg-${color}-50 rounded-xl border border-${color}-100 hover:border-${color}-200 transition-colors`}
                      >
                        <p className={`text-2xl font-bold text-${color}-700`}>
                          {stats.status_distribution?.[key] || 0}
                        </p>
                        <p className={`text-xs text-${color}-600 mt-1`}>
                          {label}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Annotator Progress - Admin Only */}
              {hasAdminAccess() && stats?.annotator_progress?.length > 0 && (
                <div className="bg-slate-50 rounded-xl p-4 md:p-5 border border-slate-200">
                  <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 gap-4">
                    <div className="flex items-center gap-3">
                      <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                        <Users className="w-4 h-4 text-slate-400" />
                        Annotator Progress
                      </h3>
                      <button
                        onClick={() => setShowStats(!showStats)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white rounded-lg border border-slate-200 hover:border-slate-300 transition-colors"
                        title={showStats ? "Hide Stats" : "Show Stats"}
                      >
                        {showStats ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        {showStats ? "Hide Speeds" : "Show Speeds"}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {stats?.load_balance_suggestions?.length > 0 && (
                        <button
                          onClick={() => setShowReallocationModal(true)}
                          className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-amber-700 bg-amber-100 hover:bg-amber-200 rounded-lg transition-colors flex-1 md:flex-none justify-center"
                        >
                          <AlertCircle className="w-4 h-4" />
                          Load Imbalance Detected
                        </button>
                      )}
                      <button
                        onClick={() => setShowAssignModal(true)}
                        className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-blue-600 bg-blue-100 hover:bg-blue-200 rounded-lg transition-colors flex-1 md:flex-none justify-center"
                      >
                        <UserPlus className="w-4 h-4" />
                        Assign Images
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {stats.annotator_progress.map((annotator) => {
                      const progress =
                        annotator.total > 0
                          ? (annotator.completed / annotator.total) * 100
                          : 0;
                      const speed = annotator.speed;

                      return (
                        <div
                          key={annotator.assigned_to__id}
                          className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 transition-all"
                        >
                          <div className="flex items-center gap-4">
                            {/* Avatar */}
                            <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center text-white font-bold text-lg">
                              {annotator.assigned_to__username
                                ?.charAt(0)
                                .toUpperCase()}
                            </div>

                            {/* Info */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-2">
                                <div>
                                  <p className="font-semibold text-slate-800">
                                    {annotator.assigned_to__first_name ||
                                      annotator.assigned_to__username}
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    @{annotator.assigned_to__username}
                                  </p>
                                </div>
                                <div className="text-right">
                                  <span
                                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                      progress >= 90
                                        ? "bg-emerald-100 text-emerald-700"
                                        : progress >= 50
                                        ? "bg-amber-100 text-amber-700"
                                        : "bg-slate-100 text-slate-700"
                                    }`}
                                  >
                                    {annotator.completed}/{annotator.total}
                                  </span>
                                </div>
                              </div>

                              {/* Progress bar */}
                              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    progress >= 90
                                      ? "bg-emerald-500"
                                      : progress >= 50
                                      ? "bg-amber-500"
                                      : "bg-blue-500"
                                  }`}
                                  style={{ width: `${progress}%` }}
                                />
                              </div>

                              {/* Speed stats (collapsible) */}
                              {showStats && speed && (
                                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-4 gap-3">
                                  <div className="flex items-center gap-2">
                                    <Timer className="w-3.5 h-3.5 text-blue-500" />
                                    <div>
                                      <p className="text-xs text-slate-500">
                                        Per Frame
                                      </p>
                                      <p className="text-sm font-semibold text-slate-700">
                                        {formatSpeed(
                                          speed.avg_seconds_per_frame
                                        )}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Box className="w-3.5 h-3.5 text-violet-500" />
                                    <div>
                                      <p className="text-xs text-slate-500">
                                        Per Box
                                      </p>
                                      <p className="text-sm font-semibold text-slate-700">
                                        {formatSpeed(speed.avg_seconds_per_box)}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                                    <div>
                                      <p className="text-xs text-slate-500">
                                        Boxes/min
                                      </p>
                                      <p className="text-sm font-semibold text-slate-700">
                                        {speed.avg_boxes_per_second > 0
                                          ? (
                                              speed.avg_boxes_per_second * 60
                                            ).toFixed(1)
                                          : "N/A"}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                                    <div>
                                      <p className="text-xs text-slate-500">
                                        Total Time
                                      </p>
                                      <p className="text-sm font-semibold text-slate-700">
                                        {formatTime(
                                          speed.total_time_spent_seconds
                                        )}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {hasAdminAccess() &&
                (!stats?.annotator_progress ||
                  stats.annotator_progress.length === 0) && (
                  <div className="text-center py-12 bg-slate-50 rounded-xl border-2 border-dashed border-slate-200">
                    <Users className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                    <p className="text-slate-500 mb-4 text-lg">
                      No images assigned yet
                    </p>
                    <button
                      onClick={() => setShowAssignModal(true)}
                      className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-lg transition-colors"
                    >
                      <UserPlus className="w-5 h-5" />
                      Assign Images to Annotators
                    </button>
                  </div>
                )}
            </div>
          )}

          {activeTab === "images" && (
            <div>
              {/* Filters */}
              <div className="flex items-center justify-between mb-4 gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Filter className="w-4 h-4" />
                    Filters:
                  </div>
                  <select
                    value={imageFilter}
                    onChange={(e) => setImageFilter(e.target.value)}
                    className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white"
                  >
                    <option value="all">All Images</option>
                    <option value="assigned">Assigned Only</option>
                    <option value="unassigned">Unassigned Only</option>
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white"
                  >
                    <option value="all">All Statuses</option>
                    <option value="inferred">Inferred</option>
                    <option value="being_annotated">In Progress</option>
                    <option value="annotated">Annotated</option>
                    <option value="verified">Verified</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <p className="text-sm text-slate-500">
                  Showing {filteredImages.length}{" "}
                  {totalImagesCount > 0 && `of ${totalImagesCount}`} images
                </p>
              </div>

              {/* Image Grid with Assignment & Status Info */}
              <div
                ref={scrollContainerRef}
                className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 max-h-[600px] overflow-y-auto p-1"
              >
                {filteredImages.map((image, index) => (
                  <div key={image.id} className="flex flex-col gap-2">
                    <Link
                      to={`/annotate/${batch.id}/${image.id}`}
                      className="group relative bg-slate-100 rounded-xl overflow-hidden aspect-square border-2 border-transparent hover:border-blue-400 transition-all shadow-sm hover:shadow-lg"
                      ref={
                        index === filteredImages.length - 5 && hasNextPage
                          ? lastImageElementRef
                          : null
                      }
                    >
                      <AuthImage
                        imageId={image.id}
                        alt={image.filename}
                        className="w-full h-full object-cover"
                      />

                      {/* Hover overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <div className="bg-white/95 backdrop-blur-sm rounded-lg px-3 py-2 flex items-center gap-2 shadow-lg">
                          <Play className="w-4 h-4 text-blue-600" />
                          <span className="text-sm font-medium text-slate-700">
                            Annotate
                          </span>
                        </div>
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleDeleteImage(image.id);
                          }}
                          className="p-2 bg-red-600/95 backdrop-blur-sm text-white rounded-lg hover:bg-red-700 transition-colors shadow-lg"
                          title="Delete Image"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>

                      {/* Status Badge - Top Right */}
                      <div className="absolute top-2 right-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border backdrop-blur-sm bg-white/90 ${getStatusColor(
                            image.status
                          )}`}
                        >
                          {getStatusIcon(image.status)}
                          {image.status.replace("_", " ")}
                        </span>
                      </div>

                      {/* Assignment Badge - Top Left */}
                      {image.assigned_to && (
                        <div className="absolute top-2 left-2">
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-blue-600 text-white">
                            <User className="w-3 h-3" />
                            {image.assigned_to_name}
                          </div>
                        </div>
                      )}
                    </Link>

                    {/* Metadata - Below Image */}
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
                            ? `${image.width}×${image.height}`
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

                {/* Loader for loading more images */}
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

                {/* End of list message */}
                {!hasNextPage && filteredImages.length > 0 && (
                  <div className="col-span-full flex items-center justify-center py-6">
                    <p className="text-sm text-slate-400">All images loaded</p>
                  </div>
                )}

                {/* Empty state */}
                {filteredImages.length === 0 && !isLoading && (
                  <div className="col-span-full flex flex-col items-center justify-center py-12 text-center">
                    <Image className="w-16 h-16 text-slate-300 mb-4" />
                    <p className="text-slate-500 text-lg mb-2">
                      No images found
                    </p>
                    <p className="text-slate-400 text-sm">
                      Try adjusting your filters
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "labels" && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-slate-500">
                  {batch.class_labels?.length || 0} class labels defined
                </p>
                {hasAdminAccess() && (
                  <button
                    onClick={() => setShowLabelsModal(true)}
                    className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                  >
                    Edit Labels
                  </button>
                )}
              </div>
              {batch.class_labels?.length > 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {batch.class_labels.map((label) => (
                    <div
                      key={label.id}
                      className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors"
                    >
                      <div
                        className="w-10 h-10 rounded-xl shadow-inner"
                        style={{ backgroundColor: label.color }}
                      />
                      <div>
                        <p className="font-semibold text-slate-800">
                          {label.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          ID: {label.class_id} • {label.count} boxes
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12">
                  <Tag className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-slate-500">No class labels defined</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Smart Assign Modal */}
      {showAssignModal && (
        <SmartAssignModal
          batchId={batch.id}
          onClose={() => setShowAssignModal(false)}
          onSuccess={() => {
            setShowAssignModal(false);
            loadBatchData();
          }}
        />
      )}

      {/* Work Reallocation Modal */}
      {showReallocationModal && stats?.load_balance_suggestions && (
        <WorkReallocationModal
          batchId={batch.id}
          suggestions={stats.load_balance_suggestions}
          annotators={stats.annotator_progress}
          onClose={() => setShowReallocationModal(false)}
          onSuccess={() => {
            setShowReallocationModal(false);
            loadBatchData();
          }}
        />
      )}

      {/* Labels Modal */}
      {showLabelsModal && (
        <LabelsModal
          batch={batch}
          onClose={() => setShowLabelsModal(false)}
          onSuccess={() => {
            setShowLabelsModal(false);
            loadBatchData();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <div className="flex items-center gap-4 mb-4">
                <div className="p-3 bg-red-100 rounded-full">
                  <AlertTriangle className="w-6 h-6 text-red-600" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-800">
                    Delete Batch
                  </h3>
                  <p className="text-sm text-slate-500">
                    This action cannot be undone
                  </p>
                </div>
              </div>

              <p className="text-slate-600 mb-4">
                Are you sure you want to delete{" "}
                <span className="font-semibold">"{batch.name}"</span>? This will
                permanently remove the batch, all its images (
                {batch.total_images}), and associated annotations.
              </p>

              <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                <p className="text-sm text-red-700">
                  <strong>Warning:</strong> This will delete all data associated
                  with this batch including annotator assignments and work
                  progress.
                </p>
              </div>
            </div>

            <div className="flex gap-3 p-4 border-t border-slate-200 bg-slate-50 rounded-b-xl">
              <button
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors text-slate-700 font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteBatch}
                disabled={isDeleting}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors font-medium"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    Delete Batch
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Smart Assignment Modal with Distribution Algorithms
function SmartAssignModal({ batchId, onClose, onSuccess }) {
  const [annotators, setAnnotators] = useState([]);
  const [selectedAnnotators, setSelectedAnnotators] = useState([]);
  const [distributionMode, setDistributionMode] = useState("equal");
  const [fixedCount, setFixedCount] = useState(10);
  const [percentages, setPercentages] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [assignOnlyUnassigned, setAssignOnlyUnassigned] = useState(true);
  const [imageStats, setImageStats] = useState({ unassigned: 0, total: 0 });
  const [isLoadingStats, setIsLoadingStats] = useState(true);

  const imagesToAssign = assignOnlyUnassigned
    ? imageStats.unassigned
    : imageStats.total;

  useEffect(() => {
    loadAnnotators();
    loadImageStats();
  }, []);

  const loadImageStats = async () => {
    try {
      setIsLoadingStats(true);
      // Fetch all images to count assigned/unassigned
      let allImages = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const response = await batchesAPI.getImages(batchId, {
          page,
          page_size: 100,
        });
        allImages = [...allImages, ...response.data.results];
        hasMore = response.data.has_next;
        page++;
      }

      const unassignedCount = allImages.filter(
        (img) => !img.assigned_to
      ).length;
      setImageStats({
        unassigned: unassignedCount,
        total: allImages.length,
      });
    } catch (error) {
      console.error("Failed to load image stats:", error);
    } finally {
      setIsLoadingStats(false);
    }
  };

  const loadAnnotators = async () => {
    try {
      const response = await usersAPI.getAll({ role: "data_annotator" });
      setAnnotators(response.data);
    } catch (error) {
      console.error("Failed to load annotators:", error);
    }
  };

  const toggleAnnotator = (id) => {
    if (selectedAnnotators.includes(id)) {
      setSelectedAnnotators(selectedAnnotators.filter((a) => a !== id));
      const newPercentages = { ...percentages };
      delete newPercentages[id];
      setPercentages(newPercentages);
    } else {
      setSelectedAnnotators([...selectedAnnotators, id]);
      // Default percentage distribution
      const newPercentages = { ...percentages, [id]: 0 };
      const equalPercentage = 100 / (selectedAnnotators.length + 1);
      Object.keys(newPercentages).forEach((key) => {
        newPercentages[key] = equalPercentage;
      });
      setPercentages(newPercentages);
    }
  };

  const updatePercentage = (id, value) => {
    setPercentages({ ...percentages, [id]: parseFloat(value) || 0 });
  };

  const calculatePreview = () => {
    if (selectedAnnotators.length === 0) return [];

    const preview = [];

    if (distributionMode === "equal") {
      const perAnnotator = Math.floor(
        imagesToAssign / selectedAnnotators.length
      );
      const remainder = imagesToAssign % selectedAnnotators.length;
      selectedAnnotators.forEach((id, i) => {
        const annotator = annotators.find((a) => a.id === id);
        preview.push({
          name: annotator?.username || `Annotator ${id}`,
          count: perAnnotator + (i < remainder ? 1 : 0),
        });
      });
    } else if (distributionMode === "fixed_count") {
      let remaining = imagesToAssign;
      selectedAnnotators.forEach((id) => {
        const annotator = annotators.find((a) => a.id === id);
        const count = Math.min(fixedCount, remaining);
        remaining -= count;
        preview.push({
          name: annotator?.username || `Annotator ${id}`,
          count,
        });
      });
    } else if (distributionMode === "percentage") {
      selectedAnnotators.forEach((id) => {
        const annotator = annotators.find((a) => a.id === id);
        const pct = percentages[id] || 0;
        preview.push({
          name: annotator?.username || `Annotator ${id}`,
          count: Math.round((imagesToAssign * pct) / 100),
        });
      });
    } else if (distributionMode === "round_robin") {
      const perAnnotator = Math.floor(
        imagesToAssign / selectedAnnotators.length
      );
      const remainder = imagesToAssign % selectedAnnotators.length;
      selectedAnnotators.forEach((id, i) => {
        const annotator = annotators.find((a) => a.id === id);
        preview.push({
          name: annotator?.username || `Annotator ${id}`,
          count: perAnnotator + (i < remainder ? 1 : 0),
        });
      });
    }

    return preview;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (selectedAnnotators.length === 0) return;

    setIsLoading(true);
    try {
      const allocations = selectedAnnotators.map((id) => ({
        annotator_id: id,
        percentage: percentages[id] || 100 / selectedAnnotators.length,
      }));

      await assignmentsAPI.smartAssign({
        batch_id: batchId,
        distribution_mode: distributionMode,
        annotator_allocations: allocations,
        count_per_annotator: fixedCount,
        image_ids: assignOnlyUnassigned
          ? images.filter((i) => !i.assigned_to).map((i) => i.id)
          : undefined,
      });

      onSuccess();
    } catch (error) {
      console.error("Failed to assign images:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const preview = calculatePreview();
  const totalPreview = preview.reduce((sum, p) => sum + p.count, 0);

  const distributionModes = [
    {
      id: "equal",
      name: "Divide Equally",
      icon: Shuffle,
      description: "Split images evenly among selected annotators",
    },
    {
      id: "fixed_count",
      name: "Fixed Count",
      icon: Hash,
      description: "Give specific number to each annotator",
    },
    {
      id: "percentage",
      name: "By Percentage",
      icon: Percent,
      description: "Assign custom percentage to each",
    },
    {
      id: "round_robin",
      name: "Round Robin",
      icon: RefreshCw,
      description: "Distribute one-by-one in rotation",
    },
    {
      id: "speed_based",
      name: "Speed-Based",
      icon: Zap,
      description: "More work to faster annotators",
    },
  ];

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="p-6 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-slate-800">
                Smart Image Assignment
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {imagesToAssign} images available for assignment
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/80 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-hidden flex flex-col"
        >
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Assignment scope */}
            <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-xl">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={assignOnlyUnassigned}
                  onChange={(e) => setAssignOnlyUnassigned(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded"
                  disabled={isLoadingStats}
                />
                <span className="text-sm font-medium text-slate-700">
                  Only assign unassigned images
                </span>
              </label>
              <span className="text-sm text-slate-500">
                {isLoadingStats ? (
                  <Loader2 className="w-4 h-4 animate-spin inline" />
                ) : (
                  `(${imageStats.unassigned} unassigned / ${imageStats.total} total)`
                )}
              </span>
            </div>

            {/* Distribution Mode */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-3">
                Distribution Algorithm
              </label>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {distributionModes.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setDistributionMode(mode.id)}
                    className={`p-4 rounded-xl border-2 text-left transition-all ${
                      distributionMode === mode.id
                        ? "border-blue-500 bg-blue-50"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <mode.icon
                      className={`w-5 h-5 mb-2 ${
                        distributionMode === mode.id
                          ? "text-blue-600"
                          : "text-slate-400"
                      }`}
                    />
                    <p
                      className={`font-semibold text-sm ${
                        distributionMode === mode.id
                          ? "text-blue-700"
                          : "text-slate-700"
                      }`}
                    >
                      {mode.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {mode.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Fixed count input */}
            {distributionMode === "fixed_count" && (
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Images per annotator
                </label>
                <input
                  type="number"
                  min="1"
                  max={imagesToAssign}
                  value={fixedCount}
                  onChange={(e) => setFixedCount(parseInt(e.target.value) || 1)}
                  className="w-32 px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            {/* Select Annotators */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-3">
                Select Annotators
              </label>
              <div className="grid grid-cols-2 gap-3 max-h-48 overflow-y-auto p-1">
                {annotators.map((annotator) => (
                  <button
                    key={annotator.id}
                    type="button"
                    onClick={() => toggleAnnotator(annotator.id)}
                    className={`p-4 rounded-xl border-2 text-left transition-all flex items-center gap-3 ${
                      selectedAnnotators.includes(annotator.id)
                        ? "border-blue-500 bg-blue-50"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
                        selectedAnnotators.includes(annotator.id)
                          ? "bg-blue-600 text-white"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {annotator.username?.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-slate-800 truncate">
                        {annotator.first_name || annotator.username}
                      </p>
                      <p className="text-xs text-slate-500">
                        @{annotator.username}
                      </p>
                    </div>
                    {selectedAnnotators.includes(annotator.id) && (
                      <CheckCircle className="w-5 h-5 text-blue-600" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Percentage inputs */}
            {distributionMode === "percentage" &&
              selectedAnnotators.length > 0 && (
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-3">
                    Set Percentages
                  </label>
                  <div className="space-y-3">
                    {selectedAnnotators.map((id) => {
                      const annotator = annotators.find((a) => a.id === id);
                      return (
                        <div key={id} className="flex items-center gap-4">
                          <span className="w-32 text-sm font-medium text-slate-700">
                            {annotator?.username}
                          </span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={percentages[id] || 0}
                            onChange={(e) =>
                              updatePercentage(id, e.target.value)
                            }
                            className="w-24 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                          />
                          <span className="text-sm text-slate-500">%</span>
                          <span className="text-sm text-slate-400">
                            ≈{" "}
                            {Math.round(
                              (imagesToAssign * (percentages[id] || 0)) / 100
                            )}{" "}
                            images
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Preview */}
            {selectedAnnotators.length > 0 && (
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
                <h4 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                  <Target className="w-4 h-4" />
                  Assignment Preview
                </h4>
                <div className="space-y-2">
                  {preview.map((p, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="text-slate-600">{p.name}</span>
                      <span className="font-semibold text-slate-800">
                        {p.count} images
                      </span>
                    </div>
                  ))}
                  <div className="border-t border-slate-200 pt-2 mt-2 flex items-center justify-between text-sm font-bold">
                    <span className="text-slate-700">Total</span>
                    <span
                      className={
                        totalPreview === imagesToAssign
                          ? "text-emerald-600"
                          : "text-amber-600"
                      }
                    >
                      {totalPreview} / {imagesToAssign}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="p-6 border-t border-slate-200 bg-slate-50 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 border border-slate-300 rounded-xl hover:bg-white font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isLoading || isLoadingStats || selectedAnnotators.length === 0
              }
              className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-3 rounded-xl font-medium disabled:opacity-50 transition-colors"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  <UserPlus className="w-5 h-5" />
                  Assign Images
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Work Reallocation Modal
function WorkReallocationModal({
  batchId,
  suggestions,
  annotators,
  onClose,
  onSuccess,
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [selectedSuggestion, setSelectedSuggestion] = useState(null);
  const [customCount, setCustomCount] = useState(10);

  const handleReallocate = async (suggestion) => {
    setIsLoading(true);
    try {
      await assignmentsAPI.reallocateWork({
        batch_id: batchId,
        from_annotator_id: suggestion.from_annotator_id,
        to_annotator_id: suggestion.to_annotator_id,
        image_count: suggestion.suggested_count,
        only_pending: true,
      });
      onSuccess();
    } catch (error) {
      console.error("Failed to reallocate work:", error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="p-6 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-100 rounded-xl">
                <RefreshCw className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-800">
                  Load Balancing
                </h2>
                <p className="text-sm text-slate-500">
                  Redistribute work to faster annotators
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/80 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {suggestions.map((suggestion, i) => (
            <div
              key={i}
              className="p-4 bg-slate-50 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700">
                    {suggestion.from_annotator_name}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                  <span className="font-semibold text-slate-700">
                    {suggestion.to_annotator_name}
                  </span>
                </div>
                <span className="text-sm text-amber-600 font-medium">
                  {suggestion.suggested_count} images
                </span>
              </div>
              <p className="text-sm text-slate-500 mb-3">{suggestion.reason}</p>
              <button
                onClick={() => handleReallocate(suggestion)}
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Shuffle className="w-4 h-4" />
                    Transfer {suggestion.suggested_count} Images
                  </>
                )}
              </button>
            </div>
          ))}
        </div>

        <div className="p-6 border-t border-slate-200 bg-slate-50">
          <button
            onClick={onClose}
            className="w-full px-4 py-2 border border-slate-300 rounded-lg hover:bg-white font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// Labels Modal (unchanged but slightly styled)
function LabelsModal({ batch, onClose, onSuccess }) {
  const [labels, setLabels] = useState(batch.class_labels || []);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await batchesAPI.updateLabels(
        batch.id,
        labels.map((l) => ({
          class_id: l.class_id,
          name: l.name,
          color: l.color,
        }))
      );
      onSuccess();
    } catch (error) {
      console.error("Failed to update labels:", error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="p-6 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-800">
            Edit Class Labels
          </h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {labels.map((label, index) => (
              <div
                key={label.id}
                className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl"
              >
                <span className="w-8 text-sm text-slate-500 font-mono">
                  {label.class_id}
                </span>
                <input
                  type="text"
                  value={label.name}
                  onChange={(e) => {
                    const newLabels = [...labels];
                    newLabels[index].name = e.target.value;
                    setLabels(newLabels);
                  }}
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="color"
                  value={label.color}
                  onChange={(e) => {
                    const newLabels = [...labels];
                    newLabels[index].color = e.target.value;
                    setLabels(newLabels);
                  }}
                  className="w-10 h-10 rounded-lg cursor-pointer border-0"
                />
              </div>
            ))}
          </div>

          <div className="flex gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-300 rounded-xl hover:bg-slate-50 font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-medium disabled:opacity-50 transition-colors"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  <Save className="w-5 h-5" />
                  Save Labels
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ProcessingStatusBanner({
  batchId,
  initialStatus,
  initialMessage,
  onComplete,
}) {
  const [status, setStatus] = useState(initialStatus);
  const [progressMessage, setProgressMessage] = useState(initialMessage);
  const [progress, setProgress] = useState({});
  const pollRef = useRef(null);

  useEffect(() => {
    const pollStatus = async () => {
      try {
        const response = await batchesAPI.getDownloadStatus(batchId);
        const data = response.data;

        setStatus(data.status);
        setProgressMessage(data.progress_message);
        setProgress(data.progress || {});

        if (data.status === "ready" || data.status === "completed") {
          clearInterval(pollRef.current);
          onComplete();
        } else if (data.status === "failed") {
          clearInterval(pollRef.current);
        }
      } catch (error) {
        console.error("Failed to poll status:", error);
      }
    };

    pollStatus();
    pollRef.current = setInterval(pollStatus, 2000); // Poll every 2s

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [batchId]);

  const getStageLabel = () => {
    switch (status) {
      case "downloading":
        return "Downloading";
      case "extracting":
        return "Extracting";
      case "splitting_frames":
        return "Splitting Frames";
      case "inferencing":
        return "Running Inference";
      case "processing":
        return "Finalizing";
      default:
        return "Processing";
    }
  };

  const getPercentage = () => {
    if (status === "splitting_frames" && progress.total_frames_to_extract > 0) {
      return Math.round(
        (progress.total_frames_extracted / progress.total_frames_to_extract) *
          100
      );
    }
    if (status === "inferencing" && progress.inference_total > 0) {
      return Math.round(
        (progress.inference_done / progress.inference_total) * 100
      );
    }
    return 0;
  };

  const pct = getPercentage();

  return (
    <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6 animate-pulse">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
          <div>
            <h3 className="font-semibold text-blue-800 flex items-center gap-2">
              {getStageLabel()}
              {pct > 0 && (
                <span className="text-sm font-normal text-blue-600">
                  ({pct}%)
                </span>
              )}
            </h3>
            <p className="text-sm text-blue-600">{progressMessage}</p>
          </div>
        </div>
      </div>
      {(status === "splitting_frames" || status === "inferencing") && (
        <div className="w-full bg-blue-200 rounded-full h-2 mt-2 overflow-hidden">
          <div
            className="bg-blue-600 h-2 rounded-full transition-all duration-500"
            style={{ width: `${pct}%` }}
          ></div>
        </div>
      )}
    </div>
  );
}
