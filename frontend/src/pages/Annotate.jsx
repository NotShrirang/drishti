import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAnnotationStore } from "../stores/annotationStore";
import { useAuthImage } from "../hooks/useAuthImage";
import { useAuthStore } from "../stores/authStore";
import { imagesAPI, batchesAPI } from "../services/api";
import { getLastImage, setLastImage } from "../utils/lastImage";
import { imagePrefetchCache } from "../services/imagePrefetchCache";
import { AIOverlayPanel, AIOverlayTags } from "../components/aiadmin/AIOverlay";
import MergeConflictDialog from "../components/MergeConflictDialog";
import { useAIOverlay } from "../components/aiadmin/useAIOverlay";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Save,
  Eye,
  EyeOff,
  Tag,
  Trash2,
  X,
  RotateCcw,
  Loader2,
  Check,
  Circle,
  CheckCircle2,
  PlayCircle,
  Settings2,
  AlertTriangle,
  AlertCircle,
  Shield,
  Flag,
  Edit2,
  Undo,
  Redo,
  User,
  SkipForward,
  Undo2,
} from "lucide-react";

export default function Annotate() {
  const { batchId, imageId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hasAdminAccess } = useAuthStore();

  const {
    currentBatch,
    images,
    totalImagesCount,
    currentImageIndex,
    currentImage,
    annotations,
    selectedAnnotationId,
    classLabels,
    showLabels,
    showBoxes,
    autoSave,
    isLoading,
    isSaving,
    hasUnsavedChanges,
    loadBatch,
    loadImage,
    goToNextImage,
    goToPreviousImage,
    goToImage,
    addAnnotation,
    updateAnnotation,
    deleteAnnotation,
    selectAnnotation,
    clearAnnotations,
    saveAnnotations,
    deleteImage,
    toggleLabels,
    hideAll,
    showAll,
    setAutoSave,
    undo,
    redo,
    canUndo,
    canRedo,
    saveConflict,
    resolveConflict,
  } = useAnnotationStore();

  const [showLabelPicker, setShowLabelPicker] = useState(false);
  const [pendingBox, setPendingBox] = useState(null);
  const [editingAnnotationId, setEditingAnnotationId] = useState(null);
  const [filterClass, setFilterClass] = useState("all");
  const [isBoxesPanelExpanded, setIsBoxesPanelExpanded] = useState(true);
  const [isShortcutsPanelExpanded, setIsShortcutsPanelExpanded] =
    useState(false);
  const [showMobileSettings, setShowMobileSettings] = useState(false);
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isRightSidebarCollapsed, setIsRightSidebarCollapsed] = useState(false);

  // What the AI admin did to this image. Asked again when the image is reviewed or saved,
  // because a save gives the boxes new ids.
  const [showAI, setShowAI] = useState(true);
  const aiOverlay = useAIOverlay(
    currentImage?.id,
    `${currentImage?.status}|${currentImage?.verification_status}|${isSaving ? 1 : 0}`,
  );

  // Refs for scrolling to selected image in sidebar
  const imageListRef = useRef(null);
  const selectedImageRefs = useRef({});

  // Scroll to selected image when currentImageIndex changes
  useEffect(() => {
    if (selectedImageRefs.current[currentImageIndex]) {
      selectedImageRefs.current[currentImageIndex].scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [currentImageIndex]);

  // Find the first unannotated image index
  const getFirstUnannotatedIndex = () => {
    // Find the last annotated image index
    let lastAnnotatedIndex = -1;
    for (let i = images.length - 1; i >= 0; i--) {
      if (images[i].status === "annotated" || images[i].status === "verified") {
        lastAnnotatedIndex = i;
        break;
      }
    }
    // Return the index after the last annotated, or 0 if none found
    // But check sequentially from start to find first unannotated
    for (let i = 0; i < images.length; i++) {
      if (images[i].status !== "annotated" && images[i].status !== "verified") {
        return i;
      }
    }
    return 0; // All annotated, return first
  };

  const handleContinueAnnotations = () => {
    const index = getFirstUnannotatedIndex();
    goToImage(index);
  };

  // Find next annotated but not verified image
  const getNextUnverifiedIndex = () => {
    const startIndex = currentImageIndex + 1;

    // Search from current position to end
    for (let i = startIndex; i < images.length; i++) {
      if (
        images[i].status === "annotated" &&
        images[i].verification_status !== "verified"
      ) {
        return i;
      }
    }

    // If not found, search from beginning to current position (wrap around)
    for (let i = 0; i < currentImageIndex; i++) {
      if (
        images[i].status === "annotated" &&
        images[i].verification_status !== "verified"
      ) {
        return i;
      }
    }

    // No unverified annotated images found, return current
    return currentImageIndex;
  };

  // "?review=flagged": the image list shows only the images a reviewer sent back.
  const reviewParam = searchParams.get("review");
  const flaggedOnly = reviewParam === "flagged";

  // Build filter query string for back navigation links
  const filterQueryString = searchParams.toString();
  const backToUrl = `/batches/${batchId}${filterQueryString ? `?${filterQueryString}` : ""}`;

  // Load batch on mount with optional specific image and filter params
  useEffect(() => {
    const startImageId = imageId ? parseInt(imageId) : null;
    // Read filter params from URL search params
    const filterKeys = ["status", "assignment", "assigned_to", "annotation_count", "class_ids", "quality", "review"];
    const filterParams = {};
    filterKeys.forEach((key) => {
      const value = searchParams.get(key);
      if (value) filterParams[key] = value;
    });
    const hasFilters = Object.keys(filterParams).length > 0;
    // No image in the link ("Continue" on My Work): start where this user stopped last time.
    const resumeImageId = !startImageId && !hasFilters ? getLastImage(batchId) : null;
    loadBatch(batchId, startImageId, hasFilters ? filterParams : null, resumeImageId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, imageId, reviewParam]);

  // Remember the open image, for the next "Continue".
  useEffect(() => {
    if (currentImage?.id && String(currentImage.batch) === String(batchId)) {
      setLastImage(batchId, currentImage.id);
    }
  }, [batchId, currentImage?.id, currentImage?.batch]);

  // How many images a reviewer sent back. Shown on the "Flagged" button of the image list.
  const [flaggedCount, setFlaggedCount] = useState(null);
  useEffect(() => {
    let alive = true;
    batchesAPI
      .getImages(batchId, { page: 1, page_size: 1, review: "flagged" })
      .then((res) => alive && setFlaggedCount(res.data.total_count))
      .catch(() => alive && setFlaggedCount(null));
    return () => {
      alive = false;
    };
  }, [batchId, reviewParam, currentImage?.verification_status]);

  // Switch the image list between all images and the flagged ones.
  const toggleFlaggedOnly = () => {
    navigate(flaggedOnly ? `/annotate/${batchId}` : `/annotate/${batchId}?review=flagged`);
  };

  // Handler for verify and next (defined before useEffect that uses it)
  const handleVerifyAndNext = useCallback(async () => {
    if (!currentImage) return;

    setIsVerifying(true);
    try {
      const currentImageId = currentImage.id;

      // Cancel and flush any pending auto-save BEFORE verify to prevent race condition.
      // Without this, the debounced auto-save can fire during the verify await and
      // overwrite status back to 'annotated' on the backend.
      const store = useAnnotationStore.getState();
      store.cancelPendingSave();
      await store.flushPendingSave();
      // The save hit a merge conflict: the user picks a version first.
      if (useAnnotationStore.getState().saveConflict) return;

      const response = await imagesAPI.verify(currentImageId);

      // Use the verify response directly — no extra fetch needed
      // Also reset save flags so goToImage's flushPendingSave doesn't trigger a redundant save
      useAnnotationStore.getState().updateImageInListDirect(response.data);
      useAnnotationStore.setState({ hasUnsavedChanges: false, imageModified: false });

      // Find next annotated but not verified image
      const nextIndex = getNextUnverifiedIndex();

      if (nextIndex !== currentImageIndex) {
        // Move to next unverified image
        await goToImage(nextIndex);
      } else {
        // No more unverified images
        alert("All images verified! No more annotated images to verify.");
      }
    } catch (error) {
      console.error("Failed to verify image:", error);
      alert("Failed to verify image annotations");
    } finally {
      setIsVerifying(false);
    }
  }, [currentImage, currentImageIndex, images, goToImage, loadImage]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't trigger shortcuts when typing in inputs/textareas
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "SELECT" ||
        e.target.tagName === "TEXTAREA"
      )
        return;

      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      if (!ctrl && (key === "d" || e.key === "ArrowRight")) {
        e.preventDefault();
        goToNextImage();
      } else if (!ctrl && (key === "a" || e.key === "ArrowLeft")) {
        e.preventDefault();
        goToPreviousImage();
      } else if (ctrl && key === "z" && !e.shiftKey) {
        e.preventDefault();
        if (canUndo()) {
          undo();
        }
      } else if (ctrl && (key === "y" || (key === "z" && e.shiftKey))) {
        e.preventDefault();
        if (canRedo()) {
          redo();
        }
      } else if (ctrl && key === "h") {
        e.preventDefault();
        if (showBoxes || showLabels) {
          hideAll();
        } else {
          showAll();
        }
      } else if (ctrl && key === "a") {
        e.preventDefault();
        showAll();
      } else if (ctrl && key === "s") {
        e.preventDefault();
        saveAnnotations();
      } else if (ctrl && key === "e") {
        e.preventDefault();
        // Only allow verify if user has admin access
        if (hasAdminAccess()) {
          handleVerifyAndNext();
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedAnnotationId) {
          e.preventDefault();
          deleteAnnotation(selectedAnnotationId);
        }
      } else if (e.key === "Escape") {
        selectAnnotation(null);
        setShowLabelPicker(false);
        setPendingBox(null);
        setEditingAnnotationId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedAnnotationId,
    showBoxes,
    showLabels,
    goToNextImage,
    goToPreviousImage,
    hideAll,
    showAll,
    saveAnnotations,
    deleteAnnotation,
    selectAnnotation,
    hasAdminAccess,
    handleVerifyAndNext,
    undo,
    redo,
    canUndo,
    canRedo,
  ]);

  const handleBoxCreated = (box) => {
    setPendingBox(box);
    setShowLabelPicker(true);
  };

  const handleLabelSelect = (classLabel) => {
    if (editingAnnotationId) {
      // Update existing annotation with new class
      updateAnnotation(editingAnnotationId, {
        class_label: classLabel.id,
        class_name: classLabel.name,
        class_color: classLabel.color,
        class_id: classLabel.class_id,
      });
      setEditingAnnotationId(null);
    } else if (pendingBox) {
      // Create new annotation
      addAnnotation({
        ...pendingBox,
        class_label: classLabel.id,
        class_name: classLabel.name,
        class_color: classLabel.color,
        class_id: classLabel.class_id,
      });
      setPendingBox(null);
    }
    setShowLabelPicker(false);
  };

  const handleEditAnnotationClass = (annId) => {
    setEditingAnnotationId(annId);
    setShowLabelPicker(true);
  };

  const handleDeleteImage = async (imgId) => {
    if (
      window.confirm(
        "Are you sure you want to delete this image? This action cannot be undone.",
      )
    ) {
      try {
        await deleteImage(imgId || currentImage.id);
      } catch (error) {
        alert("Failed to delete image");
      }
    }
  };

  const handleVerify = async () => {
    if (!currentImage) return;

    setIsVerifying(true);
    try {
      // Cancel and flush any pending auto-save BEFORE verify to prevent race condition
      const store = useAnnotationStore.getState();
      store.cancelPendingSave();
      await store.flushPendingSave();
      if (useAnnotationStore.getState().saveConflict) return;

      const response = await imagesAPI.verify(currentImage.id);
      // Use the verify response directly — no extra fetch needed
      useAnnotationStore.getState().updateImageInListDirect(response.data);
      useAnnotationStore.setState({ hasUnsavedChanges: false, imageModified: false });
      alert("Image annotations verified successfully!");
    } catch (error) {
      console.error("Failed to verify image:", error);
      alert("Failed to verify image annotations");
    } finally {
      setIsVerifying(false);
    }
  };

  // Skip: nothing to annotate in this image. It leaves the work lists of the annotators
  // and the reviewers, and the next image opens.
  const handleSkip = async () => {
    if (!currentImage) return;
    setIsVerifying(true);
    try {
      const store = useAnnotationStore.getState();
      store.cancelPendingSave();
      await store.flushPendingSave();
      if (useAnnotationStore.getState().saveConflict) return;
      const response = await imagesAPI.skip(currentImage.id);
      useAnnotationStore.setState({ hasUnsavedChanges: false, imageModified: false });
      if (searchParams.get("status") === "skipped") {
        // The list of skipped images: it stays in this list.
        store.updateImageInListDirect(response.data);
        return;
      }
      const nextId = store.removeImageFromList(currentImage.id);
      if (nextId) {
        await loadImage(nextId);
      } else {
        navigate(backToUrl);
      }
    } catch (error) {
      console.error("Failed to skip image:", error);
      alert("Failed to skip this image");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleUnskip = async () => {
    if (!currentImage) return;
    setIsVerifying(true);
    try {
      const response = await imagesAPI.unskip(currentImage.id);
      useAnnotationStore.getState().updateImageInListDirect(response.data);
    } catch (error) {
      console.error("Failed to unskip image:", error);
      alert("Failed to unskip this image");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleFlag = async () => {
    if (!currentImage) return;

    setIsVerifying(true);
    try {
      await imagesAPI.flag(currentImage.id, flagReason);
      // Update the image status in both currentImage and images array
      await useAnnotationStore.getState().updateImageInList(currentImage.id);
      setShowFlagModal(false);
      setFlagReason("");
      alert("Image annotations flagged as wrong!");
    } catch (error) {
      console.error("Failed to flag image:", error);
      alert("Failed to flag image annotations");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRectify = async () => {
    if (!currentImage) return;

    setIsVerifying(true);
    try {
      await imagesAPI.rectify(currentImage.id);
      // Update the image status in both currentImage and images array
      await useAnnotationStore.getState().updateImageInList(currentImage.id);
      alert("Image marked as rectified!");
    } catch (error) {
      console.error("Failed to rectify image:", error);
      alert("Failed to mark image as rectified");
    } finally {
      setIsVerifying(false);
    }
  };

  const filteredAnnotations =
    filterClass === "all"
      ? annotations
      : annotations.filter((a) => a.class_label === parseInt(filterClass));

  if (isLoading && !currentImage) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!isLoading && images.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-slate-900 text-white p-6">
        <h2 className="text-2xl font-bold mb-4">No images in this batch</h2>
        <Link
          to={backToUrl}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg transition-colors flex items-center gap-2"
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Batch Details
        </Link>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-900">
      {/* Top Bar */}
      {/* Top Bar */}
      <div className="bg-slate-800 border-b border-slate-700">
        {/* Mobile Header Layout (2 Rows) */}
        <div className="md:hidden flex flex-col bg-slate-800 shadow-sm z-10">
          {/* Row 1: Primary Navigation & Actions */}
          <div className="flex items-center px-4 py-3 border-b border-slate-700/50 gap-3">
            {/* Left: Back */}
            <Link
              to={backToUrl}
              className="p-1 -ml-1 text-slate-400 hover:text-white transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-6 h-6" />
            </Link>

            {/* Center: Title/Filename */}
            <div className="flex-1 min-w-0 text-center flex flex-col items-center justify-center">
              <h1 className="text-white font-medium text-sm truncate leading-tight w-full">
                {currentImage?.filename}
              </h1>
              <p className="text-[10px] text-slate-500 truncate">
                {currentImage?.width} × {currentImage?.height} px
              </p>
            </div>

            {/* Right: Undo/Redo + Save Actions */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={undo}
                disabled={!canUndo()}
                className={`p-2 rounded-lg transition-colors ${
                  canUndo()
                    ? "bg-slate-700 text-white"
                    : "bg-slate-700/50 text-slate-600"
                }`}
                title="Undo"
              >
                <Undo className="w-4 h-4" />
              </button>
              <button
                onClick={redo}
                disabled={!canRedo()}
                className={`p-2 rounded-lg transition-colors ${
                  canRedo()
                    ? "bg-slate-700 text-white"
                    : "bg-slate-700/50 text-slate-600"
                }`}
                title="Redo"
              >
                <Redo className="w-4 h-4" />
              </button>
              <button
                onClick={saveAnnotations}
                disabled={isSaving || !hasUnsavedChanges}
                className={`p-2 rounded-lg transition-colors ${
                  hasUnsavedChanges
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-900/20"
                    : "bg-slate-700/50 text-slate-500"
                }`}
              >
                {isSaving ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Save className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>

          {/* Row 2: Secondary Toolbar (Stats & Tools) */}
          <div className="flex items-center justify-between px-3 py-2 bg-slate-800/50 border-b border-slate-700/30 gap-2">
            {/* Left: Stats Group */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-slate-400 font-mono text-xs bg-slate-900/50 px-2 py-1 rounded border border-slate-700/50">
                {currentImageIndex + 1}/{totalImagesCount || images.length}
              </span>
              <span className="text-blue-400 text-xs font-medium px-2 py-1 rounded bg-blue-500/10 border border-blue-500/20 whitespace-nowrap">
                {annotations.length} Box{annotations.length !== 1 ? "es" : ""}
              </span>
            </div>

            {/* Right: Tools Group */}
            <div className="flex items-center gap-1.5 flex-shrink-0 text-slate-400">
              {/* Filter - Compact */}
              <div className="relative">
                <select
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value)}
                  className="appearance-none bg-slate-700 border-none text-white text-[10px] rounded py-1 pl-2 pr-1 w-[4.5rem] truncate focus:ring-1 focus:ring-blue-500 text-center"
                >
                  <option value="all">All Class</option>
                  {classLabels.map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="w-px h-4 bg-slate-700 mx-1"></div>

              {/* Vis Toggle */}
              <button
                onClick={() =>
                  showBoxes || showLabels ? hideAll() : showAll()
                }
                className={`p-1.5 rounded-md transition-colors ${
                  showBoxes || showLabels
                    ? "text-blue-400 bg-blue-500/10"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {showBoxes || showLabels ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
              </button>

              {/* Settings / Sidebar Toggle */}
              <button
                onClick={() => setShowMobileSettings(!showMobileSettings)}
                className="p-1.5 rounded-md hover:bg-slate-700 hover:text-white transition-colors"
                title="Open Sidebar"
              >
                <Settings2 className="w-4 h-4" />
              </button>

              {/* Delete Image */}
              <button
                onClick={() => handleDeleteImage()}
                className="p-1.5 rounded-md hover:bg-red-900/20 hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Desktop Header Layout */}
        <div className="hidden md:flex items-center justify-between px-4 py-2.5">
          {/* Left: Navigation & Context */}
          <div className="flex items-center gap-3">
            <Link
              to={backToUrl}
              className="text-slate-400 hover:text-white transition-colors p-1"
              title="Back to Batch"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="h-6 w-px bg-slate-700" />
            <div className="flex flex-col">
              <h1 className="text-white font-medium text-sm leading-tight">
                {currentBatch?.name}
              </h1>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono">
                  {currentImageIndex + 1}/{totalImagesCount || images.length}
                </span>
                <span className="text-slate-500">•</span>
                <span
                  className="text-slate-400 truncate max-w-[200px]"
                  title={`${currentImage?.filename} (${currentImage?.width} × ${currentImage?.height})`}
                >
                  {currentImage?.filename}
                </span>
              </div>
            </div>
            {/* Verification status badge */}
            {currentImage?.verification_status &&
              currentImage.verification_status !== "pending" && (
                <div
                  className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium ${
                    currentImage.verification_status === "verified"
                      ? "bg-green-600/20 text-green-400 border border-green-500/30"
                      : currentImage.verification_status === "flagged"
                        ? "bg-red-600/20 text-red-400 border border-red-500/30"
                        : "bg-amber-600/20 text-amber-400 border border-amber-500/30"
                  }`}
                >
                  {currentImage.verification_status === "verified" && (
                    <CheckCircle2 className="w-3 h-3" />
                  )}
                  {currentImage.verification_status === "flagged" && (
                    <Flag className="w-3 h-3" />
                  )}
                  {currentImage.verification_status === "rectified" && (
                    <Check className="w-3 h-3" />
                  )}
                  <span className="capitalize">
                    {currentImage.verification_status}
                  </span>
                </div>
              )}
            <AIOverlayTags data={aiOverlay.data} />
            {/* Assigned to badge - visible for admins/ML engineers */}
            {hasAdminAccess() && currentImage?.assigned_to_name && (
              <div
                className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-700/50 text-slate-300 border border-slate-600/50"
                title={`Assigned to ${currentImage.assigned_to_name}`}
              >
                <User className="w-3 h-3" />
                <span>{currentImage.assigned_to_name}</span>
              </div>
            )}
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2">
            {/* Objects count badge */}
            <div
              className="bg-slate-700/50 text-slate-300 px-2 py-1 rounded text-xs font-medium"
              title="Total annotations"
            >
              {annotations.length} {annotations.length === 1 ? "Box" : "Boxes"}
            </div>

            <div className="h-6 w-px bg-slate-700" />

            {/* View controls */}
            <div className="flex items-center gap-1">
              <button
                onClick={() =>
                  showBoxes || showLabels ? hideAll() : showAll()
                }
                className={`p-2 rounded transition-colors ${
                  showBoxes || showLabels
                    ? "bg-blue-600/20 text-blue-400"
                    : "text-slate-400 hover:text-white hover:bg-slate-700"
                }`}
                title="Toggle Annotations (Ctrl+H)"
              >
                {showBoxes || showLabels ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
              </button>
              <button
                onClick={toggleLabels}
                className={`p-2 rounded transition-colors ${
                  showLabels
                    ? "bg-emerald-600/20 text-emerald-400"
                    : "text-slate-400 hover:text-white hover:bg-slate-700"
                }`}
                title="Toggle Labels"
              >
                <Tag className="w-4 h-4" />
              </button>
            </div>

            <div className="h-6 w-px bg-slate-700" />

            {/* Edit controls */}
            <div className="flex items-center gap-1">
              <button
                onClick={undo}
                disabled={!canUndo()}
                className={`p-2 rounded transition-colors ${
                  canUndo()
                    ? "text-white hover:bg-slate-700"
                    : "text-slate-600 cursor-not-allowed"
                }`}
                title="Undo (Ctrl+Z)"
              >
                <Undo className="w-4 h-4" />
              </button>
              <button
                onClick={redo}
                disabled={!canRedo()}
                className={`p-2 rounded transition-colors ${
                  canRedo()
                    ? "text-white hover:bg-slate-700"
                    : "text-slate-600 cursor-not-allowed"
                }`}
                title="Redo (Ctrl+Y)"
              >
                <Redo className="w-4 h-4" />
              </button>
            </div>

            <div className="h-6 w-px bg-slate-700" />

            {/* Save controls */}
            <label
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-300 cursor-pointer"
              title="Automatically save changes"
            >
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-blue-600"
              />
              Auto
            </label>
            <button
              onClick={saveAnnotations}
              disabled={isSaving || !hasUnsavedChanges}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors text-sm ${
                hasUnsavedChanges
                  ? "bg-blue-600 hover:bg-blue-700 text-white"
                  : "bg-slate-700/50 text-slate-500 cursor-not-allowed"
              }`}
              title="Save (Ctrl+S)"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save
            </button>

            {/* Admin/QA actions */}
            {hasAdminAccess() && (
              <>
                <div className="h-6 w-px bg-slate-700" />
                <button
                  onClick={handleVerify}
                  disabled={isVerifying}
                  className="p-2 rounded bg-green-600/10 text-green-500 hover:bg-green-600/20 transition-colors"
                  title="Verify Annotations"
                >
                  {isVerifying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Shield className="w-4 h-4" />
                  )}
                </button>
                <button
                  onClick={() => {
                    // The AI admin's reason is a start for the flag text. The admin can change it.
                    const ai = aiOverlay.data;
                    if (!flagReason && ai && ai.verdict === "flagged" && ai.reason) setFlagReason(ai.reason);
                    setShowFlagModal(true);
                  }}
                  disabled={isVerifying}
                  className="p-2 rounded bg-red-600/10 text-red-500 hover:bg-red-600/20 transition-colors"
                  title="Flag as Wrong"
                >
                  <Flag className="w-4 h-4" />
                </button>
                {currentImage?.status === "skipped" ? (
                  <button
                    onClick={handleUnskip}
                    disabled={isVerifying}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sky-600 text-white hover:bg-sky-500 transition-colors text-xs"
                    title="This image is skipped. Click to put it back into the work lists."
                  >
                    <Undo2 className="w-4 h-4" />
                    Unskip
                  </button>
                ) : (
                  <button
                    onClick={handleSkip}
                    disabled={isVerifying}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sky-600/10 text-sky-400 hover:bg-sky-600/20 transition-colors text-xs"
                    title="Skip: nothing to annotate in this image. It leaves the work lists of the annotators and the reviewers."
                  >
                    <SkipForward className="w-4 h-4" />
                    Skip
                  </button>
                )}
              </>
            )}

            {/* Rectify button for annotators on flagged images */}
            {!hasAdminAccess() &&
              currentImage?.verification_status === "flagged" && (
                <>
                  <div className="h-6 w-px bg-slate-700" />
                  <button
                    onClick={handleRectify}
                    disabled={isVerifying}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-amber-600/10 text-amber-500 hover:bg-amber-600/20 transition-colors text-xs"
                    title="Mark as Rectified"
                  >
                    {isVerifying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Rectify
                  </button>
                </>
              )}

            {/* Delete action */}
            <div className="h-6 w-px bg-slate-700" />
            <button
              onClick={() => handleDeleteImage()}
              className="p-2 rounded text-red-400 hover:bg-red-600/20 transition-colors"
              title="Delete Image"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Canvas Area */}
        <div className="flex-1 relative overflow-hidden">
          {currentImage && (
            <AnnotationCanvas
              image={currentImage}
              annotations={showBoxes ? filteredAnnotations : []}
              showLabels={showLabels}
              selectedId={selectedAnnotationId}
              onSelect={selectAnnotation}
              onBoxCreated={handleBoxCreated}
              onBoxUpdated={updateAnnotation}
              boxStyles={showAI ? aiOverlay.styles.boxStyles : null}
              ghosts={showAI ? aiOverlay.styles.ghosts : null}
            />
          )}

          {/* What the AI admin did to this image: its colours, fixes and tickets. */}
          {currentImage && (
            <AIOverlayPanel
              key={currentImage.id}
              data={aiOverlay.data}
              imageId={currentImage.id}
              selectedId={selectedAnnotationId}
              visible={showAI}
              onToggle={() => setShowAI(!showAI)}
              onChanged={aiOverlay.reload}
              unsaved={hasUnsavedChanges}
              onBoxesChanged={() => loadImage(currentImage.id, true)}
            />
          )}

          {/* Navigation arrows */}
          <button
            onClick={goToPreviousImage}
            disabled={currentImageIndex === 0}
            className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-black/50 hover:bg-black/70 rounded-full text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            onClick={goToNextImage}
            disabled={currentImageIndex >= images.length - 1}
            className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-black/50 hover:bg-black/70 rounded-full text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </div>

        {/* Right Sidebar */}
        {/* Mobile Overlay */}
        {showMobileSettings && (
          <div
            className="md:hidden fixed inset-0 bg-black/50 z-30"
            onClick={() => setShowMobileSettings(false)}
          />
        )}
        <div
          className={`
          fixed md:relative inset-y-0 right-0 bg-slate-800 border-l border-slate-700 flex flex-col z-40 transition-all duration-300 ease-in-out
          ${
            showMobileSettings
              ? "translate-x-0"
              : "translate-x-full md:translate-x-0"
          }
          ${
            isRightSidebarCollapsed
              ? "md:w-10 w-72 overflow-hidden"
              : "md:w-72 w-72"
          }
        `}
        >
          {/* Mobile Header for Sidebar */}
          <div className="md:hidden p-4 border-b border-slate-700 flex items-center justify-between">
            <h3 className="text-white font-medium">Tools & Settings</h3>
            <button
              onClick={() => setShowMobileSettings(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Desktop Collapse Button */}
          <div
            className={`hidden md:flex border-b border-slate-700 ${isRightSidebarCollapsed ? "p-1 justify-center" : "p-2 justify-end"}`}
          >
            <button
              onClick={() =>
                setIsRightSidebarCollapsed(!isRightSidebarCollapsed)
              }
              className="p-2 hover:bg-slate-700 rounded text-slate-400 hover:text-white transition-colors"
              title={
                isRightSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
            >
              {isRightSidebarCollapsed ? (
                <ChevronLeft className="w-5 h-5" />
              ) : (
                <ChevronRight className="w-5 h-5" />
              )}
            </button>
          </div>

          {/* Mobile Operations Row: Visibility & Clear All */}
          <div
            className={`p-4 border-b border-slate-700 grid grid-cols-3 gap-2 ${
              isRightSidebarCollapsed ? "hidden" : "md:hidden"
            }`}
          >
            <button
              onClick={() => (showBoxes || showLabels ? hideAll() : showAll())}
              className={`flex items-center justify-center gap-2 p-2 rounded-lg transition-colors text-sm ${
                showBoxes || showLabels
                  ? "bg-blue-600 text-white"
                  : "bg-slate-700 text-slate-400"
              }`}
            >
              {showBoxes || showLabels ? (
                <>
                  <Eye className="w-4 h-4" />
                  <span>Visible</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-4 h-4" />
                  <span>Hidden</span>
                </>
              )}
            </button>
            <button
              onClick={toggleLabels}
              className={`flex items-center justify-center gap-2 p-2 rounded-lg transition-colors text-sm ${
                showLabels
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-700 text-slate-400"
              }`}
            >
              <Tag className="w-4 h-4" />
              <span>{showLabels ? "Labels" : "No Labels"}</span>
            </button>
            <button
              onClick={clearAnnotations}
              className="flex items-center justify-center gap-2 px-3 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-lg transition-colors text-sm"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear</span>
            </button>
          </div>

          {/* Image List - Primary Focus */}
          <div
            className={`flex-1 overflow-hidden flex flex-col border-b border-slate-700 ${
              isRightSidebarCollapsed ? "hidden" : ""
            }`}
          >
            <div className="p-3 bg-slate-700/30 flex items-center justify-between flex-shrink-0">
              <h3 className="text-white font-semibold text-sm">
                Images (
                {
                  images.filter(
                    (img) =>
                      img.status === "annotated" || img.status === "verified",
                  ).length
                }
                /{totalImagesCount || images.length})
              </h3>
              <button
                onClick={toggleFlaggedOnly}
                disabled={!flaggedOnly && flaggedCount === 0}
                className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors ml-auto mr-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                  flaggedOnly
                    ? "bg-red-600 text-white hover:bg-red-500"
                    : "bg-red-600/20 hover:bg-red-600/30 text-red-400"
                }`}
                title={
                  flaggedOnly
                    ? "Showing only flagged images. Click to show all images."
                    : flaggedCount === 0
                      ? "No flagged images in this batch"
                      : "Show only the images a reviewer flagged"
                }
              >
                <Flag className="w-3.5 h-3.5" />
                {flaggedOnly ? "All images" : `Flagged${flaggedCount ? ` (${flaggedCount})` : ""}`}
              </button>
              <button
                onClick={handleContinueAnnotations}
                className="flex items-center gap-1 px-2 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 rounded text-xs transition-colors"
                title="Jump to first unannotated image"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                Continue
              </button>
            </div>
            <div
              className="flex-1 overflow-y-auto px-3 py-2"
              ref={imageListRef}
            >
              <div className="space-y-1">
                {images.map((img, index) => {
                  // Determine status colors based on both status and verification_status
                  let statusIcon = null;
                  let statusColor = "text-slate-500";

                  if (img.verification_status === "flagged") {
                    // Red for flagged/issues
                    statusIcon = (
                      <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                    );
                    statusColor = "text-red-400";
                  } else if (img.verification_status === "rectified") {
                    // Orange for rectified/QA issues
                    statusIcon = (
                      <AlertTriangle className="w-3.5 h-3.5 text-orange-400 flex-shrink-0" />
                    );
                    statusColor = "text-orange-400";
                  } else if (img.status === "skipped") {
                    statusIcon = (
                      <SkipForward className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
                    );
                    statusColor = "text-sky-400";
                  } else if (img.status === "verified") {
                    // Purple/violet for verified
                    statusIcon = (
                      <CheckCircle2 className="w-3.5 h-3.5 text-violet-400 flex-shrink-0" />
                    );
                    statusColor = "text-violet-400";
                  } else if (img.status === "annotated") {
                    // Green/emerald for annotated (awaiting verification)
                    statusIcon = (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                    );
                    statusColor = "text-emerald-400";
                  } else if (img.status === "being_annotated") {
                    // Amber for being annotated
                    statusIcon = (
                      <Circle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    );
                    statusColor = "text-amber-400";
                  } else {
                    // Gray for inferred/pending
                    statusIcon = (
                      <Circle className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    );
                    statusColor = "text-slate-500";
                  }

                  return (
                    <div
                      key={img.id}
                      ref={(el) => (selectedImageRefs.current[index] = el)}
                      className={`group w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs transition-colors ${
                        index === currentImageIndex
                          ? "bg-blue-600 text-white"
                          : "text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      <button
                        onClick={() => goToImage(index)}
                        className="flex-1 flex items-center gap-2 overflow-hidden"
                      >
                        {/* Status indicator */}
                        {statusIcon}
                        <span className="truncate flex-1 text-left">
                          {img.filename}
                        </span>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteImage(img.id);
                        }}
                        className={`p-1 rounded hover:bg-red-600/30 text-slate-400 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity ${
                          index === currentImageIndex
                            ? "text-white/70 hover:text-white"
                            : ""
                        }`}
                        title="Delete Image"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Annotations List - Collapsible */}
          <div
            className={`border-b border-slate-700 ${
              isRightSidebarCollapsed ? "hidden" : ""
            }`}
          >
            <button
              onClick={() => setIsBoxesPanelExpanded(!isBoxesPanelExpanded)}
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
            >
              <h4 className="text-slate-400 text-xs uppercase tracking-wide">
                Bounding Boxes ({annotations.length})
              </h4>
              {isBoxesPanelExpanded ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {isBoxesPanelExpanded && (
              <div className="px-3 pb-3 overflow-y-auto max-h-48 space-y-1.5">
                {annotations.length === 0 ? (
                  <p className="text-slate-500 text-sm py-2 text-center">
                    No annotations
                  </p>
                ) : (
                  annotations.map((ann, index) => {
                    const hasQualityIssue =
                      ann.quality_status &&
                      ann.quality_status !== "okay" &&
                      ann.quality_status !== "unknown";

                    return (
                      <div
                        key={ann.id}
                        onClick={() => selectAnnotation(ann.id)}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer transition-colors ${
                          selectedAnnotationId === ann.id
                            ? "bg-blue-600/30 border border-blue-500"
                            : "bg-slate-700/50 hover:bg-slate-700 border border-transparent"
                        }`}
                      >
                        <div
                          className="w-3 h-3 rounded flex-shrink-0"
                          style={{ backgroundColor: ann.class_color }}
                        />
                        <span className="flex-1 text-white text-xs truncate">
                          {index + 1}. {ann.class_name}
                        </span>
                        {hasQualityIssue && (
                          <span
                            className="flex-shrink-0"
                            title={`Quality: ${ann.quality_status.replace(
                              "_",
                              " ",
                            )}`}
                          >
                            {ann.quality_status === "blurry" && (
                              <AlertCircle className="w-3 h-3 text-amber-400" />
                            )}
                            {ann.quality_status === "pixelated" && (
                              <AlertCircle className="w-3 h-3 text-orange-400" />
                            )}
                            {ann.quality_status === "small_object" && (
                              <AlertTriangle className="w-3 h-3 text-red-400" />
                            )}
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditAnnotationClass(ann.id);
                          }}
                          className="p-0.5 hover:bg-blue-600/30 rounded text-slate-400 hover:text-blue-400"
                          title="Edit class"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteAnnotation(ann.id);
                          }}
                          className="p-0.5 hover:bg-red-600/30 rounded text-slate-400 hover:text-red-400"
                          title="Delete annotation"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Tools & Filters - Compact */}
          <div
            className={`border-b border-slate-700 ${isRightSidebarCollapsed ? "hidden" : ""}`}
          >
            <div className="p-3 space-y-3">
              {/* Auto Save (Mobile Only) */}
              <label className="md:hidden flex items-center gap-2 text-sm text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-600 bg-slate-700 border-slate-600 focus:ring-blue-600 focus:ring-offset-slate-800"
                />
                Auto Save
              </label>

              {/* Filter by Class */}
              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  Filter
                </label>
                <select
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value)}
                  className="w-full px-2 py-1.5 bg-slate-700 border border-slate-600 rounded text-white text-xs"
                >
                  <option value="all">All Classes</option>
                  {classLabels.map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Clear All - Desktop Only */}
              <button
                onClick={clearAnnotations}
                className="hidden md:flex w-full items-center justify-center gap-2 px-3 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-lg transition-colors text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All
              </button>
            </div>
          </div>

          {/* Keyboard Shortcuts - Desktop Only, Collapsible */}
          <div
            className={`hidden md:block ${isRightSidebarCollapsed ? "md:hidden" : ""}`}
          >
            <button
              onClick={() =>
                setIsShortcutsPanelExpanded(!isShortcutsPanelExpanded)
              }
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
            >
              <h4 className="text-slate-400 text-xs uppercase tracking-wide">
                Shortcuts & Controls
              </h4>
              {isShortcutsPanelExpanded ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {isShortcutsPanelExpanded && (
              <div className="px-3 pb-3">
                <div className="text-xs space-y-1.5 text-slate-400">
                  <div className="flex justify-between">
                    <span className="text-slate-500">A / ←</span>
                    <span>Previous</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">D / →</span>
                    <span>Next</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ctrl+Z</span>
                    <span>Undo</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ctrl+Y</span>
                    <span>Redo</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ctrl+H</span>
                    <span>Toggle Hide</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ctrl+S</span>
                    <span>Save</span>
                  </div>
                  {hasAdminAccess() && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ctrl+E</span>
                      <span>Verify & Next</span>
                    </div>
                  )}
                  <div className="border-t border-slate-700 my-2 pt-2 space-y-1">
                    <div className="text-slate-400 text-[10px] uppercase tracking-wide mb-1">
                      Mouse
                    </div>
                    <div>• Drag: Draw box</div>
                    <div>• Click: Select</div>
                    <div>• Dbl-click+Drag: Move</div>
                    <div>• Shift+Drag: Pan</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Label Picker Modal */}
      {showLabelPicker && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl p-6 w-80">
            <h3 className="text-lg font-semibold mb-4">
              {editingAnnotationId ? "Edit Class" : "Select Class"}
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {classLabels.map((label) => (
                <button
                  key={label.id}
                  onClick={() => handleLabelSelect(label)}
                  className="w-full flex items-center gap-3 p-3 rounded-lg hover:bg-slate-100 transition-colors text-left"
                >
                  <div
                    className="w-6 h-6 rounded"
                    style={{ backgroundColor: label.color }}
                  />
                  <span className="font-medium">{label.name}</span>
                  <span className="text-sm text-slate-500 ml-auto">
                    ID: {label.class_id}
                  </span>
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                setShowLabelPicker(false);
                setPendingBox(null);
                setEditingAnnotationId(null);
              }}
              className="w-full mt-4 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {saveConflict && saveConflict.imageId === currentImage?.id && (
        <MergeConflictDialog conflict={saveConflict} onResolve={resolveConflict} />
      )}

      {/* Flag Modal */}
      {showFlagModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl p-6 w-96">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Flag className="w-5 h-5 text-red-500" />
              Flag Annotation as Wrong
            </h3>
            <p className="text-sm text-slate-600 mb-4">
              Please provide a reason for flagging this annotation. The
              annotator will see this message.
            </p>
            <textarea
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              placeholder="Describe what's wrong with the annotation..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent resize-none"
              rows={4}
            />
            <div className="flex gap-2 mt-4">
              <button
                onClick={handleFlag}
                disabled={isVerifying}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Flagging...
                  </>
                ) : (
                  <>
                    <Flag className="w-4 h-4" />
                    Flag as Wrong
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  setShowFlagModal(false);
                  setFlagReason("");
                }}
                disabled={isVerifying}
                className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Annotation Canvas Component - Complete rewrite with CSS transform-based zoom
// The picture with its boxes, with zoom and pan. Also used by the AI Verification page.
//   readOnly:  boxes can be selected but not drawn, moved or resized. Dragging pans.
//   boxStyles: { box id: { color, tag } } to colour boxes by a review result, not by class.
//   ghosts:    boxes that are not there any more: [{ key, corners: [x1, y1, x2, y2], color, label }]
export function AnnotationCanvas({
  image,
  annotations,
  showLabels,
  selectedId,
  onSelect,
  onBoxCreated,
  onBoxUpdated,
  readOnly = false,
  boxStyles = null,
  ghosts = null,
}) {
  const containerRef = useRef(null);

  // Core state
  const [imageLoaded, setImageLoaded] = useState(false);
  const [naturalWidth, setNaturalWidth] = useState(0);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);

  // Transform state: zoom (1 = 100% = fit to view) and pan (in pixels)
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);

  // Interaction state
  const [mode, setMode] = useState("idle"); // idle, drawing, dragging, resizing, panning
  const [interactionData, setInteractionData] = useState(null);

  // Crosshair state
  const [mousePos, setMousePos] = useState(null);
  const [showCrosshair, setShowCrosshair] = useState(false);

  // Click/drag detection
  const [clickStartPos, setClickStartPos] = useState(null);
  const [lastClickTime, setLastClickTime] = useState(0);
  const DRAG_THRESHOLD = 5; // pixels to move before considering it a drag
  const DOUBLE_CLICK_TIME = 300; // ms for double click detection

  // Fetch image - use direct R2 URL if available, otherwise fall back to blob fetch
  const { imageUrl, isLoading: fetchingImage } = useAuthImage(
    image?.id,
    image?.image_url,
  );

  // Check if image is pre-decoded in cache for instant display
  const isPreDecoded = imagePrefetchCache.isDecoded(image?.id);

  // Get cached dimensions for pre-decoded images (for faster layout)
  const cachedDimensions = imagePrefetchCache.getCachedDimensions(image?.id);

  // ========== Container size tracking ==========
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      setContainerWidth(container.clientWidth);
      setContainerHeight(container.clientHeight);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // ========== All derived calculations in ONE useMemo ==========
  const layout = useMemo(() => {
    // Base scale: scales the image to fit within the container (contain mode)
    let baseScale = 1;
    if (naturalWidth && naturalHeight && containerWidth && containerHeight) {
      baseScale = Math.min(
        containerWidth / naturalWidth,
        containerHeight / naturalHeight,
      );
    }

    // Fitted dimensions (at zoom=1, image fits in container)
    const fittedWidth = naturalWidth * baseScale;
    const fittedHeight = naturalHeight * baseScale;

    // Actual displayed dimensions after zoom
    const displayWidth = fittedWidth * zoom;
    const displayHeight = fittedHeight * zoom;

    // Image position: centered in container, then offset by pan
    const imageX = (containerWidth - displayWidth) / 2 + panX;
    const imageY = (containerHeight - displayHeight) / 2 + panY;

    return {
      baseScale,
      fittedWidth,
      fittedHeight,
      displayWidth,
      displayHeight,
      imageX,
      imageY,
    };
  }, [
    naturalWidth,
    naturalHeight,
    containerWidth,
    containerHeight,
    zoom,
    panX,
    panY,
  ]);

  // Destructure for convenience
  const {
    displayWidth,
    displayHeight,
    imageX,
    imageY,
    fittedWidth,
    fittedHeight,
  } = layout;

  // ========== Reset on image change ==========
  useEffect(() => {
    // For pre-decoded images, use cached dimensions for instant display
    if (isPreDecoded && cachedDimensions) {
      setNaturalWidth(cachedDimensions.width);
      setNaturalHeight(cachedDimensions.height);
      setImageLoaded(true); // Mark as loaded immediately
    } else {
      // Not pre-decoded - reset and wait for onLoad
      setImageLoaded(false);
      setNaturalWidth(0);
      setNaturalHeight(0);
    }

    // Always reset zoom/pan/interaction state on image change
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setMode("idle");
    setInteractionData(null);
    setClickStartPos(null);
    setLastClickTime(0);
  }, [image?.id, imageUrl, isPreDecoded, cachedDimensions]);

  // ========== Image load handler ==========
  const onImageLoad = (e) => {
    const img = e.target;
    setNaturalWidth(img.naturalWidth);
    setNaturalHeight(img.naturalHeight);
    setImageLoaded(true);
  };

  // ========== Helper functions (NOT useCallback - always use fresh values) ==========
  // Convert screen coordinates (relative to container) to normalized image coordinates (0-1)
  const screenToNormalized = (screenX, screenY) => {
    if (displayWidth === 0 || displayHeight === 0) {
      return { x: 0, y: 0 };
    }
    const x = (screenX - imageX) / displayWidth;
    const y = (screenY - imageY) / displayHeight;
    return {
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
    };
  };

  // Get annotation box in screen coordinates
  const getBoxScreen = (ann) => {
    const left = (ann.x_center - ann.width / 2) * displayWidth + imageX;
    const top = (ann.y_center - ann.height / 2) * displayHeight + imageY;
    const width = ann.width * displayWidth;
    const height = ann.height * displayHeight;
    return { left, top, width, height };
  };

  // Hit testing for resize handles
  const getResizeHandle = (screenX, screenY, ann) => {
    const box = getBoxScreen(ann);
    const tolerance = 8;

    const nearLeft = Math.abs(screenX - box.left) < tolerance;
    const nearRight = Math.abs(screenX - (box.left + box.width)) < tolerance;
    const nearTop = Math.abs(screenY - box.top) < tolerance;
    const nearBottom = Math.abs(screenY - (box.top + box.height)) < tolerance;
    const inHorizRange =
      screenX > box.left - tolerance &&
      screenX < box.left + box.width + tolerance;
    const inVertRange =
      screenY > box.top - tolerance &&
      screenY < box.top + box.height + tolerance;

    if (nearLeft && nearTop) return "nw";
    if (nearRight && nearTop) return "ne";
    if (nearLeft && nearBottom) return "sw";
    if (nearRight && nearBottom) return "se";
    if (nearTop && inHorizRange) return "n";
    if (nearBottom && inHorizRange) return "s";
    if (nearLeft && inVertRange) return "w";
    if (nearRight && inVertRange) return "e";

    return null;
  };

  // Hit test for clicking on annotations
  const hitTestAnnotation = (screenX, screenY) => {
    // Find all annotations that contain the click point
    const hitAnnotations = [];

    for (let i = 0; i < annotations.length; i++) {
      const ann = annotations[i];
      const box = getBoxScreen(ann);
      if (
        screenX >= box.left &&
        screenX <= box.left + box.width &&
        screenY >= box.top &&
        screenY <= box.top + box.height
      ) {
        hitAnnotations.push({ ann, area: box.width * box.height });
      }
    }

    // If multiple boxes overlap, return the smallest one (most specific)
    if (hitAnnotations.length > 0) {
      hitAnnotations.sort((a, b) => a.area - b.area);
      return hitAnnotations[0].ann;
    }

    return null;
  };

  // ========== Store current values in ref for wheel handler ==========
  const stateRef = useRef({
    zoom,
    panX,
    panY,
    displayWidth,
    displayHeight,
    fittedWidth,
    fittedHeight,
    containerWidth,
    containerHeight,
  });
  stateRef.current = {
    zoom,
    panX,
    panY,
    displayWidth,
    displayHeight,
    fittedWidth,
    fittedHeight,
    containerWidth,
    containerHeight,
  };

  // ========== Mouse wheel zoom (uses ref to avoid stale closures) ==========
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e) => {
      e.preventDefault();
      if (!naturalWidth || !naturalHeight) return;

      const {
        zoom: currentZoom,
        panX: currentPanX,
        panY: currentPanY,
        displayWidth: dw,
        displayHeight: dh,
        fittedWidth: fw,
        fittedHeight: fh,
        containerWidth: cw,
        containerHeight: ch,
      } = stateRef.current;

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // Zoom factor
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newZoom = Math.max(0.25, Math.min(10, currentZoom * factor));

      // Calculate new display dimensions
      const newDisplayWidth = fw * newZoom;
      const newDisplayHeight = fh * newZoom;

      // Current image position
      const currentImageX = (cw - dw) / 2 + currentPanX;
      const currentImageY = (ch - dh) / 2 + currentPanY;

      // Point on image under cursor (as fraction 0-1)
      const pointX = dw > 0 ? (mouseX - currentImageX) / dw : 0.5;
      const pointY = dh > 0 ? (mouseY - currentImageY) / dh : 0.5;

      // New image position to keep point under cursor
      const newImageX = mouseX - pointX * newDisplayWidth;
      const newImageY = mouseY - pointY * newDisplayHeight;

      // Calculate new pan offset
      const newPanX = newImageX - (cw - newDisplayWidth) / 2;
      const newPanY = newImageY - (ch - newDisplayHeight) / 2;

      setZoom(newZoom);
      setPanX(newPanX);
      setPanY(newPanY);
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [naturalWidth, naturalHeight]);

  // ========== Mouse handlers ==========
  const getMousePos = (e) => {
    const rect = containerRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    const pos = getMousePos(e);

    // Check for resize handle on selected annotation
    if (selectedId && !readOnly) {
      const selectedAnn = annotations.find((a) => a.id === selectedId);
      if (selectedAnn) {
        const handle = getResizeHandle(pos.x, pos.y, selectedAnn);
        if (handle) {
          setMode("resizing");
          setInteractionData({
            handle,
            startPos: pos,
            originalAnn: { ...selectedAnn },
          });
          setClickStartPos(null);
          return;
        }
      }
    }

    // Shift+click to pan
    if (e.shiftKey) {
      setMode("panning");
      setInteractionData({
        startPos: pos,
        startPan: { x: panX, y: panY },
      });
      setClickStartPos(null);
      return;
    }

    // Record click position and wait to see if user drags
    const now = Date.now();
    const isDoubleClick = now - lastClickTime < DOUBLE_CLICK_TIME;
    setLastClickTime(now);

    // Check if clicking on an annotation for potential double-click drag
    const hitAnn = hitTestAnnotation(pos.x, pos.y);

    setClickStartPos({
      pos,
      hitAnn,
      isDoubleClick,
    });
  };

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;
    const pos = getMousePos(e);

    // Update mouse position for crosshair
    setMousePos(pos);
    setShowCrosshair(true);

    // Check if we should transition from waiting to a specific mode
    if (clickStartPos && mode === "idle") {
      const dx = pos.x - clickStartPos.pos.x;
      const dy = pos.y - clickStartPos.pos.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > DRAG_THRESHOLD) {
        // User is dragging - decide what to do
        if (readOnly) {
          // Nothing can be drawn or moved here, so a drag moves the picture.
          setMode("panning");
          setInteractionData({
            startPos: clickStartPos.pos,
            startPan: { x: panX, y: panY },
          });
        } else if (clickStartPos.isDoubleClick && clickStartPos.hitAnn) {
          // Double-click + drag on annotation = move it
          setMode("dragging");
          setInteractionData({
            annId: clickStartPos.hitAnn.id,
            startPos: clickStartPos.pos,
            originalAnn: { ...clickStartPos.hitAnn },
          });
          onSelect(clickStartPos.hitAnn.id);
        } else {
          // Single click + drag = draw new box
          onSelect(null);
          setMode("drawing");
          setInteractionData({
            startPos: clickStartPos.pos,
            currentPos: pos,
          });
        }
        setClickStartPos(null);
      }
      return;
    }

    if (mode === "panning" && interactionData) {
      setPanX(
        interactionData.startPan.x + (pos.x - interactionData.startPos.x),
      );
      setPanY(
        interactionData.startPan.y + (pos.y - interactionData.startPos.y),
      );
      return;
    }

    if (mode === "drawing" && interactionData) {
      setInteractionData({ ...interactionData, currentPos: pos });
      return;
    }

    if (mode === "dragging" && interactionData) {
      const dx = (pos.x - interactionData.startPos.x) / displayWidth;
      const dy = (pos.y - interactionData.startPos.y) / displayHeight;
      const orig = interactionData.originalAnn;

      const newCenterX = Math.max(
        orig.width / 2,
        Math.min(1 - orig.width / 2, orig.x_center + dx),
      );
      const newCenterY = Math.max(
        orig.height / 2,
        Math.min(1 - orig.height / 2, orig.y_center + dy),
      );

      onBoxUpdated(interactionData.annId, {
        x_center: newCenterX,
        y_center: newCenterY,
      });
      return;
    }

    if (mode === "resizing" && interactionData) {
      const { handle, startPos, originalAnn } = interactionData;
      const dx = (pos.x - startPos.x) / displayWidth;
      const dy = (pos.y - startPos.y) / displayHeight;

      let { x_center, y_center, width, height } = originalAnn;

      // Allow resizing to very small boxes (minimum 0.2% of image dimension)
      if (handle.includes("e")) {
        width = Math.max(0.002, originalAnn.width + dx);
        x_center = originalAnn.x_center + dx / 2;
      }
      if (handle.includes("w")) {
        width = Math.max(0.002, originalAnn.width - dx);
        x_center = originalAnn.x_center + dx / 2;
      }
      if (handle.includes("s")) {
        height = Math.max(0.002, originalAnn.height + dy);
        y_center = originalAnn.y_center + dy / 2;
      }
      if (handle.includes("n")) {
        height = Math.max(0.002, originalAnn.height - dy);
        y_center = originalAnn.y_center + dy / 2;
      }

      // Clamp
      x_center = Math.max(width / 2, Math.min(1 - width / 2, x_center));
      y_center = Math.max(height / 2, Math.min(1 - height / 2, y_center));

      onBoxUpdated(selectedId, { x_center, y_center, width, height });
      return;
    }

    // Update cursor
    if (mode === "idle" && readOnly) {
      containerRef.current.style.cursor = hitTestAnnotation(pos.x, pos.y) ? "pointer" : "grab";
      return;
    }
    if (mode === "idle") {
      if (selectedId) {
        const selectedAnn = annotations.find((a) => a.id === selectedId);
        if (selectedAnn) {
          const handle = getResizeHandle(pos.x, pos.y, selectedAnn);
          if (handle) {
            const cursors = {
              nw: "nwse-resize",
              ne: "nesw-resize",
              sw: "nesw-resize",
              se: "nwse-resize",
              n: "ns-resize",
              s: "ns-resize",
              e: "ew-resize",
              w: "ew-resize",
            };
            containerRef.current.style.cursor = cursors[handle];
            return;
          }
        }
      }
      containerRef.current.style.cursor = "crosshair";
    }
  };

  const handleMouseUp = (e) => {
    // Hide crosshair when mouse leaves
    if (e && e.type === "mouseleave") {
      setShowCrosshair(false);
      setMousePos(null);
    }

    // If we have a clickStartPos and didn't enter any mode, it's a click without drag
    if (clickStartPos && mode === "idle") {
      if (clickStartPos.hitAnn) {
        // Clicked on an annotation without dragging - select it
        onSelect(clickStartPos.hitAnn.id);
      } else {
        // Clicked on empty space - deselect
        onSelect(null);
      }
      setClickStartPos(null);
    }

    if (mode === "drawing" && interactionData) {
      const start = screenToNormalized(
        interactionData.startPos.x,
        interactionData.startPos.y,
      );
      const end = screenToNormalized(
        interactionData.currentPos.x,
        interactionData.currentPos.y,
      );

      const width = Math.abs(end.x - start.x);
      const height = Math.abs(end.y - start.y);

      // Allow very small boxes (minimum 0.2% of image dimension)
      if (width > 0.002 && height > 0.002) {
        onBoxCreated({
          x_center: (start.x + end.x) / 2,
          y_center: (start.y + end.y) / 2,
          width,
          height,
        });
      }
    }

    setMode("idle");
    setInteractionData(null);
    setClickStartPos(null);
  };

  // ========== Touch handlers ==========
  const handleTouchStart = (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    handleMouseDown({
      button: 0,
      clientX: touch.clientX,
      clientY: touch.clientY,
      shiftKey: false,
    });
  };

  const handleTouchMove = (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    handleMouseMove({ clientX: touch.clientX, clientY: touch.clientY });
  };

  const handleTouchEnd = (e) => {
    e.preventDefault();
    handleMouseUp();
  };

  // ========== Zoom controls ==========
  const handleZoomIn = () => setZoom((z) => Math.min(10, z * 1.25));
  const handleZoomOut = () => setZoom((z) => Math.max(0.25, z / 1.25));
  const handleZoomReset = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  };

  // ========== Render helpers ==========
  const renderCrosshair = () => {
    if (readOnly || !showCrosshair || !mousePos || mode === "panning") return null;

    return (
      <>
        {/* Vertical line */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-black pointer-events-none z-50"
          style={{ left: mousePos.x }}
        />
        {/* Horizontal line */}
        <div
          className="absolute left-0 right-0 h-0.5 bg-black pointer-events-none z-50"
          style={{ top: mousePos.y }}
        />
        {/* Center dot */}
        <div
          className="absolute w-1.5 h-1.5 bg-black rounded-full pointer-events-none z-50"
          style={{
            left: mousePos.x - 3,
            top: mousePos.y - 3,
          }}
        />
      </>
    );
  };

  const renderDrawingBox = () => {
    if (mode !== "drawing" || !interactionData) return null;

    const { startPos, currentPos } = interactionData;
    const left = Math.min(startPos.x, currentPos.x);
    const top = Math.min(startPos.y, currentPos.y);
    const width = Math.abs(currentPos.x - startPos.x);
    const height = Math.abs(currentPos.y - startPos.y);

    return (
      <div
        className="absolute border-2 border-dashed border-blue-400 bg-blue-400/20 pointer-events-none"
        style={{ left, top, width, height }}
      />
    );
  };

  const renderResizeHandles = (ann) => {
    const box = getBoxScreen(ann);
    const handleClass =
      "absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-sm pointer-events-none";
    const positions = [
      { left: box.left - 6, top: box.top - 6 },
      { left: box.left + box.width - 6, top: box.top - 6 },
      { left: box.left - 6, top: box.top + box.height - 6 },
      { left: box.left + box.width - 6, top: box.top + box.height - 6 },
      { left: box.left + box.width / 2 - 6, top: box.top - 6 },
      { left: box.left + box.width / 2 - 6, top: box.top + box.height - 6 },
      { left: box.left - 6, top: box.top + box.height / 2 - 6 },
      { left: box.left + box.width - 6, top: box.top + box.height / 2 - 6 },
    ];

    return positions.map((pos, i) => (
      <div key={i} className={handleClass} style={pos} />
    ));
  };

  // Display percentage (100% = fit to view)
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative overflow-hidden bg-slate-950"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onMouseEnter={() => setShowCrosshair(true)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Crosshair */}
      {renderCrosshair()}

      {/* Image + Annotations Wrapper - single container for perfect alignment */}
      {imageUrl && displayWidth > 0 && displayHeight > 0 && (
        <div
          className="absolute"
          style={{
            left: imageX,
            top: imageY,
            width: displayWidth,
            height: displayHeight,
          }}
        >
          {/* Image fills the wrapper exactly */}
          <img
            src={imageUrl}
            alt={image.filename}
            onLoad={onImageLoad}
            draggable={false}
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
            style={{
              imageRendering: "-webkit-optimize-contrast",
              WebkitBackfaceVisibility: "hidden",
              backfaceVisibility: "hidden",
            }}
          />

          {/* Annotations - positioned with percentages relative to wrapper */}
          {imageLoaded &&
            annotations.map((ann) => {
              const isSelected = ann.id === selectedId;

              const hasQualityIssue =
                ann.quality_status &&
                ann.quality_status !== "okay" &&
                ann.quality_status !== "unknown";

              const qualityIndicator = hasQualityIssue
                ? {
                    bgColor:
                      ann.quality_status === "blurry"
                        ? "#f59e0b"
                        : ann.quality_status === "pixelated"
                          ? "#f97316"
                          : "#ef4444",
                    text: "⚠",
                  }
                : null;

              // Use percentages for positioning - guaranteed to match image
              const leftPercent = (ann.x_center - ann.width / 2) * 100;
              const topPercent = (ann.y_center - ann.height / 2) * 100;
              const widthPercent = ann.width * 100;
              const heightPercent = ann.height * 100;

              // A review result (of the AI admin) colours the box, not its class.
              const review = boxStyles ? boxStyles[ann.id] : null;
              const boxColor = review?.color || ann.class_color;

              return (
                <div
                  key={ann.id}
                  className={`absolute pointer-events-none ${
                    isSelected ? "border-4" : "border-2"
                  }`}
                  style={{
                    left: `${leftPercent}%`,
                    top: `${topPercent}%`,
                    width: `${widthPercent}%`,
                    height: `${heightPercent}%`,
                    borderColor: boxColor,
                    backgroundColor: review && isSelected ? `${boxColor}26` : undefined,
                  }}
                >
                  {showLabels && (
                    <div
                      className="absolute left-0 flex items-center gap-1"
                      style={{ top: -24 }}
                    >
                      <div
                        className={`px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                          review ? "text-black" : "text-white"
                        }`}
                        style={{ backgroundColor: boxColor }}
                      >
                        {ann.class_name}
                        {review?.tag ? `: ${review.tag}` : ""}
                      </div>
                      {qualityIndicator && (
                        <div
                          className="px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap"
                          style={{ backgroundColor: qualityIndicator.bgColor }}
                          title={`Quality issue: ${ann.quality_status.replace(
                            "_",
                            " ",
                          )}`}
                        >
                          {qualityIndicator.text}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

          {/* Boxes that are gone (deleted by a fix), drawn with a dashed line */}
          {imageLoaded &&
            (ghosts || []).map((ghost) => (
              <div
                key={ghost.key}
                className="absolute pointer-events-none border-2 border-dashed"
                style={{
                  left: `${ghost.corners[0] * 100}%`,
                  top: `${ghost.corners[1] * 100}%`,
                  width: `${(ghost.corners[2] - ghost.corners[0]) * 100}%`,
                  height: `${(ghost.corners[3] - ghost.corners[1]) * 100}%`,
                  borderColor: ghost.color,
                }}
              >
                {showLabels && (
                  <div
                    className="absolute left-0 px-1.5 py-0.5 text-xs font-medium text-black whitespace-nowrap"
                    style={{ top: -24, backgroundColor: ghost.color }}
                  >
                    {ghost.label}
                  </div>
                )}
              </div>
            ))}

          {/* Resize handles - inside the wrapper, using percentages */}
          {imageLoaded &&
            selectedId &&
            !readOnly &&
            (() => {
              const ann = annotations.find((a) => a.id === selectedId);
              if (!ann) return null;

              const boxLeft = (ann.x_center - ann.width / 2) * displayWidth;
              const boxTop = (ann.y_center - ann.height / 2) * displayHeight;
              const boxWidth = ann.width * displayWidth;
              const boxHeight = ann.height * displayHeight;

              const handleClass =
                "absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-sm pointer-events-none";
              const positions = [
                { left: boxLeft - 6, top: boxTop - 6 },
                { left: boxLeft + boxWidth - 6, top: boxTop - 6 },
                { left: boxLeft - 6, top: boxTop + boxHeight - 6 },
                { left: boxLeft + boxWidth - 6, top: boxTop + boxHeight - 6 },
                { left: boxLeft + boxWidth / 2 - 6, top: boxTop - 6 },
                {
                  left: boxLeft + boxWidth / 2 - 6,
                  top: boxTop + boxHeight - 6,
                },
                { left: boxLeft - 6, top: boxTop + boxHeight / 2 - 6 },
                {
                  left: boxLeft + boxWidth - 6,
                  top: boxTop + boxHeight / 2 - 6,
                },
              ];

              return positions.map((pos, i) => (
                <div key={i} className={handleClass} style={pos} />
              ));
            })()}
        </div>
      )}

      {/* Hidden image for loading when displayWidth/Height not ready yet */}
      {imageUrl && (displayWidth === 0 || displayHeight === 0) && (
        <img
          src={imageUrl}
          alt={image.filename}
          onLoad={onImageLoad}
          className="absolute opacity-0 pointer-events-none"
        />
      )}

      {/* Drawing box - stays in container coordinate space */}
      {renderDrawingBox()}

      {/* Zoom controls */}
      <div className="absolute bottom-4 right-4 flex items-center gap-2 bg-black/70 rounded-lg p-2 z-10">
        <button
          onClick={handleZoomOut}
          className="w-8 h-8 flex items-center justify-center text-white hover:bg-white/20 rounded"
          title="Zoom Out"
        >
          <span className="text-lg font-bold">−</span>
        </button>
        <span className="text-white text-sm min-w-[50px] text-center">
          {zoomPercent}%
        </span>
        <button
          onClick={handleZoomIn}
          className="w-8 h-8 flex items-center justify-center text-white hover:bg-white/20 rounded"
          title="Zoom In"
        >
          <span className="text-lg font-bold">+</span>
        </button>
        <button
          onClick={handleZoomReset}
          className="px-2 h-8 flex items-center justify-center text-white hover:bg-white/20 rounded text-sm"
          title="Reset Zoom"
        >
          Reset
        </button>
      </div>

      {/* Pan hint */}
      {zoom > 1 && (
        <div className="absolute top-4 left-4 bg-black/50 text-white text-xs px-2 py-1 rounded z-10">
          {readOnly ? "Drag to move the picture" : "Hold Shift + Drag to pan"}
        </div>
      )}

      {/* Loading overlay - skip for pre-decoded images, show skeleton for others */}
      {(fetchingImage || (!imageLoaded && !isPreDecoded)) && (
        <div className="absolute inset-0 z-20 bg-slate-800 animate-pulse">
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-white/50 animate-spin" />
          </div>
        </div>
      )}
    </div>
  );
}
