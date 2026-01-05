import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useAnnotationStore } from "../stores/annotationStore";
import { useAuthImage } from "../hooks/useAuthImage";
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
} from "lucide-react";

export default function Annotate() {
  const { batchId, imageId } = useParams();
  const navigate = useNavigate();

  const {
    currentBatch,
    images,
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
  } = useAnnotationStore();

  const [showLabelPicker, setShowLabelPicker] = useState(false);
  const [pendingBox, setPendingBox] = useState(null);
  const [filterClass, setFilterClass] = useState("all");
  const [isBoxesPanelExpanded, setIsBoxesPanelExpanded] = useState(true);
  const [isImagesPanelExpanded, setIsImagesPanelExpanded] = useState(true);
  const [showMobileSettings, setShowMobileSettings] = useState(false);

  // Find the first unannotated image index
  const getFirstUnannotatedIndex = () => {
    // Find the last annotated image index
    let lastAnnotatedIndex = -1;
    for (let i = images.length - 1; i >= 0; i--) {
      if (
        images[i].status === "annotated" ||
        images[i].status === "verified" ||
        images[i].status === "completed"
      ) {
        lastAnnotatedIndex = i;
        break;
      }
    }
    // Return the index after the last annotated, or 0 if none found
    // But check sequentially from start to find first unannotated
    for (let i = 0; i < images.length; i++) {
      if (
        images[i].status !== "annotated" &&
        images[i].status !== "verified" &&
        images[i].status !== "completed"
      ) {
        return i;
      }
    }
    return 0; // All annotated, return first
  };

  const handleContinueAnnotations = () => {
    const index = getFirstUnannotatedIndex();
    goToImage(index);
  };

  // Load batch on mount with optional specific image
  useEffect(() => {
    const startImageId = imageId ? parseInt(imageId) : null;
    loadBatch(batchId, startImageId);
  }, [batchId, imageId]);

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
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedAnnotationId) {
          e.preventDefault();
          deleteAnnotation(selectedAnnotationId);
        }
      } else if (e.key === "Escape") {
        selectAnnotation(null);
        setShowLabelPicker(false);
        setPendingBox(null);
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
  ]);

  const handleBoxCreated = (box) => {
    setPendingBox(box);
    setShowLabelPicker(true);
  };

  const handleLabelSelect = (classLabel) => {
    if (pendingBox) {
      addAnnotation({
        ...pendingBox,
        class_label: classLabel.id,
        class_name: classLabel.name,
        class_color: classLabel.color,
        class_id: classLabel.class_id,
      });
    }
    setShowLabelPicker(false);
    setPendingBox(null);
  };

  const handleDeleteImage = async (imgId) => {
    if (
      window.confirm(
        "Are you sure you want to delete this image? This action cannot be undone."
      )
    ) {
      try {
        await deleteImage(imgId || currentImage.id);
      } catch (error) {
        alert("Failed to delete image");
      }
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
          to={`/batches/${batchId}`}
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
              to={`/batches/${batchId}`}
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

            {/* Right: Save Action */}
            <button
              onClick={saveAnnotations}
              disabled={isSaving || !hasUnsavedChanges}
              className={`p-2 rounded-lg transition-colors flex-shrink-0 ${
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

          {/* Row 2: Secondary Toolbar (Stats & Tools) */}
          <div className="flex items-center justify-between px-3 py-2 bg-slate-800/50 border-b border-slate-700/30 gap-2">
            {/* Left: Stats Group */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-slate-400 font-mono text-xs bg-slate-900/50 px-2 py-1 rounded border border-slate-700/50">
                {currentImageIndex + 1}/{images.length}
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
        <div className="hidden md:flex items-center justify-between px-4 py-2">
          <div className="flex items-center gap-4">
            <Link
              to={`/batches/${batchId}`}
              className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden md:inline">Back</span>
            </Link>
            <div className="hidden md:block h-6 w-px bg-slate-700" />
            <div>
              <h1 className="hidden lg:block text-white font-medium">
                {currentBatch?.name}
              </h1>
              <div className="flex items-center gap-3 text-sm">
                <span className="text-slate-400 bg-slate-700/50 px-2 py-0.5 rounded">
                  {currentImageIndex + 1} / {images.length}
                </span>
                <span
                  className="text-slate-300 truncate max-w-[150px] md:max-w-[300px]"
                  title={currentImage?.filename}
                >
                  {currentImage?.filename}
                </span>
                <span className="hidden md:inline text-slate-500 text-xs">
                  ({currentImage?.width} × {currentImage?.height})
                </span>
                <span className="bg-blue-600/20 text-blue-400 px-2 py-0.5 rounded-full text-xs font-semibold border border-blue-500/30">
                  {annotations.length} Objects
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Auto-save toggle */}
            <label className="hidden md:flex items-center gap-2 text-sm text-slate-400">
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600"
              />
              Auto Save
            </label>

            {/* Save button */}
            <button
              onClick={saveAnnotations}
              disabled={isSaving || !hasUnsavedChanges}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${
                hasUnsavedChanges
                  ? "bg-blue-600 hover:bg-blue-700 text-white"
                  : "bg-slate-700 text-slate-400"
              }`}
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isSaving ? (
                "Saving..."
              ) : (
                <span className="hidden md:inline">Save (Ctrl+S)</span>
              )}
            </button>

            {/* Delete Image button */}
            <button
              onClick={() => handleDeleteImage()}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-600/10 text-red-500 hover:bg-red-600/20 transition-colors"
              title="Delete Current Image"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden md:inline">Delete Image</span>
            </button>

            {/* Visibility toggles */}
            <div className="flex items-center gap-1">
              <button
                onClick={() =>
                  showBoxes || showLabels ? hideAll() : showAll()
                }
                className={`hidden md:block p-2 rounded-lg transition-colors ${
                  showBoxes || showLabels
                    ? "bg-blue-600 text-white"
                    : "bg-slate-700 text-slate-400"
                }`}
                title={
                  showBoxes || showLabels
                    ? "Hide Annotations (Ctrl+H)"
                    : "Show Annotations (Ctrl+H)"
                }
              >
                {showBoxes || showLabels ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
              </button>
            </div>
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
            disabled={currentImageIndex === images.length - 1}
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
          fixed md:relative inset-y-0 right-0 w-72 bg-slate-800 border-l border-slate-700 flex flex-col z-40 transition-transform duration-300 ease-in-out
          ${
            showMobileSettings
              ? "translate-x-0"
              : "translate-x-full md:translate-x-0"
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

          {/* Mobile Operations Row: Visibility & Clear All */}
          <div className="md:hidden p-4 border-b border-slate-700 grid grid-cols-2 gap-2">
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
              onClick={clearAnnotations}
              className="flex items-center justify-center gap-2 px-3 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-lg transition-colors text-sm"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear All</span>
            </button>
          </div>

          {/* Tools - Desktop Only */}
          <div className="hidden md:block p-4 border-b border-slate-700">
            <h3 className="text-white font-medium mb-3">Annotations</h3>
            <div className="flex gap-2">
              <button
                onClick={clearAnnotations}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-lg transition-colors text-sm"
              >
                <Trash2 className="w-4 h-4" />
                Clear All
              </button>
            </div>
          </div>

          {/* Filter & Mobile Settings */}
          <div className="p-4 border-b border-slate-700">
            {/* Auto Save (Mobile Only) */}
            <label className="md:hidden flex items-center gap-2 text-sm text-slate-400 mb-4 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 bg-slate-700 border-slate-600 focus:ring-blue-600 focus:ring-offset-slate-800"
              />
              Auto Save Changes
            </label>

            <label className="text-sm text-slate-400 block mb-2">
              Filter by Class
            </label>
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white text-sm"
            >
              <option value="all">All Classes</option>
              {classLabels.map((label) => (
                <option key={label.id} value={label.id}>
                  {label.name}
                </option>
              ))}
            </select>
          </div>

          {/* Annotations List - Collapsible on Desktop, Fixed height on Mobile */}
          <div className="md:border-b md:border-slate-700 flex flex-col h-[25%] md:h-auto border-b border-slate-700 md:border-none">
            <button
              onClick={() => setIsBoxesPanelExpanded(!isBoxesPanelExpanded)}
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors flex-shrink-0"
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
              <div className="px-3 pb-3 overflow-y-auto space-y-1.5 flex-1 md:max-h-48">
                {annotations.length === 0 ? (
                  <p className="text-slate-500 text-sm py-2 text-center">
                    No annotations
                  </p>
                ) : (
                  annotations.map((ann, index) => {
                    const hasQualityIssue = ann.quality_status && 
                      ann.quality_status !== 'okay' && 
                      ann.quality_status !== 'unknown';
                    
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
                            title={`Quality: ${ann.quality_status.replace('_', ' ')}`}
                          >
                            {ann.quality_status === 'blurry' && (
                              <AlertCircle className="w-3 h-3 text-amber-400" />
                            )}
                            {ann.quality_status === 'pixelated' && (
                              <AlertCircle className="w-3 h-3 text-orange-400" />
                            )}
                            {ann.quality_status === 'small_object' && (
                              <AlertTriangle className="w-3 h-3 text-red-400" />
                            )}
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteAnnotation(ann.id);
                          }}
                          className="p-0.5 hover:bg-red-600/30 rounded text-slate-400 hover:text-red-400"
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

          {/* Image List - Collapsible */}
          <div className="flex-1 overflow-hidden flex flex-col h-[75%] md:h-auto">
            <button
              onClick={() => setIsImagesPanelExpanded(!isImagesPanelExpanded)}
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
            >
              <h4 className="text-slate-400 text-xs uppercase tracking-wide">
                Images (
                {
                  images.filter(
                    (img) =>
                      img.status === "annotated" ||
                      img.status === "verified" ||
                      img.status === "completed"
                  ).length
                }
                /{images.length})
              </h4>
              {isImagesPanelExpanded ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {isImagesPanelExpanded && (
              <div className="flex-1 overflow-y-auto px-3 pb-3">
                {/* Continue button */}
                <button
                  onClick={handleContinueAnnotations}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 mb-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 rounded-lg transition-colors text-sm"
                  title="Jump to first unannotated image"
                >
                  <PlayCircle className="w-4 h-4" />
                  Continue
                </button>
                <div className="space-y-1">
                  {images.map((img, index) => {
                    const isAnnotated =
                      img.status === "annotated" ||
                      img.status === "verified" ||
                      img.status === "completed";
                    const isBeingAnnotated = img.status === "being_annotated";
                    return (
                      <div
                        key={img.id}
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
                          {isAnnotated ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                          ) : isBeingAnnotated ? (
                            <Circle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                          )}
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
            )}
          </div>

          {/* Keyboard Shortcuts - Desktop Only */}
          <div className="hidden md:block border-t border-slate-700 p-4">
            <h4 className="text-slate-400 text-xs uppercase tracking-wide mb-2">
              Shortcuts
            </h4>
            <div className="grid grid-cols-2 gap-1 text-xs">
              <span className="text-slate-500">A / ←</span>
              <span className="text-slate-300">Previous</span>
              <span className="text-slate-500">D / →</span>
              <span className="text-slate-300">Next</span>
              <span className="text-slate-500">Ctrl+H</span>
              <span className="text-slate-300">Toggle Hide</span>
              <span className="text-slate-500">Ctrl+S</span>
              <span className="text-slate-300">Save</span>
            </div>
          </div>
        </div>
      </div>

      {/* Label Picker Modal */}
      {showLabelPicker && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl p-6 w-80">
            <h3 className="text-lg font-semibold mb-4">Select Class</h3>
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
              }}
              className="w-full mt-4 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Annotation Canvas Component
function AnnotationCanvas({
  image,
  annotations,
  showLabels,
  selectedId,
  onSelect,
  onBoxCreated,
  onBoxUpdated,
}) {
  const containerRef = useRef(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgSize, setImgSize] = useState({ width: 0, height: 0 });
  const [baseScale, setBaseScale] = useState(1);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState(null);
  const [drawEnd, setDrawEnd] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragTarget, setDragTarget] = useState(null);
  const [isResizing, setIsResizing] = useState(false);
  const [resizeTarget, setResizeTarget] = useState(null);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState(null);

  const imgRef = useRef(null);

  // Fetch image with authentication
  const { imageUrl, isLoading: imageLoading } = useAuthImage(image?.id);

  // Combined scale
  const scale = baseScale * zoomLevel;

  // Calculate displayed dimensions (memoized for consistency)
  const displayedWidth = imgSize.width * scale;
  const displayedHeight = imgSize.height * scale;

  // Calculate base offset (centered)
  const baseOffsetX = containerRef.current
    ? (containerRef.current.clientWidth - displayedWidth) / 2
    : 0;
  const baseOffsetY = containerRef.current
    ? (containerRef.current.clientHeight - displayedHeight) / 2
    : 0;

  const offset = {
    x: baseOffsetX + panOffset.x,
    y: baseOffsetY + panOffset.y,
  };

  // Calculate base scale when image loads
  useEffect(() => {
    if (
      imgLoaded &&
      containerRef.current &&
      imgSize.width > 0 &&
      imgSize.height > 0
    ) {
      const container = containerRef.current;
      const containerWidth = container.clientWidth;
      const containerHeight = container.clientHeight;

      const scaleX = containerWidth / imgSize.width;
      const scaleY = containerHeight / imgSize.height;
      const newScale = Math.min(scaleX, scaleY, 1);

      setBaseScale(newScale);
      setZoomLevel(1);
      setPanOffset({ x: 0, y: 0 });
    }
  }, [imgLoaded, imgSize.width, imgSize.height]);

  // Reset when image changes
  useEffect(() => {
    setImgLoaded(false);
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  }, [image?.id, imageUrl]);

  const handleImageLoad = (e) => {
    setImgSize({
      width: e.target.naturalWidth,
      height: e.target.naturalHeight,
    });
    setImgLoaded(true);
  };

  // Touch handlers to emulate mouse events
  const handleTouchStart = (e) => {
    e.preventDefault(); // Prevent scrolling
    const touch = e.touches[0];
    const mouseEvent = new MouseEvent("mousedown", {
      clientX: touch.clientX,
      clientY: touch.clientY,
      button: 0,
      buttons: 1,
    });
    handleMouseDown(mouseEvent);
  };

  const handleTouchMove = (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    const mouseEvent = new MouseEvent("mousemove", {
      clientX: touch.clientX,
      clientY: touch.clientY,
      button: 0,
      buttons: 1,
    });
    handleMouseMove(mouseEvent);
  };

  const handleTouchEnd = (e) => {
    e.preventDefault();
    const mouseEvent = new MouseEvent("mouseup", {
      button: 0,
      buttons: 0,
    });
    handleMouseUp(mouseEvent);
  };

  // Handle zoom with scroll wheel - zoom toward cursor position
  const handleWheel = useCallback(
    (e) => {
      e.preventDefault();

      if (!containerRef.current || !imgSize.width || !imgSize.height) return;

      const rect = containerRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
      const newZoomLevel = Math.max(0.5, Math.min(5, zoomLevel * zoomFactor));

      const container = containerRef.current;
      const containerWidth = container.clientWidth;
      const containerHeight = container.clientHeight;

      // Current dimensions and offsets
      const currentScale = baseScale * zoomLevel;
      const currentDisplayedWidth = imgSize.width * currentScale;
      const currentDisplayedHeight = imgSize.height * currentScale;
      const currentBaseOffsetX = (containerWidth - currentDisplayedWidth) / 2;
      const currentBaseOffsetY = (containerHeight - currentDisplayedHeight) / 2;
      const currentOffsetX = currentBaseOffsetX + panOffset.x;
      const currentOffsetY = currentBaseOffsetY + panOffset.y;

      // New dimensions and offsets after zoom
      const newScale = baseScale * newZoomLevel;
      const newDisplayedWidth = imgSize.width * newScale;
      const newDisplayedHeight = imgSize.height * newScale;
      const newBaseOffsetX = (containerWidth - newDisplayedWidth) / 2;
      const newBaseOffsetY = (containerHeight - newDisplayedHeight) / 2;

      // Point on image (in normalized 0-1 coordinates) under the cursor
      const imagePointX = (mouseX - currentOffsetX) / currentDisplayedWidth;
      const imagePointY = (mouseY - currentOffsetY) / currentDisplayedHeight;

      // Calculate new pan to keep the same image point under the cursor
      const newOffsetX = mouseX - imagePointX * newDisplayedWidth;
      const newOffsetY = mouseY - imagePointY * newDisplayedHeight;

      const newPanX = newOffsetX - newBaseOffsetX;
      const newPanY = newOffsetY - newBaseOffsetY;

      setZoomLevel(newZoomLevel);
      setPanOffset({ x: newPanX, y: newPanY });
    },
    [zoomLevel, baseScale, imgSize.width, imgSize.height, panOffset]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (container) {
      container.addEventListener("wheel", handleWheel, { passive: false });
      return () => container.removeEventListener("wheel", handleWheel);
    }
  }, [handleWheel]);

  // Convert screen coordinates to normalized coordinates
  const screenToNormalized = useCallback(
    (screenX, screenY) => {
      const x = (screenX - offset.x) / displayedWidth;
      const y = (screenY - offset.y) / displayedHeight;
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    },
    [offset, displayedWidth, displayedHeight]
  );

  // Check if mouse is near a resize handle
  const getResizeHandle = (x, y, ann) => {
    const boxX = (ann.x_center - ann.width / 2) * displayedWidth + offset.x;
    const boxY = (ann.y_center - ann.height / 2) * displayedHeight + offset.y;
    const boxW = ann.width * displayedWidth;
    const boxH = ann.height * displayedHeight;
    const handleSize = 10;

    // Check corners
    if (Math.abs(x - boxX) < handleSize && Math.abs(y - boxY) < handleSize)
      return "nw";
    if (
      Math.abs(x - (boxX + boxW)) < handleSize &&
      Math.abs(y - boxY) < handleSize
    )
      return "ne";
    if (
      Math.abs(x - boxX) < handleSize &&
      Math.abs(y - (boxY + boxH)) < handleSize
    )
      return "sw";
    if (
      Math.abs(x - (boxX + boxW)) < handleSize &&
      Math.abs(y - (boxY + boxH)) < handleSize
    )
      return "se";

    // Check edges
    if (Math.abs(x - boxX) < handleSize && y > boxY && y < boxY + boxH)
      return "w";
    if (Math.abs(x - (boxX + boxW)) < handleSize && y > boxY && y < boxY + boxH)
      return "e";
    if (Math.abs(y - boxY) < handleSize && x > boxX && x < boxX + boxW)
      return "n";
    if (Math.abs(y - (boxY + boxH)) < handleSize && x > boxX && x < boxX + boxW)
      return "s";

    return null;
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;

    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Check if clicking on a resize handle of selected annotation
    if (selectedId) {
      const selectedAnn = annotations.find((a) => a.id === selectedId);
      if (selectedAnn) {
        const handle = getResizeHandle(x, y, selectedAnn);
        if (handle) {
          setIsResizing(true);
          setResizeTarget({
            id: selectedId,
            handle,
            startX: x,
            startY: y,
            original: { ...selectedAnn },
          });
          return;
        }
      }
    }

    // Check if clicking on an annotation
    const clickedAnnotation = annotations.find((ann) => {
      const boxX = (ann.x_center - ann.width / 2) * displayedWidth + offset.x;
      const boxY = (ann.y_center - ann.height / 2) * displayedHeight + offset.y;
      const boxW = ann.width * displayedWidth;
      const boxH = ann.height * displayedHeight;
      return x >= boxX && x <= boxX + boxW && y >= boxY && y <= boxY + boxH;
    });

    if (clickedAnnotation) {
      onSelect(clickedAnnotation.id);
      // Start dragging on single click if already selected
      if (clickedAnnotation.id === selectedId) {
        setIsDragging(true);
        setDragTarget({ id: clickedAnnotation.id, startX: x, startY: y });
      }
    } else if (e.shiftKey || e.button === 1) {
      // Shift+click or middle mouse to pan
      setIsPanning(true);
      setPanStart({ x, y, offsetX: panOffset.x, offsetY: panOffset.y });
    } else {
      onSelect(null);
      setIsDrawing(true);
      setDrawStart({ x, y });
      setDrawEnd({ x, y });
    }
  };

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Handle panning
    if (isPanning && panStart) {
      setPanOffset({
        x: panStart.offsetX + (x - panStart.x),
        y: panStart.offsetY + (y - panStart.y),
      });
      return;
    }

    // Handle resizing
    if (isResizing && resizeTarget) {
      const ann = resizeTarget.original;
      const dx = (x - resizeTarget.startX) / displayedWidth;
      const dy = (y - resizeTarget.startY) / displayedHeight;

      let newX = ann.x_center;
      let newY = ann.y_center;
      let newW = ann.width;
      let newH = ann.height;

      const handle = resizeTarget.handle;

      if (handle.includes("e")) {
        newW = Math.max(0.02, ann.width + dx);
        newX = ann.x_center + dx / 2;
      }
      if (handle.includes("w")) {
        newW = Math.max(0.02, ann.width - dx);
        newX = ann.x_center + dx / 2;
      }
      if (handle.includes("s")) {
        newH = Math.max(0.02, ann.height + dy);
        newY = ann.y_center + dy / 2;
      }
      if (handle.includes("n")) {
        newH = Math.max(0.02, ann.height - dy);
        newY = ann.y_center + dy / 2;
      }

      // Clamp values
      newX = Math.max(newW / 2, Math.min(1 - newW / 2, newX));
      newY = Math.max(newH / 2, Math.min(1 - newH / 2, newY));

      onBoxUpdated(resizeTarget.id, {
        x_center: newX,
        y_center: newY,
        width: newW,
        height: newH,
      });
      return;
    }

    if (isDrawing && drawStart) {
      setDrawEnd({ x, y });
    }

    if (isDragging && dragTarget) {
      const ann = annotations.find((a) => a.id === dragTarget.id);
      if (ann) {
        const dx = (x - dragTarget.startX) / displayedWidth;
        const dy = (y - dragTarget.startY) / displayedHeight;

        onBoxUpdated(dragTarget.id, {
          x_center: Math.max(
            ann.width / 2,
            Math.min(1 - ann.width / 2, ann.x_center + dx)
          ),
          y_center: Math.max(
            ann.height / 2,
            Math.min(1 - ann.height / 2, ann.y_center + dy)
          ),
        });

        setDragTarget({ ...dragTarget, startX: x, startY: y });
      }
    }

    // Update cursor based on hover
    if (!isDrawing && !isDragging && !isResizing && selectedId) {
      const selectedAnn = annotations.find((a) => a.id === selectedId);
      if (selectedAnn) {
        const handle = getResizeHandle(x, y, selectedAnn);
        if (handle) {
          const cursors = {
            nw: "nw-resize",
            ne: "ne-resize",
            sw: "sw-resize",
            se: "se-resize",
            n: "n-resize",
            s: "s-resize",
            e: "e-resize",
            w: "w-resize",
          };
          containerRef.current.style.cursor = cursors[handle];
          return;
        }
      }
    }
    containerRef.current.style.cursor = "crosshair";
  };

  const handleMouseUp = () => {
    if (isDrawing && drawStart && drawEnd) {
      const start = screenToNormalized(drawStart.x, drawStart.y);
      const end = screenToNormalized(drawEnd.x, drawEnd.y);

      const width = Math.abs(end.x - start.x);
      const height = Math.abs(end.y - start.y);

      if (width > 0.01 && height > 0.01) {
        const x_center = (start.x + end.x) / 2;
        const y_center = (start.y + end.y) / 2;
        onBoxCreated({ x_center, y_center, width, height });
      }
    }

    setIsDrawing(false);
    setDrawStart(null);
    setDrawEnd(null);
    setIsDragging(false);
    setDragTarget(null);
    setIsResizing(false);
    setResizeTarget(null);
    setIsPanning(false);
    setPanStart(null);
  };

  // Zoom controls
  const handleZoomIn = () => setZoomLevel((prev) => Math.min(5, prev * 1.2));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(0.5, prev / 1.2));
  const handleZoomReset = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  };

  // Render drawing box
  const renderDrawingBox = () => {
    if (!isDrawing || !drawStart || !drawEnd) return null;

    const x = Math.min(drawStart.x, drawEnd.x);
    const y = Math.min(drawStart.y, drawEnd.y);
    const w = Math.abs(drawEnd.x - drawStart.x);
    const h = Math.abs(drawEnd.y - drawStart.y);

    return (
      <div
        className="absolute border-2 border-dashed border-blue-400 bg-blue-400/20 pointer-events-none"
        style={{ left: x, top: y, width: w, height: h }}
      />
    );
  };

  // Render resize handles for selected annotation
  const renderResizeHandles = (ann) => {
    const boxX = (ann.x_center - ann.width / 2) * displayedWidth + offset.x;
    const boxY = (ann.y_center - ann.height / 2) * displayedHeight + offset.y;
    const boxW = ann.width * displayedWidth;
    const boxH = ann.height * displayedHeight;

    const handleStyle =
      "absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-sm pointer-events-none";

    return (
      <>
        {/* Corners */}
        <div
          className={handleStyle}
          style={{ left: boxX - 6, top: boxY - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX + boxW - 6, top: boxY - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX - 6, top: boxY + boxH - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX + boxW - 6, top: boxY + boxH - 6 }}
        />
        {/* Edges */}
        <div
          className={handleStyle}
          style={{ left: boxX + boxW / 2 - 6, top: boxY - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX + boxW / 2 - 6, top: boxY + boxH - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX - 6, top: boxY + boxH / 2 - 6 }}
        />
        <div
          className={handleStyle}
          style={{ left: boxX + boxW - 6, top: boxY + boxH / 2 - 6 }}
        />
      </>
    );
  };

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative overflow-hidden bg-slate-950"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Image */}
      {imageUrl && (
        <img
          ref={imgRef}
          src={imageUrl}
          alt={image.filename}
          onLoad={handleImageLoad}
          className="absolute pointer-events-none"
          style={{
            left: offset.x,
            top: offset.y,
            width: displayedWidth,
            height: displayedHeight,
          }}
          draggable={false}
        />
      )}

      {/* Annotations */}
      {imgLoaded &&
        annotations.map((ann) => {
          const x = (ann.x_center - ann.width / 2) * displayedWidth + offset.x;
          const y =
            (ann.y_center - ann.height / 2) * displayedHeight + offset.y;
          const w = ann.width * displayedWidth;
          const h = ann.height * displayedHeight;

          const isSelected = ann.id === selectedId;

          const hasQualityIssue = ann.quality_status && 
            ann.quality_status !== 'okay' && 
            ann.quality_status !== 'unknown';
          
          // Get quality indicator with proper color
          const getQualityIndicator = () => {
            if (!hasQualityIssue) return null;
            
            let bgColor, text;
            if (ann.quality_status === 'blurry') {
              bgColor = '#f59e0b'; // amber-500
              text = '⚠';
            } else if (ann.quality_status === 'pixelated') {
              bgColor = '#f97316'; // orange-500
              text = '⚠';
            } else if (ann.quality_status === 'small_object') {
              bgColor = '#ef4444'; // red-500
              text = '⚠';
            }
            
            return { bgColor, text };
          };
          
          const qualityIndicator = getQualityIndicator();

          return (
            <div
              key={ann.id}
              className={`absolute border-2 ${
                isSelected ? "border-4" : ""
              } pointer-events-none`}
              style={{
                left: x,
                top: y,
                width: w,
                height: h,
                borderColor: ann.class_color,
                backgroundColor: `${ann.class_color}20`,
              }}
            >
              {showLabels && (
                <div className="absolute left-0 top-0 flex items-center gap-1" style={{ top: -24 }}>
                  {/* Class label */}
                  <div
                    className="px-1.5 py-0.5 text-xs font-medium text-white whitespace-nowrap"
                    style={{
                      backgroundColor: ann.class_color,
                    }}
                  >
                    {ann.class_name}
                  </div>
                  {/* Quality warning badge */}
                  {qualityIndicator && (
                    <div
                      className="px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap"
                      style={{
                        backgroundColor: qualityIndicator.bgColor,
                      }}
                      title={`Quality issue: ${ann.quality_status.replace('_', ' ')}`}
                    >
                      {qualityIndicator.text}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

      {/* Resize handles for selected annotation */}
      {imgLoaded &&
        selectedId &&
        annotations.find((a) => a.id === selectedId) &&
        renderResizeHandles(annotations.find((a) => a.id === selectedId))}

      {/* Drawing box */}
      {renderDrawingBox()}

      {/* Zoom controls */}
      <div className="absolute bottom-4 right-4 flex items-center gap-2 bg-black/70 rounded-lg p-2">
        <button
          onClick={handleZoomOut}
          className="w-8 h-8 flex items-center justify-center text-white hover:bg-white/20 rounded"
          title="Zoom Out"
        >
          <span className="text-lg font-bold">−</span>
        </button>
        <span className="text-white text-sm min-w-[50px] text-center">
          {Math.round(scale * 100)}%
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
      {zoomLevel > 1 && (
        <div className="absolute top-4 left-4 bg-black/50 text-white text-xs px-2 py-1 rounded">
          Hold Shift + Drag to pan
        </div>
      )}

      {/* Loading overlay */}
      {(imageLoading || !imgLoaded) && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-white animate-spin" />
        </div>
      )}
    </div>
  );
}
