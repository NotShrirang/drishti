import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import {
  batchesAPI,
  usersAPI,
  assignmentsAPI,
  imagesAPI,
  annotationsAPI,
} from "../services/api";
import { AuthImage } from "../hooks/useAuthImage.jsx";
import Plot from "react-plotly.js";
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
  BarChart3,
  PieChart,
  Shield,
  ShieldAlert,
  Scan,
  ShieldAlertIcon,
  UserCog,
  ArrowLeftRight,
  Download,
  FolderDown,
  SkipForward,
  Plus,
  FolderInput,
} from "lucide-react";
import MoveImagesModal from "../components/MoveImagesModal";
import ExportAmount from "../components/ExportAmount";
import { AIMarker, AITag } from "../components/aiadmin/parts";
import { useAIPresence } from "../components/aiadmin/useAIPresence";
import { CreateBatchModal, DownloadProgressModal } from "./Batches";

export default function BatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasAdminAccess, isMLEngineer, isSuperAdmin, user } = useAuthStore();
  // Where the AI admin is in this batch right now, for the markers on the image grid.
  const aiPresence = useAIPresence(id, hasAdminAccess());
  const [batch, setBatch] = useState(null);
  const [images, setImages] = useState([]);
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("images"); // "stats", "images", or "issues"
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showLabelsModal, setShowLabelsModal] = useState(false);
  // Add data to this batch: the window, the job whose progress is open, and the jobs
  // that still run or failed (shown as a strip under the header).
  const [showAddData, setShowAddData] = useState(false);
  const [addJob, setAddJob] = useState(null);
  const [addJobs, setAddJobs] = useState([]);
  const [hiddenAddJobs, setHiddenAddJobs] = useState([]); // failed jobs the admin closed
  const [showReallocationModal, setShowReallocationModal] = useState(false);
  const [showReassignModal, setShowReassignModal] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [imageFilter, setImageFilter] = useState(() => searchParams.get("assignment") || "all");
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get("status") || "all");
  const [annotationCountFilter, setAnnotationCountFilter] = useState(() => searchParams.get("annotation_count") || "all");
  const [classFilter, setClassFilter] = useState(() => {
    const ids = searchParams.get("class_ids");
    return ids ? ids.split(",").map(Number) : [];
  });
  const [annotatorFilter, setAnnotatorFilter] = useState(() => searchParams.get("assigned_to") || "all");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [annotators, setAnnotators] = useState([]); // list of annotators
  const [selectedImages, setSelectedImages] = useState([]); // array of selected image IDs
  const [isDeletingImages, setIsDeletingImages] = useState(false);
  const [showMove, setShowMove] = useState(false); // the "move to another batch" window
  const [moveNote, setMoveNote] = useState(null); // result of the last move
  const [showAssignSelectedDropdown, setShowAssignSelectedDropdown] =
    useState(false);
  const [isAssigningSelected, setIsAssigningSelected] = useState(false);
  const [flaggedImages, setFlaggedImages] = useState([]);
  const [isLoadingFlagged, setIsLoadingFlagged] = useState(false);

  // Validation state
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResults, setValidationResults] = useState(null);
  const [qualityFilter, setQualityFilter] = useState(() => searchParams.get("quality") || "all");

  // Background validation state
  const [isValidatingBackground, setIsValidatingBackground] = useState(false);
  const [validationProgress, setValidationProgress] = useState({
    current: 0,
    total: 0,
    currentImage: "",
    issuesFound: 0,
  });
  const [liveIssues, setLiveIssues] = useState([]);
  const [validationParams, setValidationParams] = useState(null);
  const [validationImageIds, setValidationImageIds] = useState([]);
  const [isResumedValidation, setIsResumedValidation] = useState(false);

  // Server download state
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [folderPath, setFolderPath] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [serverOnly, setServerOnly] = useState(false);
  const [downloadScope, setDownloadScope] = useState("all"); // "all" | "filtered" | "selected"
  // Export only part of the scope: null for all, else { limitCount, pick }.
  const [exportLimit, setExportLimit] = useState(null);
  const downloadPollRef = useRef(null);
  const serverOnlyRef = useRef(false);

  // Annotator QA stats
  const [annotatorQAStats, setAnnotatorQAStats] = useState([]);
  const [isLoadingAnnotatorQA, setIsLoadingAnnotatorQA] = useState(false);

  // Ref to track if validation should be cancelled
  const validationCancelledRef = useRef(false);

  // Restore validation state on mount
  useEffect(() => {
    const savedValidation = localStorage.getItem(`validation_${id}`);
    if (savedValidation) {
      try {
        const validation = JSON.parse(savedValidation);
        const now = Date.now();
        // Only restore if validation started less than 1 hour ago
        if (validation.startTime && now - validation.startTime < 3600000) {
          setValidationProgress(validation.progress);
          setLiveIssues(validation.liveIssues || []);
          setValidationParams(validation.params);
          setValidationImageIds(validation.imageIds || []);
          setIsValidatingBackground(true);
          setIsResumedValidation(true);

          // Resume validation
          resumeValidation(
            validation.imageIds,
            validation.progress.current,
            validation.params,
            validation.liveIssues || [],
          );
        } else {
          // Clear old validation state
          localStorage.removeItem(`validation_${id}`);
        }
      } catch (error) {
        console.error("Failed to restore validation state:", error);
        localStorage.removeItem(`validation_${id}`);
      }
    }
  }, [id]);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [totalImagesCount, setTotalImagesCount] = useState(0);
  const scrollContainerRef = useRef(null);
  // Live paging state for the image grid: last page loaded, whether there is more, whether
  // a load is running, and a counter that changes on every reset.
  const pageLoadRef = useRef({ page: 0, hasNext: false, busy: false, request: 0 });

  useEffect(() => {
    loadBatchData();
    loadAnnotators();
  }, [id]);

  const loadAddJobs = useCallback(async () => {
    if (!hasAdminAccess()) return [];
    try {
      const response = await batchesAPI.getAddDataJobs(id);
      setAddJobs(response.data);
      return response.data;
    } catch (error) {
      return [];
    }
  }, [id]);

  // While an add job runs, look again every 5 seconds. When the last one ends, reload
  // the batch so the new images show up.
  useEffect(() => {
    let timer = null;
    let stopped = false;
    let wasRunning = false;
    const tick = async () => {
      const jobs = await loadAddJobs();
      if (stopped) return;
      const running = jobs.some((job) => job.status !== "failed");
      if (wasRunning && !running) loadBatchData();
      wasRunning = running;
      if (running) timer = setTimeout(tick, 5000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, addJob, loadAddJobs]);

  const loadAnnotators = async () => {
    try {
      const response = await usersAPI.getAll({ role: "data_annotator" });
      setAnnotators(response.data);
    } catch (error) {
      console.error("Failed to load annotators:", error);
    }
  };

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

  const loadFlaggedImages = async () => {
    setIsLoadingFlagged(true);
    try {
      const response = await batchesAPI.getFlaggedImages(id);
      setFlaggedImages(response.data.images || []);
    } catch (error) {
      console.error("Failed to load flagged images:", error);
    } finally {
      setIsLoadingFlagged(false);
    }
  };

  // Load flagged images when Issues tab is selected
  useEffect(() => {
    if (activeTab === "issues") {
      loadFlaggedImages();
    }
  }, [activeTab]);

  // Build filter params for API calls
  const getFilterParams = useCallback(() => {
    const params = {};

    if (statusFilter !== "all") {
      params.status = statusFilter;
    }
    if (imageFilter !== "all") {
      params.assignment = imageFilter; // 'assigned' or 'unassigned'
    }
    if (annotatorFilter !== "all") {
      params.assigned_to = annotatorFilter;
    }
    if (annotationCountFilter !== "all") {
      params.annotation_count = annotationCountFilter;
    }
    if (classFilter.length > 0) {
      params.class_ids = classFilter.join(",");
    }
    if (qualityFilter !== "all") {
      params.quality = qualityFilter;
    }

    return params;
  }, [
    statusFilter,
    imageFilter,
    annotatorFilter,
    annotationCountFilter,
    classFilter,
    qualityFilter,
  ]);

  // Whether any grid filters are active
  const hasActiveFilters = useMemo(() => {
    return (
      statusFilter !== "all" ||
      imageFilter !== "all" ||
      annotatorFilter !== "all" ||
      annotationCountFilter !== "all" ||
      classFilter.length > 0 ||
      qualityFilter !== "all"
    );
  }, [statusFilter, imageFilter, annotatorFilter, annotationCountFilter, classFilter, qualityFilter]);

  // Human-readable summary of active filters
  const activeFilterDescription = useMemo(() => {
    const parts = [];
    if (statusFilter !== "all") parts.push(`status: ${statusFilter}`);
    if (imageFilter !== "all") parts.push(imageFilter);
    if (annotatorFilter !== "all") parts.push("specific annotator");
    if (annotationCountFilter !== "all") parts.push(`annotations: ${annotationCountFilter}`);
    if (classFilter.length > 0) parts.push(`${classFilter.length} class(es)`);
    if (qualityFilter !== "all") parts.push(`quality: ${qualityFilter}`);
    return parts.join(", ");
  }, [statusFilter, imageFilter, annotatorFilter, annotationCountFilter, classFilter, qualityFilter]);

  // Sync filter state → URL search params
  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (imageFilter !== "all") params.set("assignment", imageFilter);
    if (annotatorFilter !== "all") params.set("assigned_to", annotatorFilter);
    if (annotationCountFilter !== "all") params.set("annotation_count", annotationCountFilter);
    if (classFilter.length > 0) params.set("class_ids", classFilter.join(","));
    if (qualityFilter !== "all") params.set("quality", qualityFilter);
    setSearchParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, imageFilter, annotatorFilter, annotationCountFilter, classFilter, qualityFilter]);

  // Build query string for annotate links (carries filters forward)
  const filterQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (imageFilter !== "all") params.set("assignment", imageFilter);
    if (annotatorFilter !== "all") params.set("assigned_to", annotatorFilter);
    if (annotationCountFilter !== "all") params.set("annotation_count", annotationCountFilter);
    if (classFilter.length > 0) params.set("class_ids", classFilter.join(","));
    if (qualityFilter !== "all") params.set("quality", qualityFilter);
    const str = params.toString();
    return str ? `?${str}` : "";
  }, [statusFilter, imageFilter, annotatorFilter, annotationCountFilter, classFilter, qualityFilter]);

  const loadImagesInternal = async (page = 1, reset = false) => {
    // Refs, not state: state read here can be one render old, which let two loads of the
    // same page start together. Only one "next page" load runs at a time, and a reset
    // (filters changed) makes any older answer that arrives later be ignored.
    if (!reset && pageLoadRef.current.busy) return;
    const request = reset ? ++pageLoadRef.current.request : pageLoadRef.current.request;
    pageLoadRef.current.busy = true;

    try {
      if (page === 1) {
        setIsLoading(true);
      } else {
        setIsLoadingMore(true);
      }

      const params = {
        page,
        page_size: 20,
        ...getFilterParams(),
      };

      const response = await batchesAPI.getImages(id, params);
      if (request !== pageLoadRef.current.request) return; // filters changed meanwhile

      pageLoadRef.current.page = page;
      pageLoadRef.current.hasNext = response.data.has_next;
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
      if (request === pageLoadRef.current.request) {
        pageLoadRef.current.busy = false;
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    // Reset pagination and selection when filters change
    setCurrentPage(1);
    setImages([]);
    setSelectedImages([]); // Clear selection when filters change
    loadImagesInternal(1, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    imageFilter,
    statusFilter,
    annotationCountFilter,
    classFilter,
    annotatorFilter,
    qualityFilter,
  ]);

  // Infinite scroll for the image grid. The next page loads only when the grid box is
  // scrolled to within about two rows of its end, or when the loaded images do not fill
  // the box yet. One page at a time.
  const loadMoreIfNearEnd = useCallback(() => {
    const box = scrollContainerRef.current;
    const s = pageLoadRef.current;
    if (!box || s.busy || !s.hasNext) return;
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 400) {
      loadImagesInternal(s.page + 1, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After each page lands, check once more: a tall screen may still have room to fill.
  useEffect(() => {
    if (!isLoadingMore && !isLoading) loadMoreIfNearEnd();
  }, [images.length, isLoadingMore, isLoading, loadMoreIfNearEnd]);

  const getStatusColor = (status) => {
    const colors = {
      inferred: "bg-slate-100 text-slate-600 border-slate-200",
      being_annotated: "bg-amber-50 text-amber-700 border-amber-200",
      annotated: "bg-emerald-50 text-emerald-700 border-emerald-200",
      verified: "bg-violet-50 text-violet-700 border-violet-200",
      skipped: "bg-sky-50 text-sky-700 border-sky-200",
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

  const loadAnnotatorQAStats = async () => {
    setIsLoadingAnnotatorQA(true);
    try {
      const response = await batchesAPI.getAnnotatorQAStats(id);
      setAnnotatorQAStats(response.data.annotator_stats || []);
    } catch (error) {
      console.error("Failed to load annotator QA stats:", error);
    } finally {
      setIsLoadingAnnotatorQA(false);
    }
  };

  // Load annotator QA stats when stats tab is active and there are QA issues
  useEffect(() => {
    if (activeTab === "stats" && stats?.quality_stats?.total_issues > 0) {
      loadAnnotatorQAStats();
    }
  }, [activeTab, stats?.quality_stats?.total_issues]);

  const saveValidationState = (imageIds, progress, params, issues) => {
    const validationState = {
      imageIds,
      progress,
      params,
      liveIssues: issues,
      startTime: Date.now(),
    };
    localStorage.setItem(`validation_${id}`, JSON.stringify(validationState));
  };

  const clearValidationState = () => {
    localStorage.removeItem(`validation_${id}`);
  };

  const resumeValidation = async (
    imageIds,
    startFrom,
    params,
    existingIssues,
  ) => {
    validationCancelledRef.current = false;

    try {
      let currentIssues = [...existingIssues];

      // Continue from where we left off
      for (let i = startFrom; i < imageIds.length; i++) {
        // Check if cancelled
        if (validationCancelledRef.current) {
          console.log("Validation cancelled by user");
          return;
        }

        const imageId = imageIds[i];

        const response = await batchesAPI.validateImageAnnotations(id, {
          image_id: imageId,
          ...params,
        });

        // Check again if cancelled (in case it was cancelled during API call)
        if (validationCancelledRef.current) {
          console.log("Validation cancelled during API call");
          return;
        }

        const newProgress = {
          current: i + 1,
          total: imageIds.length,
          currentImage: response.data.image_filename || "",
          issuesFound:
            currentIssues.length +
            (response.data.annotations_with_issues?.length || 0),
        };

        setValidationProgress(newProgress);

        // Add any new issues to live issues
        if (response.data.annotations_with_issues?.length > 0) {
          currentIssues = [
            ...currentIssues,
            ...response.data.annotations_with_issues,
          ];
          setLiveIssues(currentIssues);
        }

        // Save progress after each image (only if not cancelled)
        if (!validationCancelledRef.current) {
          saveValidationState(imageIds, newProgress, params, currentIssues);
        }
      }

      // Validation complete (only if not cancelled)
      if (!validationCancelledRef.current) {
        clearValidationState();
        setIsResumedValidation(false);
        await loadBatchData();
      }
    } catch (error) {
      console.error("Validation failed:", error);
      // Clear state on error
      clearValidationState();
    } finally {
      setIsValidatingBackground(false);
      setIsResumedValidation(false);
    }
  };

  const handleStartBackgroundValidation = async (params) => {
    setIsValidatingBackground(true);
    setLiveIssues([]);
    setShowValidationModal(false);
    setValidationParams(params);
    setIsResumedValidation(false);

    try {
      // First, fetch ALL image IDs from the batch (not just loaded ones)
      const imageIdsResponse = await batchesAPI.getAllImageIds(id);
      const imageIds = imageIdsResponse.data.image_ids;
      const total = imageIdsResponse.data.total;

      setValidationImageIds(imageIds);

      const initialProgress = {
        current: 0,
        total,
        currentImage: "",
        issuesFound: 0,
      };

      setValidationProgress(initialProgress);

      // Save initial state
      saveValidationState(imageIds, initialProgress, params, []);

      // Start validation
      await resumeValidation(imageIds, 0, params, []);
    } catch (error) {
      console.error("Background validation failed:", error);
      clearValidationState();
      setIsValidatingBackground(false);
    }
  };

  const handleDeleteBatch = async () => {
    setIsDeleting(true);
    try {
      await batchesAPI.delete(id);
      navigate(batch?.project ? `/projects/${batch.project}` : "/projects");
    } catch (error) {
      console.error("Failed to delete batch:", error);
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const handleDeleteImage = async (imageId) => {
    if (
      window.confirm(
        "Move this image to trash? You can restore it later from the Trash page.",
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

  const toggleImageSelection = (imageId) => {
    setSelectedImages((prev) => {
      if (prev.includes(imageId)) {
        return prev.filter((id) => id !== imageId);
      } else {
        return [...prev, imageId];
      }
    });
  };

  const [isSelectingAll, setIsSelectingAll] = useState(false);

  const selectAllImages = async () => {
    setIsSelectingAll(true);
    try {
      // Fetch all filtered image IDs from the server
      const params = getFilterParams();
      const response = await batchesAPI.getAllImageIds(id, params);
      setSelectedImages(response.data.image_ids);
    } catch (error) {
      console.error("Failed to select all images:", error);
      // Fallback to selecting only loaded images
      const allImageIds = images.map((img) => img.id);
      setSelectedImages(allImageIds);
    } finally {
      setIsSelectingAll(false);
    }
  };

  const deselectAllImages = () => {
    setSelectedImages([]);
  };

  const openDownloadModal = () => {
    if (selectedImages.length > 0) {
      setDownloadScope("selected");
    } else if (hasActiveFilters) {
      setDownloadScope("filtered");
    } else {
      setDownloadScope("all");
    }
    setShowDownloadModal(true);
  };

  // The images the export covers, in the shape the export API takes.
  const exportScopeOpts = () => {
    if (downloadScope === "selected") return { imageIds: selectedImages };
    if (downloadScope === "filtered") return { filters: getFilterParams() };
    if (downloadScope === "annotated") return { filters: { status: "annotated" } };
    if (downloadScope === "verified") return { filters: { status: "verified" } };
    return {};
  };

  const handleDeleteSelectedImages = async () => {
    if (selectedImages.length === 0) return;

    if (
      !window.confirm(
        `Move ${selectedImages.length} selected image(s) to trash? You can restore them later from the Trash page.`,
      )
    ) {
      return;
    }

    setIsDeletingImages(true);
    try {
      // Call bulk delete API
      await imagesAPI.bulkDelete({ image_ids: selectedImages });

      // Remove deleted images from local state
      setImages((prev) =>
        prev.filter((img) => !selectedImages.includes(img.id)),
      );

      // Update batch count locally
      setBatch((prev) => ({
        ...prev,
        total_images: prev.total_images - selectedImages.length,
      }));

      // Reload stats
      const statsRes = await batchesAPI.getStats(id);
      setStats(statsRes.data);

      // Clear selection
      setSelectedImages([]);
    } catch (error) {
      console.error("Failed to delete images:", error);
      alert("Failed to delete selected images");
    } finally {
      setIsDeletingImages(false);
    }
  };

  const handleAssignSelectedImages = async (annotatorId) => {
    if (selectedImages.length === 0 || !annotatorId) return;

    setIsAssigningSelected(true);
    try {
      await assignmentsAPI.create({
        batch_id: parseInt(id),
        annotator_id: parseInt(annotatorId),
        image_ids: selectedImages,
      });

      // Update local state to reflect new assignments
      const annotator = annotators.find((a) => a.id === parseInt(annotatorId));
      setImages((prev) =>
        prev.map((img) =>
          selectedImages.includes(img.id)
            ? {
                ...img,
                assigned_to: parseInt(annotatorId),
                assigned_to_name: annotator?.username,
              }
            : img,
        ),
      );

      // Clear selection and close dropdown
      setSelectedImages([]);
      setShowAssignSelectedDropdown(false);

      // Reload stats
      const statsRes = await batchesAPI.getStats(id);
      setStats(statsRes.data);
    } catch (error) {
      console.error("Failed to assign images:", error);
      alert("Failed to assign selected images");
    } finally {
      setIsAssigningSelected(false);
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

  // Images are now filtered server-side, so filteredImages is just the loaded images
  // The total count of filtered images is tracked in totalImagesCount from the API response
  const filteredImages = images;

  // Check if batch is processing (exclude "ready" status)
  const isProcessing =
    batch &&
    [
      "pending",
      "downloading",
      "extracting",
      "splitting_frames",
      "inferencing",
      "processing",
    ].includes(batch.status);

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
      <div className="mb-6 space-y-4">
        {/* Navigation & Title */}
        <div className="flex flex-col gap-2">
          <button
            onClick={() =>
              navigate(batch.project ? `/projects/${batch.project}` : "/projects")
            }
            className="self-start flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors py-1 pl-0 pr-4"
          >
            <ArrowLeft className="w-5 h-5" />
            <span className="font-medium text-sm">
              {batch.project_name || "Projects"}
            </span>
          </button>

          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold text-slate-900 tracking-tight">
                {batch.name}
              </h1>
              <div className="flex items-center gap-2 mt-2 text-sm text-slate-500">
                <span className="flex items-center gap-1.5 bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                  <User className="w-3.5 h-3.5" />
                  {batch.downloaded_by_name}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  {new Date(batch.downloaded_at).toLocaleDateString()}
                </span>
              </div>
            </div>

            {/* Desktop Actions */}
            <div className="hidden md:flex flex-wrap justify-end items-center gap-3">
              <Link
                to={`/annotate/${batch.id}`}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-lg font-medium shadow-sm transition-all hover:shadow-md"
              >
                <Play className="w-4 h-4" />
                Start Annotating
              </Link>

              {hasAdminAccess() && (
                <>
                  <button
                    onClick={() => setShowAssignModal(true)}
                    className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    Assign
                  </button>
                  <button
                    onClick={() => setShowReassignModal(true)}
                    className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                    title="Reassign images between annotators"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    Reassign
                  </button>
                  <button
                    onClick={() => setShowLabelsModal(true)}
                    className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                  >
                    <Tag className="w-4 h-4" />
                    Labels
                  </button>
                  <button
                    onClick={() => setShowAddData(true)}
                    className="flex items-center gap-2 whitespace-nowrap bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                    title="Add more images or videos to this batch"
                  >
                    <Plus className="w-4 h-4" />
                    Add data
                  </button>
                </>
              )}

              {hasAdminAccess() && batch?.task_type !== "classification" && (
                <button
                  onClick={() => setShowValidationModal(true)}
                  className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                  title="Validate Annotations"
                >
                  <ShieldAlertIcon className="w-4 h-4" />
                  Validate
                </button>
              )}

              {hasAdminAccess() && (
                <button
                  onClick={openDownloadModal}
                  className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 px-4 py-2.5 rounded-lg font-medium transition-colors"
                  title="Download to Server"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
              )}

              {hasAdminAccess() && batch.status !== "completed" && (
                <button
                  onClick={handleMarkCompleted}
                  className="p-2.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-200 bg-white"
                  title="Mark Completed"
                >
                  <CheckCircle className="w-5 h-5" />
                </button>
              )}

              {(isMLEngineer() || isSuperAdmin()) && (
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className="p-2.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-red-200 bg-white"
                  title="Delete Batch"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Mobile Actions Grid */}
            <div className="grid grid-cols-2 gap-2 md:hidden mt-2">
              <Link
                to={`/annotate/${batch.id}`}
                className="col-span-2 flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-3 rounded-xl font-medium shadow-sm"
              >
                <Play className="w-5 h-5" />
                Start Annotating
              </Link>

              {hasAdminAccess() && (
                <>
                  <button
                    onClick={() => setShowAssignModal(true)}
                    className="flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-700 px-2 py-3 rounded-xl text-xs font-medium"
                  >
                    <UserPlus className="w-5 h-5 mb-0.5" />
                    Assign
                  </button>
                  <button
                    onClick={() => setShowReassignModal(true)}
                    className="flex flex-col items-center justify-center gap-1 bg-amber-50 text-amber-700 px-2 py-3 rounded-xl text-xs font-medium border border-amber-100"
                  >
                    <ArrowLeftRight className="w-5 h-5 mb-0.5" />
                    Reassign
                  </button>
                  <button
                    onClick={() => setShowLabelsModal(true)}
                    className="flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-700 px-2 py-3 rounded-xl text-xs font-medium"
                  >
                    <Tag className="w-5 h-5 mb-0.5" />
                    Labels
                  </button>
                  <button
                    onClick={() => setShowAddData(true)}
                    className="flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-700 px-2 py-3 rounded-xl text-xs font-medium"
                  >
                    <Plus className="w-5 h-5 mb-0.5" />
                    Add data
                  </button>
                </>
              )}

              {hasAdminAccess() && batch?.task_type !== "classification" && (
                <button
                  onClick={() => setShowValidationModal(true)}
                  className="flex flex-col items-center justify-center gap-1 bg-indigo-50 text-indigo-700 px-2 py-3 rounded-xl text-xs font-medium border border-indigo-100"
                >
                  <ShieldAlertIcon className="w-5 h-5 mb-0.5" />
                  Validate
                </button>
              )}

              {hasAdminAccess() && (
                <button
                  onClick={openDownloadModal}
                  className="flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-700 px-2 py-3 rounded-xl text-xs font-medium"
                >
                  <Download className="w-5 h-5 mb-0.5" />
                  Download
                </button>
              )}

              {hasAdminAccess() && batch.status !== "completed" && (
                <button
                  onClick={handleMarkCompleted}
                  className="flex flex-col items-center justify-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-3 rounded-xl text-xs font-medium border border-emerald-100"
                >
                  <CheckCircle className="w-5 h-5 mb-0.5" />
                  Complete
                </button>
              )}

              {(isMLEngineer() || isSuperAdmin()) && (
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className="flex flex-col items-center justify-center gap-1 bg-red-50 text-red-700 px-2 py-3 rounded-xl text-xs font-medium border border-red-100"
                >
                  <Trash2 className="w-5 h-5 mb-0.5" />
                  Delete
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add data jobs that still run, or that failed */}
      {addJobs.filter((job) => !hiddenAddJobs.includes(job.id)).map((job) => (
        <div
          key={job.id}
          className={`mb-4 px-4 py-3 rounded-xl border flex items-center justify-between gap-3 ${
            job.status === "failed"
              ? "bg-red-50 border-red-200 text-red-800"
              : "bg-blue-50 border-blue-200 text-blue-800"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {job.status === "failed" ? (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
            )}
            <span className="text-sm truncate">
              {job.status === "failed"
                ? `Adding data failed: ${job.error_message || "unknown error"}`
                : `Adding data: ${job.progress_message || "working..."}`}
            </span>
          </div>
          {job.status !== "failed" ? (
            <button
              onClick={() => setAddJob(job)}
              className="text-sm font-medium underline flex-shrink-0"
            >
              View progress
            </button>
          ) : (
            <button
              onClick={() => setHiddenAddJobs((ids) => [...ids, job.id])}
              className="p-1 rounded hover:bg-red-100 flex-shrink-0"
              title="Hide this message"
              aria-label="Hide this message"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}

      {/* Background Validation Progress */}
      {isValidatingBackground && (
        <div className="mb-6 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />
                <span className="font-semibold text-slate-900">
                  Validating Annotations
                </span>
                {isResumedValidation && (
                  <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">
                    Resumed
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-slate-600">
                  {validationProgress.current} / {validationProgress.total}
                </span>
                <button
                  onClick={() => {
                    validationCancelledRef.current = true;
                    setIsValidatingBackground(false);
                    setIsResumedValidation(false);
                    clearValidationState();
                  }}
                  className="text-xs text-red-600 hover:text-red-700 hover:bg-red-50 px-2 py-1 rounded transition-colors"
                  title="Cancel validation"
                >
                  Cancel
                </button>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-200 rounded-full h-2.5 mb-3 overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-300 ease-out"
                style={{
                  width: `${
                    (validationProgress.current / validationProgress.total) *
                    100
                  }%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="truncate">
                {validationProgress.currentImage &&
                  `Processing: ${validationProgress.currentImage}`}
              </span>
              <span className="ml-2 flex-shrink-0">
                {validationProgress.issuesFound > 0 && (
                  <span className="text-amber-600 font-medium">
                    {validationProgress.issuesFound} issue
                    {validationProgress.issuesFound !== 1 ? "s" : ""} found
                  </span>
                )}
              </span>
            </div>

            {/* Live Issues */}
            {liveIssues.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-200">
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Recent Issues:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-32 overflow-y-auto">
                  {liveIssues
                    .slice(-6)
                    .reverse()
                    .map((issue, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 text-xs bg-amber-50 border border-amber-200 rounded px-2 py-1.5"
                      >
                        <AlertTriangle className="w-3 h-3 text-amber-600 flex-shrink-0" />
                        <div className="truncate">
                          <span className="font-medium">
                            {issue.image_filename}
                          </span>
                          <span className="text-slate-600">
                            {" "}
                            • {issue.class_name}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Processing Status Banner */}
      {isProcessing && (
        <ProcessingStatusBanner
          batchId={batch.id}
          initialStatus={batch.status}
          initialMessage={batch.progress_message}
          onComplete={loadBatchData}
        />
      )}

      {/* QA Issues Alert Banner */}
      {stats?.quality_stats && stats.quality_stats.total_issues > 0 && (
        <div className="mb-6 bg-gradient-to-r from-amber-50 to-red-50 border-2 border-amber-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="flex-shrink-0">
              <div className="p-3 bg-amber-500 rounded-xl">
                <ShieldAlert className="w-6 h-6 text-white" />
              </div>
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-bold text-amber-900">
                  Quality Issues Detected
                </h3>
                <span className="px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm font-bold">
                  {stats.quality_stats.total_issues} issues
                </span>
              </div>
              <p className="text-sm text-amber-800 mb-3">
                {stats.quality_stats.issue_rate}% of annotations have quality
                issues. Review and verify these annotations.
              </p>
              <div className="flex flex-wrap gap-3">
                {stats.quality_stats.blurry > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-100 rounded-lg">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <span className="text-sm font-medium text-amber-800">
                      {stats.quality_stats.blurry} Blurry
                    </span>
                  </div>
                )}
                {stats.quality_stats.pixelated > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-orange-100 rounded-lg">
                    <span className="w-2 h-2 rounded-full bg-orange-500" />
                    <span className="text-sm font-medium text-orange-800">
                      {stats.quality_stats.pixelated} Pixelated
                    </span>
                  </div>
                )}
                {stats.quality_stats.small_object > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-red-100 rounded-lg">
                    <span className="w-2 h-2 rounded-full bg-red-500" />
                    <span className="text-sm font-medium text-red-800">
                      {stats.quality_stats.small_object} Small Objects
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stats Section */}
      {stats && (
        <div className="mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            {/* Total Images Card */}
            <div className="bg-white rounded-lg border-2 transition-all duration-200 overflow-hidden border-l-4 border-slate-400">
              <div className="flex items-center p-4">
                <div className="flex-shrink-0">
                  <div className="w-12 h-12 bg-slate-600 rounded-full flex items-center justify-center">
                    <Image className="w-6 h-6 text-white" />
                  </div>
                </div>
                <div className="ml-4 border-l-2 border-slate-200 pl-4 flex-1">
                  <p className="text-2xl font-bold text-slate-900">
                    {stats?.user_counts?.total_images ?? batch.total_images}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {hasAdminAccess() ? "Total" : "Assigned"}
                  </p>
                </div>
              </div>
            </div>

            {/* Status Cards */}
            {[
              {
                key: "inferred",
                label: "Inferred",
                iconBg: "bg-slate-500",
                borderColor: "border-slate-400",
                bgColor: "bg-slate-50",
                icon: Clock,
              },
              {
                key: "being_annotated",
                label: "In Progress",
                iconBg: "bg-amber-500",
                borderColor: "border-amber-400",
                bgColor: "bg-amber-50",
                icon: Play,
              },
              {
                key: "annotated",
                label: "Annotated",
                iconBg: "bg-emerald-500",
                borderColor: "border-emerald-400",
                bgColor: "bg-emerald-50",
                icon: Tag,
              },
              {
                key: "verified",
                label: "Verified",
                iconBg: "bg-violet-500",
                borderColor: "border-violet-400",
                bgColor: "bg-violet-50",
                icon: CheckCircle,
              },
              {
                // Images a reviewer skipped: nothing to annotate in them.
                key: "skipped",
                label: "Skipped",
                iconBg: "bg-sky-500",
                borderColor: "border-sky-400",
                bgColor: "bg-sky-50",
                icon: SkipForward,
              },
            ]
              // The Skipped card shows only when there are skipped images.
              .filter(({ key }) => key !== "skipped" || stats.status_distribution?.skipped > 0)
              .map(
              ({ key, label, iconBg, borderColor, bgColor, icon: Icon }) => (
                <div
                  key={key}
                  className={`flex items-center ${bgColor} rounded-lg border-2 transition-all duration-200 overflow-hidden border-l-4 ${borderColor}`}
                >
                  <div className="flex items-center p-4">
                    <div className="flex-shrink-0">
                      <div
                        className={`w-12 h-12 ${iconBg} rounded-full flex items-center justify-center`}
                      >
                        <Icon className="w-6 h-6 text-white" />
                      </div>
                    </div>
                    <div className="ml-4 border-l-2 border-slate-200 pl-4 flex-1">
                      <p className="text-2xl font-bold text-slate-900">
                        {stats.status_distribution?.[key] || 0}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{label}</p>
                    </div>
                  </div>
                </div>
              ),
            )}
          </div>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="bg-white rounded-t-xl border border-slate-200 shadow-sm">
        <div className="flex border-b border-slate-200">
          <button
            onClick={() => setActiveTab("stats")}
            className={`flex-1 md:flex-none md:px-8 py-4 font-semibold text-sm md:text-base transition-all relative ${
              activeTab === "stats"
                ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <BarChart3 className="w-5 h-5" />
              <span>Stats</span>
            </div>
          </button>
          <button
            onClick={() => setActiveTab("images")}
            className={`flex-1 md:flex-none md:px-8 py-4 font-semibold text-sm md:text-base transition-all relative ${
              activeTab === "images"
                ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <Image className="w-5 h-5" />
              <span>Images</span>
              <span className="hidden md:inline-block ml-1 px-2 py-0.5 bg-slate-200 text-slate-700 rounded-full text-xs">
                {totalImagesCount}
              </span>
            </div>
          </button>
          {stats?.quality_stats?.total_issues > 0 && (
            <button
              onClick={() => setActiveTab("qa-issues")}
              className={`flex-1 md:flex-none md:px-8 py-4 font-semibold text-sm md:text-base transition-all relative ${
                activeTab === "qa-issues"
                  ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <ShieldAlert className="w-5 h-5" />
                <span>QA Issues</span>
                <span className="ml-1 px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-bold">
                  {stats.quality_stats.total_issues}
                </span>
              </div>
            </button>
          )}
          <button
            onClick={() => setActiveTab("issues")}
            className={`flex-1 md:flex-none md:px-8 py-4 font-semibold text-sm md:text-base transition-all relative ${
              activeTab === "issues"
                ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              <span>Issues</span>
              {flaggedImages.length > 0 && (
                <span className="ml-1 px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-bold">
                  {flaggedImages.length}
                </span>
              )}
            </div>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === "stats" && (
        <div className="bg-white rounded-b-xl border-x border-b border-slate-200 shadow-sm p-4 md:p-6">
          {/* Class Distribution Chart */}
          {stats?.class_distribution && (
            <ClassDistributionChart
              classDistribution={stats.class_distribution}
            />
          )}

          {/* Annotator Progress Stats */}
          {(hasAdminAccess() || isMLEngineer()) &&
            stats?.annotator_progress &&
            stats.annotator_progress.length > 0 && (
              <div className="mt-8">
                <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <Users className="w-5 h-5 text-blue-600" />
                  Annotator Progress & Performance
                </h3>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200">
                        <th className="text-left py-3 px-4 font-semibold text-slate-700">
                          Annotator
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Total Assigned
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Annotated
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Verified
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Pending
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Progress
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Avg Time/Frame
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Total Boxes
                        </th>
                        <th className="text-center py-3 px-4 font-semibold text-slate-700">
                          Speed (boxes/s)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.annotator_progress.map((stat) => {
                        const progressPercent =
                          stat.total > 0
                            ? Math.round((stat.completed / stat.total) * 100)
                            : 0;

                        return (
                          <tr
                            key={stat.assigned_to__id}
                            className="border-b border-slate-100 hover:bg-slate-50"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                                  <User className="w-4 h-4 text-blue-600" />
                                </div>
                                <span className="font-medium text-slate-800">
                                  {stat.assigned_to__first_name ||
                                    stat.assigned_to__username}
                                </span>
                              </div>
                            </td>
                            <td className="text-center py-3 px-4 text-slate-600">
                              {stat.total}
                            </td>
                            <td className="text-center py-3 px-4">
                              <span className="text-blue-600 font-medium">
                                {stat.annotated || 0}
                              </span>
                            </td>
                            <td className="text-center py-3 px-4">
                              <span className="text-green-600 font-medium">
                                {stat.verified || 0}
                              </span>
                            </td>
                            <td className="text-center py-3 px-4">
                              <span className="text-amber-600 font-medium">
                                {stat.pending}
                              </span>
                            </td>
                            <td className="text-center py-3 px-4">
                              <div className="flex flex-col items-center gap-1">
                                <div className="w-full max-w-[100px] bg-slate-200 rounded-full h-2 overflow-hidden">
                                  <div
                                    className={`h-full transition-all ${
                                      progressPercent === 100
                                        ? "bg-green-500"
                                        : progressPercent >= 75
                                          ? "bg-blue-500"
                                          : progressPercent >= 50
                                            ? "bg-yellow-500"
                                            : "bg-orange-500"
                                    }`}
                                    style={{ width: `${progressPercent}%` }}
                                  />
                                </div>
                                <span className="text-xs font-medium text-slate-600">
                                  {progressPercent}%
                                </span>
                              </div>
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.speed?.avg_seconds_per_frame > 0 ? (
                                <span className="text-slate-700 font-medium">
                                  {stat.speed.avg_seconds_per_frame}s
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.speed?.total_boxes_created > 0 ? (
                                <span className="text-slate-700">
                                  {stat.speed.total_boxes_created}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.speed?.avg_boxes_per_second > 0 ? (
                                <span className="text-blue-600 font-medium">
                                  {stat.speed.avg_boxes_per_second.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          {/* Annotator QA Stats */}
          {(hasAdminAccess() || isMLEngineer()) &&
            stats?.quality_stats?.total_issues > 0 && (
              <div className="mt-8">
                <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-600" />
                  Annotator QA Performance
                </h3>

                {isLoadingAnnotatorQA ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
                  </div>
                ) : annotatorQAStats.length === 0 ? (
                  <p className="text-slate-500 text-center py-4">
                    No annotator stats available
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-y border-slate-200">
                          <th className="text-left py-3 px-4 font-semibold text-slate-700">
                            Annotator
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            Images
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            Annotations
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            <span className="text-emerald-600">Okay</span>
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            <span className="text-amber-600">Blurry</span>
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            <span className="text-orange-600">Pixelated</span>
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            <span className="text-red-600">Small</span>
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            Total Issues
                          </th>
                          <th className="text-center py-3 px-4 font-semibold text-slate-700">
                            Error Rate
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {annotatorQAStats.map((stat) => (
                          <tr
                            key={stat.annotator_id}
                            className="border-b border-slate-100 hover:bg-slate-50"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 bg-slate-200 rounded-full flex items-center justify-center">
                                  <User className="w-4 h-4 text-slate-600" />
                                </div>
                                <span className="font-medium text-slate-800">
                                  {stat.annotator_name}
                                </span>
                              </div>
                            </td>
                            <td className="text-center py-3 px-4 text-slate-600">
                              {stat.images_count}
                            </td>
                            <td className="text-center py-3 px-4 font-medium text-slate-800">
                              {stat.total_annotations}
                            </td>
                            <td className="text-center py-3 px-4">
                              <span className="text-emerald-600 font-medium">
                                {stat.okay}
                              </span>
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.blurry > 0 ? (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full text-xs font-medium">
                                  {stat.blurry}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.pixelated > 0 ? (
                                <span className="px-2 py-0.5 bg-orange-100 text-orange-700 rounded-full text-xs font-medium">
                                  {stat.pixelated}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.small_object > 0 ? (
                                <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-medium">
                                  {stat.small_object}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              {stat.issues > 0 ? (
                                <span className="font-bold text-red-600">
                                  {stat.issues}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="text-center py-3 px-4">
                              <div
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-bold ${
                                  stat.error_rate === 0
                                    ? "bg-emerald-100 text-emerald-700"
                                    : stat.error_rate < 5
                                      ? "bg-yellow-100 text-yellow-700"
                                      : stat.error_rate < 15
                                        ? "bg-orange-100 text-orange-700"
                                        : "bg-red-100 text-red-700"
                                }`}
                              >
                                {stat.error_rate}%
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      {activeTab === "qa-issues" && (
        <QAIssuesTab batchId={batch.id} onIssueUpdated={loadBatchData} />
      )}

      {activeTab === "issues" && (
        <div className="bg-white rounded-b-xl border-x border-b border-slate-200 shadow-sm p-4 md:p-6">
          <div className="mb-6">
            <h3 className="text-lg font-semibold text-slate-900 mb-2 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              Flagged Annotations
            </h3>
            <p className="text-sm text-slate-600">
              Images that have been flagged by data admins or ML engineers as
              having incorrect annotations.
            </p>
          </div>

          {isLoadingFlagged ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
            </div>
          ) : flaggedImages.length === 0 ? (
            <div className="text-center py-12">
              <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
              <p className="text-lg font-medium text-slate-700 mb-2">
                No Issues Found
              </p>
              <p className="text-sm text-slate-500">
                All annotations look good! No images have been flagged.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {flaggedImages.map((image) => (
                <div key={image.id} className="flex flex-col gap-2">
                  <div className="relative">
                    <Link
                      to={`/annotate/${batch.id}/${image.id}`}
                      className="group relative bg-slate-100 rounded-xl overflow-hidden aspect-square border-2 border-red-300 hover:border-red-500 transition-all shadow-sm hover:shadow-lg block"
                    >
                      <AuthImage
                        imageId={image.id}
                        directUrl={image.image_url}
                        alt={image.filename}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />

                      {/* Hover overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <div className="bg-white/95 backdrop-blur-sm rounded-lg px-3 py-2 flex items-center gap-2 shadow-lg">
                          <Play className="w-4 h-4 text-blue-600" />
                          <span className="text-sm font-medium text-slate-700">
                            Fix Annotation
                          </span>
                        </div>
                      </div>

                      {/* Verification Status Badge */}
                      <div className="absolute top-2 right-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border backdrop-blur-sm ${
                            image.verification_status === "flagged"
                              ? "bg-red-500/90 text-white border-red-600"
                              : "bg-amber-500/90 text-white border-amber-600"
                          }`}
                        >
                          {image.verification_status === "flagged" && (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          {image.verification_status === "rectified" && (
                            <CheckCircle className="w-3 h-3" />
                          )}
                          {image.verification_status.charAt(0).toUpperCase() +
                            image.verification_status.slice(1)}
                        </span>
                      </div>

                      {/* Assigned To Badge */}
                      {image.assigned_to_name && (
                        <div className="absolute bottom-2 left-2">
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-blue-600 text-white">
                            <User className="w-3 h-3" />
                            {image.assigned_to_name}
                          </div>
                        </div>
                      )}
                    </Link>
                  </div>

                  {/* Metadata */}
                  <div className="px-1">
                    <p
                      className="text-slate-800 text-xs truncate font-medium mb-1"
                      title={image.filename}
                    >
                      {image.filename}
                    </p>
                    {image.flag_reason && (
                      <p
                        className="text-[10px] text-red-600 line-clamp-2"
                        title={image.flag_reason}
                      >
                        <strong>Issue:</strong> {image.flag_reason}
                      </p>
                    )}
                    {image.ai_tag === "flagged" ? (
                      <AITag kind="flagged" className="mt-1" />
                    ) : (
                      image.flagged_by_name && (
                        <p className="text-[10px] text-slate-500 mt-1">
                          Flagged by {image.flagged_by_name}
                        </p>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "images" && (
        <div className="bg-white rounded-b-xl border-x border-b border-slate-200 shadow-sm relative z-0">
          <div className="p-4 md:p-6">
            {/* Professional Filters */}
            <div className="mb-6">
              <details className="group md:hidden bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
                <summary className="flex items-center justify-between p-4 cursor-pointer list-none select-none">
                  <div className="flex items-center gap-2 font-medium text-slate-700">
                    <Filter className="w-5 h-5 text-blue-600" />
                    <span>Filters & Sort</span>
                    {(imageFilter !== "all" ||
                      statusFilter !== "all" ||
                      annotationCountFilter !== "all" ||
                      annotatorFilter !== "all" ||
                      qualityFilter !== "all" ||
                      classFilter.length > 0) && (
                      <span className="flex items-center justify-center w-5 h-5 bg-blue-600 text-white rounded-full text-[10px] ml-1">
                        !
                      </span>
                    )}
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="p-4 border-t border-slate-200 space-y-4">
                  {/* Mobile Filter Content */}
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                        Assignment
                      </label>
                      <select
                        value={imageFilter}
                        onChange={(e) => setImageFilter(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">All Images</option>
                        <option value="assigned">Assigned Only</option>
                        <option value="unassigned">Unassigned Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                        Annotator
                      </label>
                      <select
                        value={annotatorFilter}
                        onChange={(e) => setAnnotatorFilter(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">All Annotators</option>
                        {annotators.map((annotator) => (
                          <option key={annotator.id} value={annotator.id}>
                            {annotator.first_name || annotator.username}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                        Status
                      </label>
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">All Statuses</option>
                        <option value="inferred">Inferred</option>
                        <option value="being_annotated">In Progress</option>
                        <option value="annotated">Annotated</option>
                        <option value="verified">Verified</option>
                        <option value="skipped">Skipped</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                        Box Count
                      </label>
                      <select
                        value={annotationCountFilter}
                        onChange={(e) =>
                          setAnnotationCountFilter(e.target.value)
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">All Counts</option>
                        <option value="0">No Boxes (0)</option>
                        <option value="1-5">1-5 Boxes</option>
                        <option value="6-10">6-10 Boxes</option>
                        <option value="11-20">11-20 Boxes</option>
                        <option value="21+">21+ Boxes</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                        Quality
                      </label>
                      <select
                        value={qualityFilter}
                        onChange={(e) => setQualityFilter(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">All Quality</option>
                        <option value="issues">Has Issues ⚠️</option>
                        <option value="okay">No Issues ✓</option>
                      </select>
                    </div>
                    {/* Class Filter */}
                    {batch?.class_labels && batch.class_labels.length > 0 && (
                      <div>
                        <label className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5 block">
                          Class Labels
                        </label>
                        <div className="space-y-2 max-h-40 overflow-y-auto">
                          {batch.class_labels.map((label) => (
                            <label
                              key={label.class_id}
                              className="flex items-center gap-2 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={classFilter.includes(label.class_id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setClassFilter([
                                      ...classFilter,
                                      label.class_id,
                                    ]);
                                  } else {
                                    setClassFilter(
                                      classFilter.filter(
                                        (id) => id !== label.class_id,
                                      ),
                                    );
                                  }
                                }}
                                className="w-4 h-4 text-blue-600 rounded"
                              />
                              <div
                                className="w-3 h-3 rounded"
                                style={{ backgroundColor: label.color }}
                              ></div>
                              <span className="text-sm text-slate-700">
                                {label.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </details>

              {/* Desktop Filters (Hidden on Mobile) */}
              <div className="hidden md:block bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      <Filter className="w-4 h-4 text-blue-600" />
                      Filters
                    </div>
                    <div className="h-4 w-px bg-slate-300"></div>

                    <div className="flex gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Assignment
                        </label>
                        <select
                          value={imageFilter}
                          onChange={(e) => setImageFilter(e.target.value)}
                          className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
                        >
                          <option value="all">All</option>
                          <option value="assigned">Assigned</option>
                          <option value="unassigned">Unassigned</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Annotator
                        </label>
                        <select
                          value={annotatorFilter}
                          onChange={(e) => setAnnotatorFilter(e.target.value)}
                          className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
                        >
                          <option value="all">All</option>
                          {annotators.map((annotator) => (
                            <option key={annotator.id} value={annotator.id}>
                              {annotator.first_name || annotator.username}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Status
                        </label>
                        <select
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value)}
                          className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
                        >
                          <option value="all">All</option>
                          <option value="inferred">Inferred</option>
                          <option value="being_annotated">In Progress</option>
                          <option value="annotated">Annotated</option>
                          <option value="verified">Verified</option>
                          <option value="skipped">Skipped</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Boxes
                        </label>
                        <select
                          value={annotationCountFilter}
                          onChange={(e) =>
                            setAnnotationCountFilter(e.target.value)
                          }
                          className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
                        >
                          <option value="all">All</option>
                          <option value="0">0</option>
                          <option value="1-5">1-5</option>
                          <option value="6-10">6-10</option>
                          <option value="11-20">11-20</option>
                          <option value="21+">21+</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Quality
                        </label>
                        <select
                          value={qualityFilter}
                          onChange={(e) => setQualityFilter(e.target.value)}
                          className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
                        >
                          <option value="all">All</option>
                          <option value="issues">Has Issues ⚠️</option>
                          <option value="okay">No Issues ✓</option>
                        </select>
                      </div>
                    </div>

                    {(imageFilter !== "all" ||
                      statusFilter !== "all" ||
                      annotationCountFilter !== "all" ||
                      annotatorFilter !== "all" ||
                      qualityFilter !== "all" ||
                      classFilter.length > 0) && (
                      <button
                        onClick={() => {
                          setImageFilter("all");
                          setStatusFilter("all");
                          setAnnotationCountFilter("all");
                          setAnnotatorFilter("all");
                          setQualityFilter("all");
                          setClassFilter([]);
                        }}
                        className="text-sm text-red-600 font-medium hover:text-red-700"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="text-sm text-slate-500">
                    Showing{" "}
                    <span className="font-bold text-slate-900">
                      {totalImagesCount}
                    </span>{" "}
                    images
                  </div>
                </div>

                {/* Class Filter Checkboxes */}
                {batch?.class_labels && batch.class_labels.length > 0 && (
                  <div className="flex items-center gap-3 flex-wrap pt-3 border-t border-slate-200">
                    <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                      Class Labels:
                    </span>
                    {batch.class_labels.map((label) => (
                      <label
                        key={label.class_id}
                        className="flex items-center gap-2 cursor-pointer px-3 py-1.5 bg-white border border-slate-300 rounded-lg hover:border-slate-400 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={classFilter.includes(label.class_id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setClassFilter([...classFilter, label.class_id]);
                            } else {
                              setClassFilter(
                                classFilter.filter(
                                  (id) => id !== label.class_id,
                                ),
                              );
                            }
                          }}
                          className="w-4 h-4 text-blue-600 rounded"
                        />
                        <div
                          className="w-3 h-3 rounded"
                          style={{ backgroundColor: label.color }}
                        ></div>
                        <span className="text-sm text-slate-700 font-medium">
                          {label.name}
                        </span>
                        {label.count !== undefined && (
                          <span className="text-xs text-slate-500">
                            ({label.count})
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Active Filter Chips (Desktop/Tablet) */}
              <div className="md:hidden mt-3 flex items-center justify-between">
                <div className="text-xs font-medium text-slate-500">
                  Found {totalImagesCount} images
                </div>
                {(imageFilter !== "all" ||
                  statusFilter !== "all" ||
                  annotationCountFilter !== "all" ||
                  annotatorFilter !== "all" ||
                  qualityFilter !== "all" ||
                  classFilter.length > 0) && (
                  <button
                    onClick={() => {
                      setImageFilter("all");
                      setStatusFilter("all");
                      setAnnotationCountFilter("all");
                      setAnnotatorFilter("all");
                      setQualityFilter("all");
                      setClassFilter([]);
                    }}
                    className="text-xs text-red-500 font-medium"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>

            {/* Selection Toolbar */}
            <div className="flex items-center justify-between mb-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      selectedImages.length === totalImagesCount &&
                      totalImagesCount > 0
                    }
                    disabled={isSelectingAll}
                    onChange={(e) => {
                      if (e.target.checked) {
                        selectAllImages();
                      } else {
                        deselectAllImages();
                      }
                    }}
                    className="w-4 h-4 text-blue-600 rounded disabled:opacity-50"
                  />
                  <span className="text-sm font-medium text-slate-700 flex items-center gap-2">
                    Select All ({totalImagesCount})
                    {isSelectingAll && (
                      <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
                    )}
                  </span>
                </label>
                {selectedImages.length > 0 && (
                  <span className="text-sm text-slate-600">
                    {selectedImages.length} selected
                  </span>
                )}
              </div>

              {selectedImages.length > 0 && (
                <div className="flex items-center gap-2">
                  {/* Assign Selected Dropdown */}
                  {hasAdminAccess() && (
                    <div className="relative">
                      <button
                        onClick={() =>
                          setShowAssignSelectedDropdown(
                            !showAssignSelectedDropdown,
                          )
                        }
                        disabled={isAssigningSelected}
                        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
                      >
                        {isAssigningSelected ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Assigning...
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-4 h-4" />
                            Assign Selected ({selectedImages.length})
                            <ChevronDown className="w-4 h-4" />
                          </>
                        )}
                      </button>

                      {/* Dropdown */}
                      {showAssignSelectedDropdown && (
                        <>
                          {/* Overlay to close on click outside */}
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setShowAssignSelectedDropdown(false)}
                          />
                          <div className="absolute right-0 top-full mt-1 w-80 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-50">
                            {/* Current Assignment Summary */}
                            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50">
                              <p className="text-xs font-semibold text-slate-500 uppercase mb-2">
                                Currently assigned to
                              </p>
                              <div className="flex flex-wrap gap-1">
                                {(() => {
                                  // Group selected images by current assignee
                                  const assignmentCounts = {};
                                  let unassignedCount = 0;

                                  selectedImages.forEach((imgId) => {
                                    const img = images.find(
                                      (i) => i.id === imgId,
                                    );
                                    if (img?.assigned_to_name) {
                                      assignmentCounts[img.assigned_to_name] =
                                        (assignmentCounts[
                                          img.assigned_to_name
                                        ] || 0) + 1;
                                    } else {
                                      unassignedCount++;
                                    }
                                  });

                                  const badges = [];
                                  Object.entries(assignmentCounts).forEach(
                                    ([name, count]) => {
                                      badges.push(
                                        <span
                                          key={name}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full text-xs font-medium"
                                        >
                                          <User className="w-3 h-3" />
                                          {name}: {count}
                                        </span>,
                                      );
                                    },
                                  );

                                  if (unassignedCount > 0) {
                                    badges.push(
                                      <span
                                        key="unassigned"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-200 text-slate-600 rounded-full text-xs font-medium"
                                      >
                                        Unassigned: {unassignedCount}
                                      </span>,
                                    );
                                  }

                                  return badges.length > 0 ? (
                                    badges
                                  ) : (
                                    <span className="text-xs text-slate-500">
                                      None selected
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>

                            <div className="px-3 py-2 border-b border-slate-100">
                              <p className="text-xs font-semibold text-slate-500 uppercase">
                                Reassign to
                              </p>
                            </div>
                            <div className="max-h-60 overflow-y-auto">
                              {annotators.length === 0 ? (
                                <div className="px-3 py-4 text-center text-slate-500 text-sm">
                                  No annotators available
                                </div>
                              ) : (
                                annotators.map((annotator) => {
                                  // Count how many selected images are already assigned to this annotator
                                  const alreadyAssigned = selectedImages.filter(
                                    (imgId) => {
                                      const img = images.find(
                                        (i) => i.id === imgId,
                                      );
                                      return img?.assigned_to === annotator.id;
                                    },
                                  ).length;

                                  return (
                                    <button
                                      key={annotator.id}
                                      onClick={() =>
                                        handleAssignSelectedImages(annotator.id)
                                      }
                                      className="w-full px-3 py-2 text-left hover:bg-blue-50 transition-colors flex items-center gap-3"
                                    >
                                      <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
                                        <User className="w-4 h-4 text-blue-600" />
                                      </div>
                                      <div className="flex-1">
                                        <p className="font-medium text-slate-800">
                                          {annotator.first_name &&
                                          annotator.last_name
                                            ? `${annotator.first_name} ${annotator.last_name}`
                                            : annotator.username}
                                        </p>
                                        <p className="text-xs text-slate-500">
                                          @{annotator.username}
                                        </p>
                                      </div>
                                      {alreadyAssigned > 0 && (
                                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                                          {alreadyAssigned} already
                                        </span>
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                            <div className="px-3 py-2 border-t border-slate-100">
                              <button
                                onClick={() =>
                                  setShowAssignSelectedDropdown(false)
                                }
                                className="w-full text-center text-sm text-slate-500 hover:text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Delete Selected Button */}
                  {hasAdminAccess() && (
                    <button
                      onClick={() => setShowMove(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg font-medium transition-colors whitespace-nowrap"
                    >
                      <FolderInput className="w-4 h-4" />
                      Move ({selectedImages.length})
                    </button>
                  )}
                  <button
                    onClick={handleDeleteSelectedImages}
                    disabled={isDeletingImages}
                    className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
                  >
                    {isDeletingImages ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        Delete ({selectedImages.length})
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Image Grid with Assignment & Status Info */}
            <div
              ref={scrollContainerRef}
              onScroll={loadMoreIfNearEnd}
              className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 max-h-[600px] overflow-y-auto p-1"
            >
              {filteredImages.map((image, index) => (
                <div key={image.id} className="flex flex-col gap-2">
                  <div className="relative">
                    {/* Checkbox - Top Left */}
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

                    <Link
                      // A skipped image is in no work list. It opens in the list of skipped images.
                      to={`/annotate/${batch.id}/${image.id}${image.status === "skipped" ? "?status=skipped" : filterQueryString}`}
                      className={`group relative bg-slate-100 rounded-xl overflow-hidden aspect-square border-2 hover:border-blue-400 transition-all shadow-sm hover:shadow-lg block ${
                        aiPresence[image.id] ? "border-violet-500" : "border-transparent"
                      }`}
                    >
                      <AuthImage
                        imageId={image.id}
                        directUrl={image.image_url}
                        alt={image.filename}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />

                      {/* The AI admin is on this image right now, or it flagged, verified or fixed it. */}
                      <div className="absolute bottom-2 left-2 z-10 flex flex-col items-start gap-1">
                        <AITag kind={image.ai_tag} />
                        <AITag kind={image.ai_status} />
                        <AIMarker slots={aiPresence[image.id]} />
                      </div>

                      {/* Hover overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <div className="bg-white/95 backdrop-blur-sm rounded-lg px-3 py-2 flex items-center gap-2 shadow-lg">
                          <Play className="w-4 h-4 text-blue-600" />
                          <span className="text-sm font-medium text-slate-700">
                            Annotate
                          </span>
                        </div>
                      </div>

                      {/* Status Badge - Top Right */}
                      <div className="absolute top-2 right-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border backdrop-blur-sm bg-white/90 ${getStatusColor(
                            image.status,
                          )}`}
                        >
                          {getStatusIcon(image.status)}
                          {image.status
                            .split("_")
                            .map(
                              (word) =>
                                word.charAt(0).toUpperCase() + word.slice(1),
                            )
                            .join(" ")}
                        </span>
                      </div>

                      {/* Assignment Badge - Bottom Left */}
                      {image.assigned_to && (
                        <div className="absolute bottom-2 left-2">
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-blue-600 text-white">
                            <User className="w-3 h-3" />
                            {image.assigned_to_name}
                          </div>
                        </div>
                      )}

                      {/* Quality Issues Badge - Bottom Right */}
                      {image.quality_issues > 0 && (
                        <div className="absolute bottom-2 right-2">
                          <div
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-amber-500 text-white"
                            title={`${image.quality_issues} quality issue(s)`}
                          >
                            <ShieldAlert className="w-3 h-3" />
                            {image.quality_issues}
                          </div>
                        </div>
                      )}
                    </Link>
                  </div>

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
                      {batch?.task_type === "classification" ? (
                        // Classification: the tile shows the class of the image, not a box count.
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold truncate max-w-[70%] ${
                            image.class_id !== null && image.class_id !== undefined
                              ? "bg-indigo-100 text-indigo-700"
                              : "text-slate-300 italic font-normal"
                          }`}
                        >
                          {image.class_id !== null && image.class_id !== undefined
                            ? batch.class_labels?.find((l) => l.class_id === image.class_id)?.name ??
                              `Class ${image.class_id}`
                            : "No class"}
                        </span>
                      ) : image.annotation_count > 0 ? (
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
                  <p className="text-slate-500 text-lg mb-2">No images found</p>
                  <p className="text-slate-400 text-sm">
                    Try adjusting your filters
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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

      {/* Reassign Images Modal */}
      {showReassignModal && (
        <ReassignImagesModal
          batchId={batch.id}
          onClose={() => setShowReassignModal(false)}
          onSuccess={() => {
            setShowReassignModal(false);
            loadBatchData();
          }}
        />
      )}

      {/* Move the selected images to another batch */}
      {showMove && (
        <MoveImagesModal
          batch={batch}
          imageIds={selectedImages}
          onClose={() => setShowMove(false)}
          onMoved={(result) => {
            setShowMove(false);
            setSelectedImages([]);
            setMoveNote(result);
            // Skipped images stay here, so load the page again instead of guessing.
            loadBatchData();
            loadImagesInternal(1, true);
          }}
        />
      )}
      {moveNote && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-3 bg-slate-900 text-white text-sm rounded-xl shadow-lg max-w-[90vw]"
        >
          <span>
            Moved {moveNote.moved.toLocaleString()} image{moveNote.moved === 1 ? "" : "s"} to{" "}
            {moveNote.created ? "the new batch " : ""}
            <Link to={`/batches/${moveNote.target.id}`} className="underline font-medium">
              {moveNote.target.name}
            </Link>
            .
            {moveNote.skipped > 0 &&
              ` ${moveNote.skipped.toLocaleString()} stayed here, because the other batch already has ${
                moveNote.skipped === 1 ? "an image" : "images"
              } with the same file name.`}
          </span>
          <button
            onClick={() => setMoveNote(null)}
            className="p-1 hover:bg-white/10 rounded"
            aria-label="Close this message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Add data: the same window as "New batch", then the same progress window */}
      {showAddData && (
        <CreateBatchModal
          projectId={batch.project}
          projectName={batch.project_name}
          taskType={batch.task_type}
          addTo={{ id: batch.id, name: batch.name }}
          onClose={() => setShowAddData(false)}
          onSuccess={(job) => {
            setShowAddData(false);
            setAddJob(job);
          }}
        />
      )}
      {addJob && (
        <DownloadProgressModal
          batch={addJob}
          onComplete={() => {
            setAddJob(null);
            loadBatchData();
          }}
          onClose={() => setAddJob(null)}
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
                    Move Batch to Trash
                  </h3>
                  <p className="text-sm text-slate-500">
                    Images can be restored from the Trash page
                  </p>
                </div>
              </div>

              <p className="text-slate-600 mb-4">
                Are you sure you want to move{" "}
                <span className="font-semibold">"{batch.name}"</span> to trash?
                This will move all {batch.total_images} image(s) to trash and
                hide the batch from the list.
              </p>

              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
                <p className="text-sm text-amber-700">
                  <strong>Note:</strong> You can restore images from the Trash
                  page, which will also bring the batch back.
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
                    Moving to Trash...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    Move to Trash
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Annotation Validation Modal */}
      {showValidationModal && (
        <ValidationModal
          batchId={batch.id}
          onClose={() => setShowValidationModal(false)}
          onComplete={(results) => {
            setValidationResults(results);
            loadBatchData();
          }}
          onStartBackground={handleStartBackgroundValidation}
        />
      )}

      {/* Server Download Modal */}
      {showDownloadModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4">
            <div className="p-6">
              <div className="flex items-center gap-4 mb-4">
                <div className="p-3 bg-blue-100 rounded-full">
                  <FolderDown className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-800">
                    Download Batch
                  </h3>
                  <p className="text-sm text-slate-500">
                    Export images and YOLO annotations
                  </p>
                </div>
              </div>

              {!isDownloading && !downloadProgress?.export_stage?.match(/completed|failed/) && (
                <>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Export Name
                  </label>
                  <input
                    type="text"
                    value={folderPath}
                    onChange={(e) => {
                      setFolderPath(e.target.value);
                      setDownloadError("");
                    }}
                    placeholder={batch.name}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm"
                  />
                  {downloadError && (
                    <p className="text-sm text-red-600 mt-1">{downloadError}</p>
                  )}

                  {/* Download scope selection */}
                  <div className="mt-3 space-y-2">
                    <label className="block text-sm font-medium text-slate-700">
                      Export Scope
                    </label>
                    {[
                      { value: "all", label: "All Images", count: batch.total_images, show: true },
                      { value: "annotated", label: "Annotated Images", count: stats?.status_distribution?.annotated || 0, show: true },
                      { value: "verified", label: "Verified Images", count: stats?.status_distribution?.verified || 0, show: true },
                      { value: "filtered", label: "Filtered Images", count: totalImagesCount, show: hasActiveFilters, description: activeFilterDescription },
                      { value: "selected", label: "Selected Images", count: selectedImages.length, show: selectedImages.length > 0 },
                    ].filter(opt => opt.show).map(opt => (
                      <label
                        key={opt.value}
                        className={`flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                          downloadScope === opt.value
                            ? "border-blue-500 bg-blue-50"
                            : "border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="downloadScope"
                          value={opt.value}
                          checked={downloadScope === opt.value}
                          onChange={() => setDownloadScope(opt.value)}
                          className="w-4 h-4 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium text-slate-700">
                            {opt.label}
                          </span>
                          <span className="text-xs text-slate-500 ml-1">
                            ({opt.count})
                          </span>
                          {opt.description && (
                            <p className="text-xs text-slate-400 truncate mt-0.5">
                              {opt.description}
                            </p>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>

                  <ExportAmount
                    batchId={id}
                    scopeKey={`${downloadScope}|${downloadScope === "selected" ? selectedImages.length : ""}|${downloadScope === "filtered" ? JSON.stringify(getFilterParams()) : ""}`}
                    getScopeOpts={exportScopeOpts}
                    onChange={setExportLimit}
                  />

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 mt-3">
                    <p className="text-xs text-slate-500">
                      Saved to <span className="font-mono font-medium">downloads/{folderPath || batch.name}_&lt;timestamp&gt;/</span> with{" "}
                      <span className="font-mono font-medium">images/</span>,{" "}
                      <span className="font-mono font-medium">labels/</span>, and{" "}
                      <span className="font-mono font-medium">classes.txt</span> ({exportLimit?.limitCount ?? {
                        all: batch.total_images,
                        annotated: stats?.status_distribution?.annotated || 0,
                        verified: stats?.status_distribution?.verified || 0,
                        filtered: totalImagesCount,
                        selected: selectedImages.length,
                      }[downloadScope]} images).
                    </p>
                  </div>
                  <label className="flex items-center gap-2 mt-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={serverOnly}
                      onChange={(e) => {
                        setServerOnly(e.target.checked);
                        serverOnlyRef.current = e.target.checked;
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-sm text-slate-700">
                      Save to server only <span className="text-slate-400">(skip local download)</span>
                    </span>
                  </label>
                </>
              )}

              {/* Progress Display */}
              {isDownloading && downloadProgress && downloadProgress.export_stage === "downloading" && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                      <span className="text-sm font-medium text-slate-700">
                        Downloading...
                      </span>
                    </div>
                    <span className="text-sm font-medium text-slate-600">
                      {downloadProgress.export_current} / {downloadProgress.export_total}
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2.5 mb-2 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-300 ease-out"
                      style={{
                        width: `${downloadProgress.export_total > 0 ? (downloadProgress.export_current / downloadProgress.export_total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="truncate">
                      {downloadProgress.export_current_file && `${downloadProgress.export_current_file}`}
                    </span>
                    <span>
                      {downloadProgress.export_total > 0
                        ? Math.round((downloadProgress.export_current / downloadProgress.export_total) * 100)
                        : 0}%
                    </span>
                  </div>
                  {downloadProgress.export_errors > 0 && (
                    <p className="text-xs text-amber-600 mt-2">
                      {downloadProgress.export_errors} error(s) encountered
                    </p>
                  )}
                </div>
              )}

              {/* Zipping stage */}
              {isDownloading && downloadProgress?.export_stage === "zipping" && (
                <div className="flex items-center gap-3 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <Loader2 className="w-5 h-5 text-blue-600 animate-spin flex-shrink-0" />
                  <div>
                    <span className="text-sm font-medium text-blue-800">Creating zip archive...</span>
                    <p className="text-xs text-blue-600 mt-0.5">
                      Packing {downloadProgress.export_current} files. This may take a few minutes for large batches.
                    </p>
                  </div>
                </div>
              )}

              {/* Completed */}
              {downloadProgress?.export_stage === "completed" && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle className="w-5 h-5 text-emerald-600" />
                    <span className="font-semibold text-emerald-800">Download Complete</span>
                  </div>
                  <p className="text-sm text-emerald-700">
                    {downloadProgress.export_current} images saved to{" "}
                    <span className="font-mono text-xs bg-emerald-100 px-1.5 py-0.5 rounded">
                      {downloadProgress.export_folder}
                    </span>
                  </p>
                  {downloadProgress.export_errors > 0 && (
                    <p className="text-sm text-amber-600 mt-1">
                      {downloadProgress.export_errors} image(s) had errors and were skipped.
                    </p>
                  )}
                  {downloadProgress.export_zip_ready && (
                    <button
                      onClick={() => {
                        const downloadUrl = batchesAPI.getDownloadZipUrl(id);
                        window.open(downloadUrl, "_blank");
                      }}
                      className="mt-3 flex items-center gap-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm rounded-lg transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download to Local Machine
                    </button>
                  )}
                </div>
              )}

              {/* Failed */}
              {downloadProgress?.export_stage === "failed" && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertTriangle className="w-5 h-5 text-red-600" />
                    <span className="font-semibold text-red-800">Download Failed</span>
                  </div>
                  <p className="text-sm text-red-700">
                    {downloadProgress.export_error_message || "An unexpected error occurred."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex gap-3 p-4 border-t border-slate-200 bg-slate-50 rounded-b-xl">
              <button
                onClick={() => {
                  if (downloadPollRef.current) {
                    clearInterval(downloadPollRef.current);
                    downloadPollRef.current = null;
                  }
                  setShowDownloadModal(false);
                  setIsDownloading(false);
                  setDownloadProgress(null);
                  setDownloadError("");
                  setServerOnly(false);
                  setDownloadScope("all");
                  serverOnlyRef.current = false;
                }}
                className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors text-slate-700 font-medium"
              >
                {downloadProgress?.export_stage?.match(/completed|failed/) ? "Close" : "Cancel"}
              </button>
              {!isDownloading && !downloadProgress?.export_stage?.match(/completed|failed/) && (
                <button
                  onClick={async () => {
                    setDownloadError("");
                    setIsDownloading(true);
                    try {
                      const downloadLocally = !serverOnlyRef.current;
                      const scopeOpts = { ...exportScopeOpts(), ...(exportLimit || {}) };
                      await batchesAPI.downloadToServer(id, folderPath.trim(), downloadLocally, scopeOpts);
                      // Start polling
                      downloadPollRef.current = setInterval(async () => {
                        try {
                          const res = await batchesAPI.getServerDownloadStatus(id);
                          setDownloadProgress(res.data);
                          if (res.data.export_stage === "completed" || res.data.export_stage === "failed") {
                            clearInterval(downloadPollRef.current);
                            downloadPollRef.current = null;
                            setIsDownloading(false);
                            // Auto-trigger local download if zip is ready
                            if (res.data.export_stage === "completed" && res.data.export_zip_ready) {
                              const downloadUrl = batchesAPI.getDownloadZipUrl(id);
                              window.open(downloadUrl, "_blank");
                            }
                          }
                        } catch (err) {
                          console.error("Failed to poll download status:", err);
                        }
                      }, 1000);
                    } catch (err) {
                      setIsDownloading(false);
                      setDownloadError(
                        err.response?.data?.error || "Failed to start download"
                      );
                    }
                  }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-medium"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Smart Assignment Modal with Distribution Algorithms
function formatDuration(seconds) {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  return `${(seconds / 3600).toFixed(seconds < 36000 ? 1 : 0)} h`;
}

function formatDays(days) {
  if (days < 1) return "under 1 day";
  return `~${days < 10 ? days.toFixed(1) : Math.round(days)} days`;
}

// One line under an annotator's name: speed, recent output and backlog.
function AnnotatorSpeedLine({ s, days }) {
  if (!s) return null;
  const parts = [];
  if (s.seconds_per_image) {
    parts.push(
      <span key="speed" title={s.speed_source === "project" ? "On this project" : "On all projects (too little work on this one)"}>
        {s.seconds_per_image} s/img{s.speed_source === "overall" ? "*" : ""}
      </span>,
    );
  } else {
    parts.push(<span key="speed">no speed yet</span>);
  }
  parts.push(
    <span key="day" title={`${s.done_7d.toLocaleString()} images on ${s.active_days_7d} working day(s) in the last ${days} days`}>
      {s.per_day != null ? `${s.per_day.toLocaleString()}/day` : "idle 7d"}
    </span>,
  );
  if (s.backlog > 0) {
    parts.push(
      <span key="backlog" title="Assigned to them in this batch and not done yet" className="text-amber-600">
        {s.backlog.toLocaleString()} pending here
      </span>,
    );
  }
  return (
    <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-2">
      {parts}
    </p>
  );
}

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
  // Speed, images per day and backlog per annotator id (see workload.py on the server).
  const [speeds, setSpeeds] = useState({});
  const [speedInfo, setSpeedInfo] = useState({ recent_days: 7, default_seconds_per_image: 30 });

  // How many images to assign now: all, a percent, or a number of the available ones.
  // The distribution mode then splits only these.
  const [amountMode, setAmountMode] = useState("all"); // "all" | "percent" | "count"
  const [amountPercent, setAmountPercent] = useState(50);
  const [amountCount, setAmountCount] = useState(1000);

  const imagesAvailable = assignOnlyUnassigned
    ? imageStats.unassigned
    : imageStats.total;
  let imagesToAssign = imagesAvailable;
  if (amountMode === "percent") {
    imagesToAssign = Math.round((imagesAvailable * Math.min(100, Math.max(0, amountPercent))) / 100);
  } else if (amountMode === "count") {
    imagesToAssign = Math.min(imagesAvailable, Math.max(0, amountCount));
  }

  useEffect(() => {
    loadAnnotators();
    loadImageStats();
    assignmentsAPI
      .getAnnotatorSpeeds(batchId)
      .then((res) => {
        setSpeeds(Object.fromEntries(res.data.annotators.map((a) => [a.id, a])));
        setSpeedInfo(res.data);
      })
      .catch((error) => console.error("Failed to load annotator speeds:", error));
  }, []);

  // Images a day used to plan, and what the person already has pending in this batch.
  const rateOf = (id) => Math.max(speeds[id]?.rate_per_day || 0, 0.1);
  const pendingOf = (id) => speeds[id]?.backlog || 0;

  // Estimates for one annotator getting `count` more images (this batch only).
  const estimateFor = (id, count) => {
    const s = speeds[id];
    const spi = s?.seconds_per_image || null;
    const workSeconds = spi ? count * spi : null;
    const days = s ? (pendingOf(id) + count) / rateOf(id) : null;
    return { workSeconds, days, backlog: pendingOf(id), guessed: s?.rate_source !== "recent" };
  };

  // Same as plan_fastest_finish on the server: find the finish day where the new images
  // that fit (rate x day - pending) add up to the total, then hand out the rounding rest
  // to whoever would finish first with one more.
  const planFastestFinish = (ids, total) => {
    const counts = Object.fromEntries(ids.map((id) => [id, 0]));
    if (ids.length === 0 || total <= 0) return counts;
    let lo = 0;
    let hi = Math.max(...ids.map((id) => pendingOf(id) + total)) / Math.min(...ids.map(rateOf));
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      const fit = ids.reduce((sum, id) => sum + Math.max(0, rateOf(id) * mid - pendingOf(id)), 0);
      if (fit >= total) hi = mid;
      else lo = mid;
    }
    ids.forEach((id) => {
      counts[id] = Math.floor(Math.max(0, rateOf(id) * hi - pendingOf(id)));
    });
    let rest = total - ids.reduce((sum, id) => sum + counts[id], 0);
    while (rest > 0) {
      let best = ids[0];
      ids.forEach((id) => {
        if ((pendingOf(id) + counts[id] + 1) / rateOf(id) < (pendingOf(best) + counts[best] + 1) / rateOf(best)) best = id;
      });
      counts[best] += 1;
      rest -= 1;
    }
    return counts;
  };

  const loadImageStats = async () => {
    try {
      setIsLoadingStats(true);
      // Two small requests: the server counts. (This used to download every image of the
      // batch, 100 at a time, which took minutes on a big batch.)
      const [all, unassigned] = await Promise.all([
        batchesAPI.getImages(batchId, { page: 1, page_size: 1 }),
        batchesAPI.getImages(batchId, { page: 1, page_size: 1, assignment: "unassigned" }),
      ]);
      setImageStats({
        unassigned: unassigned.data.total_count,
        total: all.data.total_count,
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

    if (distributionMode === "speed_based") {
      // Everyone finishes this batch at about the same time (same plan as the server).
      const counts = planFastestFinish(selectedAnnotators, imagesToAssign);
      selectedAnnotators.forEach((id) => {
        const annotator = annotators.find((a) => a.id === id);
        preview.push({ id, name: annotator?.username || `Annotator ${id}`, count: counts[id] });
      });
    } else if (distributionMode === "equal") {
      const perAnnotator = Math.floor(
        imagesToAssign / selectedAnnotators.length,
      );
      const remainder = imagesToAssign % selectedAnnotators.length;
      selectedAnnotators.forEach((id, i) => {
        const annotator = annotators.find((a) => a.id === id);
        preview.push({
          id,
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
          id,
          name: annotator?.username || `Annotator ${id}`,
          count,
        });
      });
    } else if (distributionMode === "percentage") {
      selectedAnnotators.forEach((id) => {
        const annotator = annotators.find((a) => a.id === id);
        const pct = percentages[id] || 0;
        preview.push({
          id,
          name: annotator?.username || `Annotator ${id}`,
          count: Math.round((imagesToAssign * pct) / 100),
        });
      });
    } else if (distributionMode === "round_robin") {
      const perAnnotator = Math.floor(
        imagesToAssign / selectedAnnotators.length,
      );
      const remainder = imagesToAssign % selectedAnnotators.length;
      selectedAnnotators.forEach((id, i) => {
        const annotator = annotators.find((a) => a.id === id);
        preview.push({
          id,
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
        assign_only_unassigned: assignOnlyUnassigned,
        ...(imagesToAssign < imagesAvailable ? { total_count: imagesToAssign } : {}),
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
      description: "Everyone finishes this batch at the same time",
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
                {imagesAvailable.toLocaleString()} images available for assignment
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

            {/* How many to assign now */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                How many to assign
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
                  {[
                    ["all", "All"],
                    ["percent", "Percent"],
                    ["count", "Number"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAmountMode(value)}
                      className={`px-4 py-1.5 text-sm rounded-md transition-colors ${
                        amountMode === value
                          ? "bg-white shadow text-blue-700 font-medium"
                          : "text-slate-600 hover:text-slate-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {amountMode === "percent" && (
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={amountPercent}
                      onChange={(e) => setAmountPercent(parseInt(e.target.value, 10))}
                      className="w-40 accent-blue-600"
                    />
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={amountPercent}
                      onChange={(e) => setAmountPercent(parseInt(e.target.value, 10) || 1)}
                      className="w-20 px-2 py-1.5 border border-slate-300 rounded-lg text-sm"
                    />
                    <span className="text-sm text-slate-500">%</span>
                  </div>
                )}
                {amountMode === "count" && (
                  <input
                    type="number"
                    min="1"
                    max={imagesAvailable}
                    value={amountCount}
                    onChange={(e) => setAmountCount(parseInt(e.target.value, 10) || 1)}
                    className="w-32 px-2 py-1.5 border border-slate-300 rounded-lg text-sm"
                  />
                )}
              </div>
              <p className="text-sm text-slate-600 mt-2">
                <span className="font-semibold text-slate-800">{imagesToAssign.toLocaleString()}</span> of{" "}
                {imagesAvailable.toLocaleString()} images will be assigned
                {amountMode !== "all" && ", taken in import order so each person gets neighbouring images"}. The
                method below splits these.
              </p>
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
              <div className="grid grid-cols-2 gap-3 max-h-72 overflow-y-auto p-1">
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
                      <AnnotatorSpeedLine s={speeds[annotator.id]} days={speedInfo.recent_days} />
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
                              (imagesToAssign * (percentages[id] || 0)) / 100,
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
                  <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 text-xs text-slate-400">
                    <span>Annotator</span>
                    <span className="text-right w-24">New images</span>
                    <span className="text-right w-24">Work time</span>
                    <span className="text-right w-36">Done with this batch in</span>
                  </div>
                  {preview.map((p, i) => {
                    const est = estimateFor(p.id, p.count);
                    return (
                      <div
                        key={i}
                        className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 items-center text-sm"
                      >
                        <span className="text-slate-600 truncate">{p.name}</span>
                        <span className="font-semibold text-slate-800 text-right w-24">
                          {p.count.toLocaleString()}
                        </span>
                        <span className="text-slate-700 text-right w-24">
                          {est.workSeconds != null ? formatDuration(est.workSeconds) : "–"}
                        </span>
                        <span
                          className="text-slate-700 text-right w-36"
                          title={`${est.backlog.toLocaleString()} images already pending in this batch${
                            est.guessed ? ". No work in the last days, so this uses their speed over the team's usual hours a day." : ""
                          }`}
                        >
                          {est.days != null ? `${formatDays(est.days)}${est.guessed ? "*" : ""}` : "–"}
                        </span>
                      </div>
                    );
                  })}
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
                  {(() => {
                    const known = preview
                      .filter((p) => p.count > 0)
                      .map((p) => estimateFor(p.id, p.count).days)
                      .filter((d) => d != null);
                    if (known.length === 0) return null;
                    return (
                      <p className="text-xs text-slate-500 pt-1">
                        Everyone is done in about{" "}
                        <span className="font-semibold text-slate-700">{formatDays(Math.max(...known))}</span>{" "}
                        (the slowest person sets the pace). Work time uses each person's recorded seconds per
                        image. "Done with this batch in" uses their images per working day over the last{" "}
                        {speedInfo.recent_days} days, and counts the images already pending for them in this
                        batch. Other batches are not counted.
                        {distributionMode !== "speed_based" && " Speed-Based splits so everyone finishes at the same time."}
                      </p>
                    );
                  })()}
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
                isLoading || isLoadingStats || selectedAnnotators.length === 0 || imagesToAssign === 0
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

// Reassign Images Modal - User-friendly interface for reassigning images between annotators
function ReassignImagesModal({ batchId, onClose, onSuccess }) {
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);
  const [summary, setSummary] = useState(null);
  const [allAnnotators, setAllAnnotators] = useState([]); // All available data annotators
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Form state
  const [fromAnnotator, setFromAnnotator] = useState("");
  const [imageCount, setImageCount] = useState(10);
  const [mode, setMode] = useState("single"); // 'single' or 'distribute'
  const [toAnnotator, setToAnnotator] = useState("");
  const [targetAnnotators, setTargetAnnotators] = useState([]);
  const [distributionMethod, setDistributionMethod] = useState("equal");
  const [percentages, setPercentages] = useState({});
  const [onlyPending, setOnlyPending] = useState(true);

  useEffect(() => {
    loadSummary();
    loadAllAnnotators();
  }, [batchId]);

  const loadSummary = async () => {
    try {
      setIsLoadingSummary(true);
      const response = await assignmentsAPI.getBatchAnnotatorSummary(batchId);
      setSummary(response.data);
    } catch (error) {
      console.error("Failed to load summary:", error);
      setError("Failed to load annotator data");
    } finally {
      setIsLoadingSummary(false);
    }
  };

  const loadAllAnnotators = async () => {
    try {
      const response = await usersAPI.getAll({ role: "data_annotator" });
      setAllAnnotators(response.data);
    } catch (error) {
      console.error("Failed to load annotators:", error);
    }
  };

  // Get available images count from selected source annotator
  const selectedSourceAnnotator = summary?.annotators?.find(
    (a) => a.id === parseInt(fromAnnotator),
  );
  const availableImages = onlyPending
    ? selectedSourceAnnotator?.pending || 0
    : selectedSourceAnnotator?.total_assigned || 0;

  // Filter out the source annotator from target options
  const availableTargets = allAnnotators.filter(
    (a) => a.id !== parseInt(fromAnnotator),
  );

  // Toggle annotator selection for distribution
  const toggleTargetAnnotator = (annotatorId) => {
    if (targetAnnotators.includes(annotatorId)) {
      setTargetAnnotators(targetAnnotators.filter((id) => id !== annotatorId));
      const newPercentages = { ...percentages };
      delete newPercentages[annotatorId];
      setPercentages(newPercentages);
    } else {
      setTargetAnnotators([...targetAnnotators, annotatorId]);
      // Set default equal percentage
      const newCount = targetAnnotators.length + 1;
      const equalPct = Math.floor(100 / newCount);
      const newPercentages = {};
      [...targetAnnotators, annotatorId].forEach((id) => {
        newPercentages[id] = equalPct;
      });
      setPercentages(newPercentages);
    }
  };

  // Calculate preview based on mode and selection
  const getPreview = () => {
    const count = Math.min(imageCount, availableImages);
    if (mode === "single") {
      const target = availableTargets.find(
        (a) => a.id === parseInt(toAnnotator),
      );
      if (!target) return [];
      return [{ name: target.full_name || target.username, count }];
    } else {
      if (targetAnnotators.length === 0) return [];
      if (distributionMethod === "equal") {
        const perPerson = Math.floor(count / targetAnnotators.length);
        const remainder = count % targetAnnotators.length;
        return targetAnnotators.map((id, i) => {
          const annotator = allAnnotators.find((a) => a.id === id);
          return {
            name: annotator?.full_name || annotator?.username,
            count: perPerson + (i < remainder ? 1 : 0),
          };
        });
      } else {
        let remaining = count;
        const results = targetAnnotators.map((id, i) => {
          const annotator = allAnnotators.find((a) => a.id === id);
          const pct = percentages[id] || 0;
          let assignCount = Math.floor((count * pct) / 100);
          if (i === targetAnnotators.length - 1) {
            assignCount = remaining;
          }
          remaining -= assignCount;
          return {
            name: annotator?.full_name || annotator?.username,
            count: Math.max(0, assignCount),
          };
        });
        return results;
      }
    }
  };

  const preview = getPreview();
  const totalPreview = preview.reduce((sum, p) => sum + p.count, 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMessage("");
    setIsLoading(true);

    try {
      const requestData = {
        batch_id: batchId,
        from_annotator_id: parseInt(fromAnnotator),
        image_count: Math.min(imageCount, availableImages),
        mode,
        only_pending: onlyPending,
      };

      if (mode === "single") {
        requestData.to_annotator_id = parseInt(toAnnotator);
      } else {
        requestData.target_annotators = targetAnnotators.map((id) => ({
          annotator_id: id,
          percentage:
            percentages[id] || Math.floor(100 / targetAnnotators.length),
        }));
        requestData.distribution_method = distributionMethod;
      }

      const response = await assignmentsAPI.reassignImages(requestData);

      if (response.data.success) {
        setSuccessMessage(
          `Successfully reassigned ${response.data.total_reassigned} images!`,
        );
        // Reload summary to reflect changes
        await loadSummary();
        // Clear form
        setFromAnnotator("");
        setToAnnotator("");
        setTargetAnnotators([]);
        setImageCount(10);

        // Auto-close after delay
        setTimeout(() => {
          onSuccess();
        }, 1500);
      }
    } catch (error) {
      console.error("Failed to reassign images:", error);
      setError(
        error.response?.data?.error ||
          "Failed to reassign images. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const canSubmit =
    fromAnnotator &&
    availableImages > 0 &&
    imageCount > 0 &&
    (mode === "single" ? toAnnotator : targetAnnotators.length >= 2);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-slate-200 bg-gradient-to-r from-amber-50 to-orange-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-600 rounded-xl">
                <ArrowLeftRight className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-800">
                  Reassign Images
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Transfer images from one annotator to others
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/80 rounded-lg transition-colors"
            >
              <X className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {isLoadingSummary ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-amber-600 mb-4" />
              <p className="text-slate-500">Loading annotator data...</p>
            </div>
          ) : summary?.annotators?.length === 0 ? (
            <div className="text-center py-12">
              <Users className="w-16 h-16 text-slate-300 mx-auto mb-4" />
              <p className="text-slate-500 text-lg mb-2">
                No assigned images yet
              </p>
              <p className="text-slate-400 text-sm">
                Assign images to annotators first before reassigning
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {error && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <p className="text-red-700">{error}</p>
                </div>
              )}

              {successMessage && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                  <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <p className="text-emerald-700">{successMessage}</p>
                </div>
              )}

              {/* Current Assignments Overview */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
                <h3 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  Current Assignments
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {summary.annotators.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between p-3 bg-white rounded-lg border border-slate-100"
                    >
                      <div>
                        <p className="font-medium text-slate-800">
                          {a.full_name || a.username}
                        </p>
                        <p className="text-xs text-slate-500">@{a.username}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-slate-700">
                          {a.total_assigned} images
                        </p>
                        <p className="text-xs text-slate-500">
                          <span className="text-amber-600">
                            {a.pending} pending
                          </span>
                          {" · "}
                          <span className="text-emerald-600">
                            {a.completed} done
                          </span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                {summary.unassigned_count > 0 && (
                  <p className="mt-3 text-sm text-slate-500">
                    + {summary.unassigned_count} unassigned images
                  </p>
                )}
              </div>

              {/* Step 1: Select Source Annotator */}
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  1. Select source annotator (take images from)
                </label>
                <select
                  value={fromAnnotator}
                  onChange={(e) => {
                    setFromAnnotator(e.target.value);
                    setToAnnotator("");
                    setTargetAnnotators([]);
                  }}
                  className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                >
                  <option value="">Select annotator...</option>
                  {summary.annotators.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.full_name || a.username} - {a.pending} pending /{" "}
                      {a.total_assigned} total
                    </option>
                  ))}
                </select>
              </div>

              {fromAnnotator && (
                <>
                  {/* Step 2: How many images */}
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-2">
                      2. How many images to reassign?
                    </label>
                    <div className="flex items-center gap-4">
                      <input
                        type="range"
                        min={1}
                        max={Math.max(1, availableImages)}
                        value={Math.min(imageCount, availableImages)}
                        onChange={(e) =>
                          setImageCount(parseInt(e.target.value))
                        }
                        className="flex-1 accent-amber-600"
                      />
                      <input
                        type="number"
                        min={1}
                        max={availableImages}
                        value={Math.min(imageCount, availableImages)}
                        onChange={(e) =>
                          setImageCount(
                            Math.min(
                              parseInt(e.target.value) || 1,
                              availableImages,
                            ),
                          )
                        }
                        className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-center focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <label className="flex items-center gap-2 text-sm text-slate-600">
                        <input
                          type="checkbox"
                          checked={onlyPending}
                          onChange={(e) => setOnlyPending(e.target.checked)}
                          className="w-4 h-4 text-amber-600 rounded"
                        />
                        Only pending images (not yet annotated)
                      </label>
                      <span className="text-sm text-slate-500">
                        {availableImages} available
                      </span>
                    </div>
                  </div>

                  {/* Step 3: Choose mode */}
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-2">
                      3. Reassign to...
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setMode("single")}
                        className={`p-4 rounded-xl border-2 transition-all text-left ${
                          mode === "single"
                            ? "border-amber-500 bg-amber-50"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <User
                          className={`w-6 h-6 mb-2 ${
                            mode === "single"
                              ? "text-amber-600"
                              : "text-slate-400"
                          }`}
                        />
                        <p
                          className={`font-semibold ${
                            mode === "single"
                              ? "text-amber-800"
                              : "text-slate-700"
                          }`}
                        >
                          Single Annotator
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Transfer all to one person
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode("distribute")}
                        className={`p-4 rounded-xl border-2 transition-all text-left ${
                          mode === "distribute"
                            ? "border-amber-500 bg-amber-50"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <Users
                          className={`w-6 h-6 mb-2 ${
                            mode === "distribute"
                              ? "text-amber-600"
                              : "text-slate-400"
                          }`}
                        />
                        <p
                          className={`font-semibold ${
                            mode === "distribute"
                              ? "text-amber-800"
                              : "text-slate-700"
                          }`}
                        >
                          Multiple Annotators
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Split among several people
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Step 4: Select target(s) */}
                  {mode === "single" ? (
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">
                        4. Select target annotator
                      </label>
                      <select
                        value={toAnnotator}
                        onChange={(e) => setToAnnotator(e.target.value)}
                        className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                      >
                        <option value="">Select annotator...</option>
                        {availableTargets.map((a) => {
                          const summaryInfo = summary?.annotators?.find(
                            (s) => s.id === a.id,
                          );
                          const displayText =
                            a.first_name && a.last_name
                              ? `${a.first_name} ${a.last_name}`
                              : a.username;
                          const assignInfo = summaryInfo
                            ? ` (currently ${summaryInfo.total_assigned} images)`
                            : "";
                          return (
                            <option key={a.id} value={a.id}>
                              {displayText}
                              {assignInfo}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">
                        4. Select target annotators (at least 2)
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                        {availableTargets.map((a) => {
                          const summaryInfo = summary?.annotators?.find(
                            (s) => s.id === a.id,
                          );
                          const displayName =
                            a.first_name && a.last_name
                              ? `${a.first_name} ${a.last_name}`
                              : a.username;

                          return (
                            <label
                              key={a.id}
                              className={`flex items-center gap-3 p-3 rounded-lg border-2 cursor-pointer transition-all ${
                                targetAnnotators.includes(a.id)
                                  ? "border-amber-500 bg-amber-50"
                                  : "border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={targetAnnotators.includes(a.id)}
                                onChange={() => toggleTargetAnnotator(a.id)}
                                className="w-5 h-5 text-amber-600 rounded"
                              />
                              <div className="flex-1">
                                <p className="font-medium text-slate-800">
                                  {displayName}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {summaryInfo
                                    ? `${summaryInfo.total_assigned} images assigned`
                                    : "No images assigned yet"}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      {targetAnnotators.length >= 2 && (
                        <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
                          <label className="block text-sm font-semibold text-slate-700 mb-3">
                            Distribution method
                          </label>
                          <div className="flex gap-4 mb-4">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="distMethod"
                                value="equal"
                                checked={distributionMethod === "equal"}
                                onChange={() => setDistributionMethod("equal")}
                                className="w-4 h-4 text-amber-600"
                              />
                              <span className="text-sm text-slate-700">
                                Equal split
                              </span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="distMethod"
                                value="percentage"
                                checked={distributionMethod === "percentage"}
                                onChange={() =>
                                  setDistributionMethod("percentage")
                                }
                                className="w-4 h-4 text-amber-600"
                              />
                              <span className="text-sm text-slate-700">
                                Custom percentages
                              </span>
                            </label>
                          </div>

                          {distributionMethod === "percentage" && (
                            <div className="space-y-2">
                              {targetAnnotators.map((id) => {
                                const annotator = allAnnotators.find(
                                  (a) => a.id === id,
                                );
                                return (
                                  <div
                                    key={id}
                                    className="flex items-center gap-3"
                                  >
                                    <span className="text-sm text-slate-700 flex-1">
                                      {annotator?.full_name ||
                                        annotator?.username}
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      value={percentages[id] || 0}
                                      onChange={(e) =>
                                        setPercentages({
                                          ...percentages,
                                          [id]: parseInt(e.target.value) || 0,
                                        })
                                      }
                                      className="w-20 px-3 py-1 border border-slate-300 rounded-lg text-center"
                                    />
                                    <span className="text-sm text-slate-500">
                                      %
                                    </span>
                                  </div>
                                );
                              })}
                              <p className="text-xs text-slate-500 mt-2">
                                Total:{" "}
                                {Object.values(percentages).reduce(
                                  (a, b) => a + b,
                                  0,
                                )}
                                %
                                {Object.values(percentages).reduce(
                                  (a, b) => a + b,
                                  0,
                                ) !== 100 && (
                                  <span className="text-amber-600 ml-2">
                                    (should be 100%)
                                  </span>
                                )}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Preview */}
                  {preview.length > 0 && (
                    <div className="bg-amber-50 rounded-xl p-4 border border-amber-200">
                      <h4 className="font-semibold text-amber-800 mb-3 flex items-center gap-2">
                        <Target className="w-4 h-4" />
                        Preview
                      </h4>
                      <div className="space-y-2">
                        {preview.map((p, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between text-sm"
                          >
                            <span className="text-amber-700">{p.name}</span>
                            <span className="font-semibold text-amber-900">
                              {p.count} images
                            </span>
                          </div>
                        ))}
                        <div className="border-t border-amber-200 pt-2 mt-2 flex items-center justify-between text-sm font-bold">
                          <span className="text-amber-800">Total</span>
                          <span className="text-amber-900">
                            {totalPreview} images
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-slate-200 bg-slate-50 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-3 border border-slate-300 rounded-xl hover:bg-white font-medium transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={isLoading || !canSubmit}
            className="flex-1 flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-4 py-3 rounded-xl font-medium disabled:opacity-50 transition-colors"
          >
            {isLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <ArrowLeftRight className="w-5 h-5" />
                Reassign Images
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// Improved Labels Modal
function LabelsModal({ batch, onClose, onSuccess }) {
  // Copy each label, so typing here does not change the batch object.
  const [labels, setLabels] = useState(
    (batch.class_labels || []).map((l) => ({ ...l })),
  );
  const [isLoading, setIsLoading] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#ef4444");

  const newClassColors = [
    "#ef4444",
    "#3b82f6",
    "#22c55e",
    "#f59e0b",
    "#a855f7",
    "#06b6d4",
    "#ec4899",
    "#84cc16",
  ];

  // New classes take the next free class ID. Existing IDs never change,
  // because saved annotations and YOLO exports use them.
  const addLabel = () => {
    const name = newName.trim();
    if (!name) return;
    const nextId = labels.length
      ? Math.max(...labels.map((l) => l.class_id)) + 1
      : 0;
    setLabels([
      ...labels,
      { class_id: nextId, name, color: newColor, count: 0, isNew: true },
    ]);
    setNewName("");
    setNewColor(newClassColors[(labels.length + 1) % newClassColors.length]);
  };

  const removeNewLabel = (index) => {
    setLabels(labels.filter((_, i) => i !== index));
  };

  const hasEmptyName = labels.some((l) => !l.name.trim());

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (hasEmptyName) return;
    setIsLoading(true);
    try {
      await batchesAPI.updateLabels(
        batch.id,
        labels.map((l) => ({
          class_id: l.class_id,
          name: l.name,
          color: l.color,
        })),
      );
      onSuccess();
    } catch (error) {
      console.error("Failed to update labels:", error);
      alert(
        error.response?.data?.error ||
          "Failed to update labels. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-slate-200 bg-gradient-to-r from-violet-50 to-blue-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-violet-600 rounded-xl">
                <Tag className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-800">
                  Edit Class Labels
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  {labels.length} label{labels.length !== 1 ? "s" : ""} defined
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/80 rounded-lg transition-colors"
            >
              <X className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        </div>

        {/* Content */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto p-6">
            {labels.length === 0 ? (
              <div className="text-center py-12">
                <Tag className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                <p className="text-slate-500 text-lg">
                  No class labels defined
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {labels.map((label, index) => (
                  <div
                    key={label.class_id}
                    className="flex items-center gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200 hover:border-slate-300 transition-all"
                  >
                    {/* Class ID Badge */}
                    <div className="flex-shrink-0">
                      <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-white border-2 border-slate-300 font-bold text-slate-700">
                        {label.class_id}
                      </div>
                    </div>

                    {/* Color Picker */}
                    <div className="flex-shrink-0">
                      <label className="block text-xs text-slate-500 mb-1.5 font-medium">
                        Color
                      </label>
                      <div className="relative">
                        <input
                          type="color"
                          value={label.color}
                          onChange={(e) => {
                            const newLabels = [...labels];
                            newLabels[index].color = e.target.value;
                            setLabels(newLabels);
                          }}
                          className="w-14 h-14 rounded-lg cursor-pointer border-2 border-slate-300 shadow-sm hover:shadow-md transition-shadow"
                        />
                      </div>
                    </div>

                    {/* Label Name */}
                    <div className="flex-1 min-w-0">
                      <label className="block text-xs text-slate-500 mb-1.5 font-medium">
                        Label Name
                      </label>
                      <input
                        type="text"
                        value={label.name}
                        onChange={(e) => {
                          const newLabels = [...labels];
                          newLabels[index].name = e.target.value;
                          setLabels(newLabels);
                        }}
                        className="w-full px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-violet-500 focus:border-violet-500 transition-all bg-white"
                        placeholder="Enter label name..."
                      />
                    </div>

                    {/* Box count, or a remove button for a class not saved yet */}
                    {label.isNew ? (
                      <button
                        type="button"
                        onClick={() => removeNewLabel(index)}
                        className="flex-shrink-0 p-2.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Remove this new class"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    ) : (
                      <div className="flex-shrink-0 text-right">
                        <div className="text-xs text-slate-500 mb-1">Boxes</div>
                        <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-700">
                          {label.count || 0}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add a new class */}
            <div className="mt-4 p-4 rounded-xl border-2 border-dashed border-slate-300">
              <label className="block text-xs text-slate-500 mb-2 font-medium">
                Add a class
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="w-11 h-11 flex-shrink-0 rounded-lg cursor-pointer border-2 border-slate-300"
                />
                <input
                  type="text"
                  value={newName}
                  maxLength={100}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter adds the class. It must not submit the whole form.
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addLabel();
                    }
                  }}
                  className="flex-1 min-w-0 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-violet-500 focus:border-violet-500 bg-white"
                  placeholder="New class name..."
                />
                <button
                  type="button"
                  onClick={addLabel}
                  disabled={!newName.trim()}
                  className="flex-shrink-0 px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="p-6 border-t border-slate-200 bg-slate-50 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 border-2 border-slate-300 rounded-xl hover:bg-white font-medium text-slate-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading || labels.length === 0 || hasEmptyName}
              className="flex-1 flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-700 text-white px-4 py-3 rounded-xl font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm hover:shadow-md"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="w-5 h-5" />
                  Save Changes
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Class Distribution Chart Component - Histogram with Percentages
function ClassDistributionChart({ classDistribution }) {
  if (!classDistribution || classDistribution.length === 0) {
    return (
      <div className="text-center py-12">
        <BarChart3 className="w-16 h-16 text-slate-300 mx-auto mb-4" />
        <p className="text-slate-500 text-lg">
          No class distribution data available
        </p>
        <p className="text-slate-400 text-sm mt-2">
          Start annotating images to see statistics
        </p>
      </div>
    );
  }

  // Calculate totals
  const totalInstances = classDistribution.reduce(
    (sum, cls) => sum + cls.instance_count,
    0,
  );

  // Sort by instance count descending
  const sortedDistribution = [...classDistribution].sort(
    (a, b) => b.instance_count - a.instance_count,
  );

  // Prepare data for Plotly
  const classNames = sortedDistribution.map((cls) => cls.class_name);
  const instanceCounts = sortedDistribution.map((cls) => cls.instance_count);
  const percentages = sortedDistribution.map((cls) =>
    totalInstances > 0
      ? ((cls.instance_count / totalInstances) * 100).toFixed(1)
      : 0,
  );
  const colors = sortedDistribution.map((cls) => cls.color);

  // Create hover text with detailed information
  const hoverText = sortedDistribution.map(
    (cls, idx) =>
      `<b>${cls.class_name}</b><br>` +
      `Instances: ${cls.instance_count.toLocaleString()}<br>` +
      `Percentage: ${percentages[idx]}%<br>` +
      `Images: ${cls.image_count.toLocaleString()}<br>` +
      `Avg per image: ${(cls.instance_count / cls.image_count).toFixed(1)}`,
  );

  const plotData = [
    {
      type: "bar",
      x: classNames,
      y: instanceCounts,
      text: percentages.map((p) => `${p}%`),
      textposition: "outside",
      textfont: {
        size: 12,
        color: "#1e293b",
        family: "Inter, sans-serif",
        weight: 600,
      },
      hovertext: hoverText,
      hoverinfo: "text",
      marker: {
        color: colors,
        line: {
          color: colors.map((c) => {
            // Darken the color for border
            const r = parseInt(c.slice(1, 3), 16);
            const g = parseInt(c.slice(3, 5), 16);
            const b = parseInt(c.slice(5, 7), 16);
            return `rgb(${Math.max(0, r - 30)}, ${Math.max(
              0,
              g - 30,
            )}, ${Math.max(0, b - 30)})`;
          }),
          width: 2,
        },
        opacity: 0.85,
      },
    },
  ];

  const layout = {
    title: {
      text: "<b>Instance Distribution by Class</b>",
      font: {
        size: 20,
        color: "#1e293b",
        family: "Inter, sans-serif",
      },
      x: 0.05,
      xanchor: "left",
    },
    xaxis: {
      title: {
        text: "<b>Class Name</b>",
        font: {
          size: 14,
          color: "#475569",
          family: "Inter, sans-serif",
        },
      },
      tickangle: -45,
      tickfont: {
        size: 11,
        color: "#64748b",
        family: "Inter, sans-serif",
      },
      gridcolor: "#e2e8f0",
      showgrid: false,
    },
    yaxis: {
      title: {
        text: "<b>Number of Instances</b>",
        font: {
          size: 14,
          color: "#475569",
          family: "Inter, sans-serif",
        },
      },
      tickfont: {
        size: 11,
        color: "#64748b",
        family: "Inter, sans-serif",
      },
      gridcolor: "#e2e8f0",
      showgrid: true,
      zeroline: true,
      zerolinecolor: "#cbd5e1",
    },
    plot_bgcolor: "#ffffff",
    paper_bgcolor: "#ffffff",
    margin: {
      l: 60,
      r: 40,
      t: 80,
      b: 120,
    },
    hovermode: "closest",
    hoverlabel: {
      bgcolor: "#1e293b",
      bordercolor: "#475569",
      font: {
        family: "Inter, sans-serif",
        size: 13,
        color: "#ffffff",
      },
    },
    bargap: 0.2,
    autosize: true,
  };

  const config = {
    responsive: true,
    displayModeBar: true,
    displaylogo: false,
    modeBarButtonsToRemove: ["pan2d", "lasso2d", "select2d", "autoScale2d"],
    toImageButtonOptions: {
      format: "png",
      filename: "class_distribution",
      height: 800,
      width: 1200,
      scale: 2,
    },
  };

  return (
    <div className="space-y-6">
      {/* Header with Summary */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-blue-600" />
            Instance Distribution Histogram
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            {totalInstances.toLocaleString()} total instances across{" "}
            {classDistribution.length} classes
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-blue-50 rounded-lg px-4 py-2 text-center">
            <div className="text-2xl font-bold text-blue-600">
              {totalInstances.toLocaleString()}
            </div>
            <div className="text-xs text-slate-600">Total Boxes</div>
          </div>
          <div className="bg-violet-50 rounded-lg px-4 py-2 text-center">
            <div className="text-2xl font-bold text-violet-600">
              {classDistribution.length}
            </div>
            <div className="text-xs text-slate-600">Classes</div>
          </div>
        </div>
      </div>

      {/* Plotly Histogram */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
        <Plot
          data={plotData}
          layout={layout}
          config={config}
          style={{ width: "100%", height: "500px" }}
          useResizeHandler={true}
        />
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
          100,
      );
    }
    if (status === "inferencing" && progress.inference_total > 0) {
      return Math.round(
        (progress.inference_done / progress.inference_total) * 100,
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

// QA Issues Tab Component
function QAIssuesTab({ batchId, onIssueUpdated }) {
  const { hasAdminAccess } = useAuthStore();
  const [issues, setIssues] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all"); // all, blurry, pixelated, small_object
  const [suppressedFilter, setSuppressedFilter] = useState("all"); // all, true, false
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [showSuppressModal, setShowSuppressModal] = useState(false);

  useEffect(() => {
    loadIssues();
  }, [batchId, statusFilter, suppressedFilter]);

  const loadIssues = async () => {
    try {
      setIsLoading(true);
      const params = {};
      if (statusFilter !== "all") params.status = statusFilter;
      if (suppressedFilter !== "all") params.suppressed = suppressedFilter;

      const response = await batchesAPI.getQualityIssues(batchId, params);
      setIssues(response.data.annotations);
    } catch (error) {
      console.error("Failed to load QA issues:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSuppressIssue = async (annotation, suppress, note = "") => {
    try {
      await annotationsAPI.suppressIssue(annotation.id, { suppress, note });
      loadIssues();
      onIssueUpdated();
      setShowSuppressModal(false);
      setSelectedIssue(null);
    } catch (error) {
      console.error("Failed to suppress issue:", error);
      alert("Failed to update issue status");
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case "blurry":
        return "bg-amber-100 text-amber-800 border-amber-200";
      case "pixelated":
        return "bg-orange-100 text-orange-800 border-orange-200";
      case "small_object":
        return "bg-red-100 text-red-800 border-red-200";
      default:
        return "bg-slate-100 text-slate-800 border-slate-200";
    }
  };

  const getStatusLabel = (status) => {
    return status.replace("_", " ").replace(/\b\w/g, (l) => l.toUpperCase());
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-b-xl border-x border-b border-slate-200 shadow-sm p-12 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-b-xl border-x border-b border-slate-200 shadow-sm">
      <div className="p-4 md:p-6">
        {/* Filters */}
        <div className="mb-6 flex flex-wrap gap-4 items-center">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Issue Type
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
            >
              <option value="all">All Types</option>
              <option value="blurry">Blurry</option>
              <option value="pixelated">Pixelated</option>
              <option value="small_object">Small Object</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Status
            </label>
            <select
              value={suppressedFilter}
              onChange={(e) => setSuppressedFilter(e.target.value)}
              className="bg-white border border-slate-300 text-slate-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2"
            >
              <option value="all">All</option>
              <option value="false">Active</option>
              <option value="true">Suppressed</option>
            </select>
          </div>
          <div className="ml-auto text-sm text-slate-600">
            <span className="font-bold">{issues.length}</span> issue(s) found
          </div>
        </div>

        {/* Issues List */}
        {issues.length === 0 ? (
          <div className="text-center py-12">
            <ShieldAlert className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <p className="text-slate-500 text-lg">No quality issues found</p>
            <p className="text-slate-400 text-sm mt-2">
              {suppressedFilter === "all"
                ? "All annotations passed quality validation"
                : "Try adjusting the filters"}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {issues.map((annotation) => (
              <div
                key={annotation.id}
                className={`p-4 border-2 rounded-lg transition-all ${
                  annotation.quality_issue_suppressed
                    ? "bg-slate-50 border-slate-200 opacity-60"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${getStatusColor(
                          annotation.quality_status,
                        )}`}
                      >
                        {getStatusLabel(annotation.quality_status)}
                      </span>
                      <span className="text-sm font-medium text-slate-700">
                        {annotation.image_filename}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded text-xs font-medium"
                        style={{
                          backgroundColor: `${annotation.class_color}20`,
                          color: annotation.class_color,
                          border: `1px solid ${annotation.class_color}40`,
                        }}
                      >
                        {annotation.class_name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 space-y-1">
                      <div>
                        Quality Score: {annotation.quality_score.toFixed(2)} |
                        Size:{" "}
                        {(annotation.width * annotation.height * 100).toFixed(
                          6,
                        )}
                        % of frame
                      </div>
                      {annotation.quality_issue_suppressed && (
                        <div className="flex items-center gap-2 mt-2 p-2 bg-slate-100 rounded">
                          <CheckCircle className="w-4 h-4 text-slate-600" />
                          <span className="text-slate-700 font-medium">
                            Suppressed by{" "}
                            {annotation.quality_suppressed_by_name}
                          </span>
                          <span className="text-slate-500">
                            on{" "}
                            {new Date(
                              annotation.quality_suppressed_at,
                            ).toLocaleDateString()}
                          </span>
                          {annotation.quality_suppression_note && (
                            <span className="text-slate-600 italic">
                              - "{annotation.quality_suppression_note}"
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {hasAdminAccess() && (
                    <div className="flex gap-2">
                      <Link
                        to={`/annotate/${batchId}/${annotation.image}`}
                        className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                      >
                        View
                      </Link>
                      {!annotation.quality_issue_suppressed ? (
                        <button
                          onClick={() => {
                            setSelectedIssue(annotation);
                            setShowSuppressModal(true);
                          }}
                          className="px-3 py-1.5 text-sm bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors"
                        >
                          Suppress
                        </button>
                      ) : (
                        <button
                          onClick={() => handleSuppressIssue(annotation, false)}
                          className="px-3 py-1.5 text-sm bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors"
                        >
                          Unsuppress
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Suppress Modal */}
      {showSuppressModal && selectedIssue && (
        <SuppressIssueModal
          annotation={selectedIssue}
          onConfirm={(note) => handleSuppressIssue(selectedIssue, true, note)}
          onClose={() => {
            setShowSuppressModal(false);
            setSelectedIssue(null);
          }}
        />
      )}
    </div>
  );
}

// Suppress Issue Modal
function SuppressIssueModal({ annotation, onConfirm, onClose }) {
  const [note, setNote] = useState("");

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="p-6 border-b border-slate-200">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-slate-800">
                Suppress Quality Issue
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Mark this issue as reviewed and acceptable
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6">
          <div className="mb-4 p-4 bg-slate-50 rounded-lg">
            <div className="text-sm text-slate-700 space-y-2">
              <div>
                <span className="font-medium">Image:</span>{" "}
                {annotation.image_filename}
              </div>
              <div>
                <span className="font-medium">Class:</span>{" "}
                {annotation.class_name}
              </div>
              <div>
                <span className="font-medium">Issue:</span>{" "}
                {annotation.quality_status.replace("_", " ")}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Note (optional)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why are you suppressing this issue? (e.g., 'Acceptable quality for this use case')"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none"
              rows={3}
            />
          </div>
        </div>

        <div className="p-6 border-t border-slate-200 bg-slate-50 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 border-2 border-slate-300 rounded-lg hover:bg-white font-medium text-slate-700 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(note)}
            className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
          >
            Suppress Issue
          </button>
        </div>
      </div>
    </div>
  );
}

// Annotation Validation Modal
function ValidationModal({ batchId, onClose, onComplete, onStartBackground }) {
  const [isValidating, setIsValidating] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [batch, setBatch] = useState(null);
  const [classLabels, setClassLabels] = useState([]);

  // Validation parameters
  const [blurThreshold, setBlurThreshold] = useState(50);
  const [pixelationThreshold, setPixelationThreshold] = useState(8);
  const [minAreaPercent, setMinAreaPercent] = useState(0.2);
  const [usePerClassThresholds, setUsePerClassThresholds] = useState(false);
  const [classThresholds, setClassThresholds] = useState({});

  useEffect(() => {
    loadBatchData();
  }, [batchId]);

  const loadBatchData = async () => {
    try {
      const response = await batchesAPI.getById(batchId);
      setBatch(response.data);
      setClassLabels(response.data.class_labels || []);

      // Initialize class thresholds with default value
      const initialThresholds = {};
      (response.data.class_labels || []).forEach((label) => {
        initialThresholds[label.class_id] = 0.2;
      });
      setClassThresholds(initialThresholds);
    } catch (err) {
      console.error("Failed to load batch:", err);
    }
  };

  const getValidationPayload = () => {
    const payload = {
      blur_threshold: blurThreshold,
      pixelation_threshold: pixelationThreshold,
      min_area_ratio: minAreaPercent / 100, // Convert percentage to ratio
    };

    // Add per-class thresholds if enabled
    if (usePerClassThresholds) {
      const classThresholdsRatio = {};
      Object.keys(classThresholds).forEach((classId) => {
        classThresholdsRatio[classId] = classThresholds[classId] / 100;
      });
      payload.class_thresholds = classThresholdsRatio;
    }

    return payload;
  };

  const handleValidate = async () => {
    setIsValidating(true);
    setError(null);

    try {
      const response = await batchesAPI.validateAnnotations(
        batchId,
        getValidationPayload(),
      );

      setResults(response.data);
      onComplete(response.data);
    } catch (err) {
      console.error("Validation failed:", err);
      setError(
        err.response?.data?.error || "Validation failed. Please try again.",
      );
    } finally {
      setIsValidating(false);
    }
  };

  const handleStartBackground = () => {
    if (onStartBackground) {
      onStartBackground(getValidationPayload());
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case "okay":
        return "bg-emerald-500";
      case "blurry":
        return "bg-amber-500";
      case "pixelated":
        return "bg-orange-500";
      case "small_object":
        return "bg-red-500";
      default:
        return "bg-slate-400";
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case "okay":
        return "Okay";
      case "blurry":
        return "Blurry";
      case "pixelated":
        return "Pixelated";
      case "small_object":
        return "Small Object";
      case "unknown":
        return "Unknown";
      default:
        return status;
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-slate-200 bg-gradient-to-r from-indigo-50 to-violet-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-600 rounded-xl">
                <ShieldAlertIcon className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-800">
                  Validate Annotations
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Check for blurry, pixelated, or small bounding boxes
                </p>
              </div>
            </div>
            <button
              onClick={() => onClose()}
              className="p-2 hover:bg-white/80 rounded-lg transition-colors"
            >
              <X className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {!results ? (
            <>
              {/* Validation Parameters */}
              <div className="space-y-4 mb-6">
                <h3 className="font-semibold text-slate-700 text-sm uppercase tracking-wider">
                  Validation Thresholds
                </h3>

                <div className="bg-slate-50 rounded-xl p-4 space-y-4">
                  <div>
                    <label className="flex items-center justify-between text-sm text-slate-600 mb-2">
                      <span>Blur Threshold (Laplacian variance)</span>
                      <input
                        type="number"
                        min="10"
                        max="200"
                        value={blurThreshold}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val >= 10 && val <= 200) setBlurThreshold(val);
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </label>
                    <input
                      type="range"
                      min="10"
                      max="200"
                      value={blurThreshold}
                      onChange={(e) => setBlurThreshold(Number(e.target.value))}
                      className="w-full"
                    />
                    <p className="text-xs text-slate-400 mt-1">
                      Lower value = stricter (more detections). Boxes with blur
                      score below this are marked blurry. Default: 50
                    </p>
                  </div>

                  <div>
                    <label className="flex items-center justify-between text-sm text-slate-600 mb-2">
                      <span>Pixelation Threshold (Edge density)</span>
                      <input
                        type="number"
                        min="2"
                        max="30"
                        value={pixelationThreshold}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val >= 2 && val <= 30)
                            setPixelationThreshold(val);
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </label>
                    <input
                      type="range"
                      min="2"
                      max="30"
                      value={pixelationThreshold}
                      onChange={(e) =>
                        setPixelationThreshold(Number(e.target.value))
                      }
                      className="w-full"
                    />
                    <p className="text-xs text-slate-400 mt-1">
                      Lower value = stricter. Boxes with fewer edges are marked
                      pixelated. Default: 8
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <label className="text-sm font-semibold text-slate-700">
                        Minimum Area Thresholds
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={usePerClassThresholds}
                          onChange={(e) =>
                            setUsePerClassThresholds(e.target.checked)
                          }
                          className="w-4 h-4 text-blue-600 rounded"
                        />
                        <span className="text-xs text-slate-600">
                          Per-class thresholds
                        </span>
                      </label>
                    </div>

                    {!usePerClassThresholds ? (
                      <div>
                        <label className="flex items-center justify-between text-sm text-slate-600 mb-2">
                          <span>Global Minimum Area (% of frame)</span>
                          <input
                            type="number"
                            min="0.000001"
                            max="5"
                            step="0.000001"
                            value={minAreaPercent}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (val >= 0.000001 && val <= 5)
                                setMinAreaPercent(val);
                            }}
                            className="w-28 px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </label>
                        <input
                          type="range"
                          min="0.000001"
                          max="5"
                          step="0.000001"
                          value={minAreaPercent}
                          onChange={(e) =>
                            setMinAreaPercent(Number(e.target.value))
                          }
                          className="w-full"
                        />
                        <p className="text-xs text-slate-400 mt-1">
                          Boxes smaller than this percentage are marked as
                          "small object". Range: 0.000001% - 5%
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-48 overflow-y-auto p-2 bg-slate-50 rounded-lg">
                        {classLabels.map((label) => (
                          <div key={label.class_id}>
                            <div className="flex items-center justify-between mb-1">
                              <div className="flex items-center gap-2">
                                <div
                                  className="w-3 h-3 rounded"
                                  style={{ backgroundColor: label.color }}
                                />
                                <span className="text-sm font-medium text-slate-700">
                                  {label.name}
                                </span>
                              </div>
                              <input
                                type="number"
                                min="0.000001"
                                max="5"
                                step="0.000001"
                                value={classThresholds[label.class_id] || 0.2}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (val >= 0.000001 && val <= 5) {
                                    setClassThresholds({
                                      ...classThresholds,
                                      [label.class_id]: val,
                                    });
                                  }
                                }}
                                className="w-28 px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>
                            <input
                              type="range"
                              min="0.000001"
                              max="5"
                              step="0.000001"
                              value={classThresholds[label.class_id] || 0.2}
                              onChange={(e) =>
                                setClassThresholds({
                                  ...classThresholds,
                                  [label.class_id]: Number(e.target.value),
                                })
                              }
                              className="w-full"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* What will be checked */}
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
                <h4 className="font-semibold text-indigo-800 mb-3 flex items-center gap-2">
                  <Shield className="w-4 h-4" />
                  Validation Checks
                </h4>
                <ul className="space-y-2 text-sm text-indigo-700">
                  <li className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 flex-shrink-0" />
                    <span>
                      <strong>Blurry:</strong> Uses Laplacian variance to detect
                      out-of-focus regions
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500 mt-1.5 flex-shrink-0" />
                    <span>
                      <strong>Pixelated:</strong> Analyzes edge density to find
                      blocky/aliased content
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 mt-1.5 flex-shrink-0" />
                    <span>
                      <strong>Small Object:</strong> Flags boxes under{" "}
                      {minAreaPercent.toFixed(6)}% of frame area
                    </span>
                  </li>
                </ul>
              </div>

              {error && (
                <div className="mt-4 bg-red-50 border border-red-200 rounded-lg p-3">
                  <p className="text-sm text-red-700">{error}</p>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Results */}
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-emerald-100 rounded-full mb-4">
                  <CheckCircle className="w-8 h-8 text-emerald-600" />
                </div>
                <h3 className="text-lg font-semibold text-slate-800">
                  Validation Complete!
                </h3>
                <p className="text-sm text-slate-500 mt-1">{results.message}</p>
              </div>

              {/* Results Summary */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-3">
                <h4 className="font-semibold text-slate-700 text-sm uppercase tracking-wider mb-3">
                  Quality Distribution
                </h4>

                {Object.entries(results.issues_found || {}).map(
                  ([status, count]) => (
                    <div
                      key={status}
                      className="flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full ${getStatusColor(
                            status,
                          )}`}
                        />
                        <span className="text-sm text-slate-700">
                          {getStatusLabel(status)}
                        </span>
                      </div>
                      <span className="font-semibold text-slate-900">
                        {count}
                      </span>
                    </div>
                  ),
                )}

                <div className="border-t border-slate-200 pt-3 mt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-700">
                      Total Validated
                    </span>
                    <span className="font-bold text-slate-900">
                      {results.validated_count}
                    </span>
                  </div>
                </div>
              </div>

              {/* Thresholds Used */}
              <div className="bg-slate-50 p-4 rounded-lg mt-4">
                <h4 className="text-sm font-semibold text-slate-700 mb-3">
                  Thresholds Used
                </h4>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Blur Threshold:</span>
                    <span className="font-mono text-slate-900">
                      {results.thresholds_used.blur_threshold}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Pixelation Threshold:
                    </span>
                    <span className="font-mono text-slate-900">
                      {results.thresholds_used.pixelation_threshold}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      {results.thresholds_used.class_thresholds &&
                      Object.keys(results.thresholds_used.class_thresholds)
                        .length > 0
                        ? "Default Minimum Area:"
                        : "Minimum Area:"}
                    </span>
                    <span className="font-mono text-slate-900">
                      {(results.thresholds_used.min_area_ratio * 100).toFixed(
                        6,
                      )}
                      %
                    </span>
                  </div>
                  {results.thresholds_used.class_thresholds &&
                    Object.keys(results.thresholds_used.class_thresholds)
                      .length > 0 && (
                      <div className="pt-2 border-t border-slate-200">
                        <div className="text-xs font-medium text-slate-600 mb-2">
                          Per-Class Thresholds:
                        </div>
                        <div className="space-y-1 pl-2 text-xs">
                          {Object.entries(
                            results.thresholds_used.class_thresholds,
                          ).map(([classId, threshold]) => {
                            const label = classLabels.find(
                              (l) => l.class_id === parseInt(classId),
                            );
                            return (
                              <div
                                key={classId}
                                className="flex justify-between"
                              >
                                <span className="text-slate-600">
                                  {label?.name || `Class ${classId}`}:
                                </span>
                                <span className="font-mono text-slate-900">
                                  {(threshold * 100).toFixed(6)}%
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </div>
              </div>

              {/* Issues Summary */}
              {(results.issues_found?.blurry > 0 ||
                results.issues_found?.pixelated > 0 ||
                results.issues_found?.small_object > 0) && (
                <div className="mt-4 bg-amber-50 border border-amber-200 rounded-xl p-4">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-semibold text-amber-800">
                        Issues Found
                      </h4>
                      <p className="text-sm text-amber-700 mt-1">
                        {(results.issues_found?.blurry || 0) +
                          (results.issues_found?.pixelated || 0) +
                          (results.issues_found?.small_object || 0)}{" "}
                        annotations have quality issues. Use the Quality filter
                        to review them.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-slate-200 bg-slate-50">
          <div className="flex gap-3">
            <button
              onClick={() => onClose()}
              className="flex-1 px-4 py-3 border border-slate-300 rounded-xl hover:bg-white font-medium text-slate-600 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleStartBackground}
              className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-3 rounded-xl font-medium transition-colors shadow-sm hover:shadow-md"
            >
              <ShieldAlertIcon className="w-5 h-5" />
              Validate
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
