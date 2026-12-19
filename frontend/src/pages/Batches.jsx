import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import { batchesAPI, projectsAPI, yoloModelsAPI } from "../services/api";
import {
  uploadFiles,
  discardUploads,
  filesFromDrop,
  ACCEPTED_TYPES,
  extensionOf,
  isVideoFile,
  isCancel as isUploadCancel,
  formatBytes as formatUploadSize,
  formatDuration,
} from "../services/upload";
import { ProjectFormModal } from "./Projects";
import CropDatasetDialog from "../components/CropDatasetDialog";
import { apiErrorText } from "../utils/apiError";
import { AuthImage } from "../hooks/useAuthImage.jsx";
import StreamImportProgress, { formatBytes as formatSize } from "../components/StreamImportProgress";
import {
  Plus,
  FolderOpen,
  Image,
  Clock,
  CheckCircle,
  ExternalLink,
  X,
  Loader2,
  Download,
  FileArchive,
  AlertCircle,
  Upload,
  FileText,
  Video,
  Layers,
  Brain,
  Scissors,
  Play,
  ShieldAlert,
  Edit2,
  Save,
  Cloud,
  Folder,
  ChevronRight,
  KeyRound,
  ArrowLeft,
  FolderInput,
} from "lucide-react";

// The batches of one project. The route is /projects/:projectId.
export default function Batches() {
  const { projectId } = useParams();
  const { hasAdminAccess, isMLEngineer, isDataAdmin, isSuperAdmin } = useAuthStore();
  const [project, setProject] = useState(null);
  const [projectMissing, setProjectMissing] = useState(false);
  const [batches, setBatches] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditProject, setShowEditProject] = useState(false);
  const [showCrops, setShowCrops] = useState(false);
  const [movingBatch, setMovingBatch] = useState(null);
  const [addingTo, setAddingTo] = useState(null); // the batch that gets new data
  const [downloadingBatch, setDownloadingBatch] = useState(null);
  const [editingBatchId, setEditingBatchId] = useState(null);
  const [editingBatchName, setEditingBatchName] = useState("");

  useEffect(() => {
    setIsLoading(true);
    setProjectMissing(false);
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const loadBatches = async () => {
    try {
      const [projectRes, batchesRes] = await Promise.all([
        projectsAPI.getById(projectId),
        batchesAPI.getAll({ project: projectId }),
      ]);
      setProject(projectRes.data);
      setBatches(batchesRes.data);
    } catch (error) {
      console.error("Failed to load batches:", error);
      if (error.response?.status === 404) setProjectMissing(true);
    } finally {
      setIsLoading(false);
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      pending: "bg-slate-100 text-slate-600",
      downloading: "bg-blue-100 text-blue-700",
      extracting: "bg-indigo-100 text-indigo-700",
      processing: "bg-yellow-100 text-yellow-700",
      ready: "bg-green-100 text-green-700",
      in_progress: "bg-purple-100 text-purple-700",
      completed: "bg-emerald-100 text-emerald-700",
      failed: "bg-red-100 text-red-700",
    };
    return colors[status] || "bg-slate-100 text-slate-600";
  };

  const handleBatchCreated = (batch) => {
    setShowCreateModal(false);
    setDownloadingBatch(batch);
  };

  const handleDownloadComplete = () => {
    setDownloadingBatch(null);
    loadBatches();
  };

  const canEdit = isMLEngineer() || isDataAdmin() || isSuperAdmin();

  const handleStartEdit = (batch) => {
    if (!canEdit) return;
    setEditingBatchId(batch.id);
    setEditingBatchName(batch.name);
  };

  const handleCancelEdit = () => {
    setEditingBatchId(null);
    setEditingBatchName("");
  };

  const handleSaveEdit = async (batchId) => {
    if (!editingBatchName.trim()) {
      alert("Batch name cannot be empty");
      return;
    }
    try {
      await batchesAPI.update(batchId, { name: editingBatchName.trim() });
      setEditingBatchId(null);
      setEditingBatchName("");
      loadBatches();
    } catch (error) {
      console.error("Failed to update batch name:", error);
      alert(error.response?.data?.error || "Failed to update batch name");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (projectMissing || !project) {
    return (
      <div className="p-6">
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <FolderOpen className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-800 mb-2">
            {projectMissing ? "Project not found" : "Could not load this project"}
          </h3>
          <p className="text-slate-500 mb-4">
            {projectMissing
              ? "It was deleted, or nothing in it is assigned to you."
              : "Check your connection and reload the page."}
          </p>
          <Link
            to="/projects"
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>All projects</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* Header */}
      <Link
        to="/projects"
        className="inline-flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors py-1 mb-2"
      >
        <ArrowLeft className="w-5 h-5" />
        <span className="font-medium text-sm">All projects</span>
      </Link>
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 group">
            <h1 className="text-2xl font-bold text-slate-800 truncate">
              {project.name}
            </h1>
            {hasAdminAccess() && (
              <button
                onClick={() => setShowEditProject(true)}
                className="p-1 text-slate-400 hover:text-blue-600 rounded transition-colors"
                title="Rename or edit the description"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-slate-500 mt-1">
            {project.description || "The batches of this project"}
          </p>
        </div>
        {hasAdminAccess() && (
          <div className="flex flex-col md:flex-row gap-2 w-full md:w-auto flex-shrink-0">
            {project.task_type !== "classification" && batches.length > 0 && (
              <button
                onClick={() => setShowCrops(true)}
                className="flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-4 py-2.5 rounded-lg transition-colors"
                title="Cut the boxes out of the images and save them as a classification batch"
              >
                <Scissors className="w-5 h-5" />
                <span>Make classification data</span>
              </button>
            )}
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span>New Batch</span>
            </button>
          </div>
        )}
      </div>
      {showCrops && <CropDatasetDialog project={project} onClose={() => setShowCrops(false)} />}

      {/* Batches Grid */}
      {batches.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <FolderOpen className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-800 mb-2">
            No batches in this project yet
          </h3>
          <p className="text-slate-500 mb-4">
            {hasAdminAccess()
              ? "Create a batch here, or move one in from another project."
              : "A batch shows up here when an admin assigns images to you."}
          </p>
          {hasAdminAccess() && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span>Create Batch</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {batches.map((batch) => (
            <Link
              key={batch.id}
              to={`/batches/${batch.id}`}
              className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 hover:shadow-md transition-shadow"
            >
              {/* Image Collage - Show 6 sample images at the top */}
              {batch.total_images > 0 &&
                (batch.status === "ready" ||
                  batch.status === "inferencing" ||
                  batch.status === "in_progress" ||
                  batch.status === "completed") && (
                  <BatchImageCollage batchId={batch.id} />
                )}

              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="p-2 bg-blue-100 rounded-lg flex-shrink-0">
                    <FolderOpen className="w-5 h-5 text-blue-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    {editingBatchId === batch.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingBatchName}
                          onChange={(e) => setEditingBatchName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              handleSaveEdit(batch.id);
                            } else if (e.key === "Escape") {
                              handleCancelEdit();
                            }
                          }}
                          className="flex-1 px-2 py-1 text-sm font-semibold text-slate-800 border border-blue-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveEdit(batch.id)}
                          className="p-1 text-green-600 hover:bg-green-50 rounded transition-colors"
                          title="Save"
                        >
                          <Save className="w-4 h-4" />
                        </button>
                        <button
                          onClick={handleCancelEdit}
                          className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 group">
                        <h3 className="font-semibold text-slate-800 truncate">
                          {batch.name}
                        </h3>
                        {batch.task_type === "classification" && (
                          <span className="text-xs px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 flex-shrink-0">
                            Classification
                          </span>
                        )}
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleStartEdit(batch);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-blue-600 rounded transition-all"
                            title="Edit batch name"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setMovingBatch(batch);
                            }}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-blue-600 rounded transition-all"
                            title="Move to another project"
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && ["ready", "in_progress", "completed"].includes(batch.status) && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setAddingTo(batch);
                            }}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-blue-600 rounded transition-all"
                            title="Add data to this batch"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-slate-500">
                      by {batch.downloaded_by_name || "Unknown"}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-medium flex-shrink-0 ${getStatusColor(
                    batch.status,
                  )}`}
                >
                  {batch.status.replace("_", " ")}
                </span>
              </div>

              {/* Progress message for downloading batches */}
              {[
                "pending",
                "downloading",
                "extracting",
                "processing",
                "splitting_frames",
                "inferencing",
              ].includes(batch.status) && (
                <div className="mb-4 p-3 bg-blue-50 rounded-lg flex items-center justify-between group">
                  <div className="flex items-center gap-2 text-blue-700 overflow-hidden">
                    <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
                    <span className="text-sm truncate">
                      {batch.progress_message || "Processing..."}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      setDownloadingBatch(batch);
                    }}
                    className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline px-2 py-1 rounded hover:bg-blue-100 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    View
                  </button>
                </div>
              )}

              {/* Error message */}
              {batch.status === "failed" && batch.error_message && (
                <div className="mb-4 p-3 bg-red-50 rounded-lg">
                  <div className="flex items-center gap-2 text-red-700">
                    <AlertCircle className="w-4 h-4" />
                    <span className="text-sm truncate">
                      {batch.error_message}
                    </span>
                  </div>
                </div>
              )}

              {/* Stats */}
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="text-center p-2 bg-slate-50 rounded-lg">
                  <Image className="w-4 h-4 text-slate-400 mx-auto mb-1" />
                  <p className="text-sm font-medium">{batch.total_images}</p>
                  <p className="text-xs text-slate-500">Images</p>
                </div>
                <div className="text-center p-2 bg-green-50 rounded-lg">
                  <CheckCircle className="w-4 h-4 text-green-500 mx-auto mb-1" />
                  <p className="text-sm font-medium">
                    {batch.annotated_images}
                  </p>
                  <p className="text-xs text-slate-500">Done</p>
                </div>
                <div className="text-center p-2 bg-amber-50 rounded-lg">
                  <Clock className="w-4 h-4 text-amber-500 mx-auto mb-1" />
                  <p className="text-sm font-medium">
                    {batch.total_images - batch.annotated_images}
                  </p>
                  <p className="text-xs text-slate-500">Pending</p>
                </div>
                {batch.qa_issues !== undefined && batch.qa_issues > 0 && (
                  <div className="text-center p-2 bg-red-50 rounded-lg border border-red-200">
                    <ShieldAlert className="w-4 h-4 text-red-500 mx-auto mb-1" />
                    <p className="text-sm font-medium text-red-700">
                      {batch.qa_issues}
                    </p>
                    <p className="text-xs text-red-600">QA Issues</p>
                  </div>
                )}
              </div>

              {/* Progress bar */}
              <div className="relative pt-1">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-slate-500">
                    Annotation Progress
                  </span>
                  <span className="text-xs font-medium text-slate-700">
                    {batch.progress_percentage}%
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all"
                    style={{ width: `${batch.progress_percentage}%` }}
                  />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <CreateBatchModal
          projectId={project.id}
          projectName={project.name}
          taskType={project.task_type}
          onClose={() => setShowCreateModal(false)}
          onSuccess={handleBatchCreated}
        />
      )}

      {/* Add data to an existing batch: the same window as "New batch" */}
      {addingTo && (
        <CreateBatchModal
          projectId={project.id}
          projectName={project.name}
          taskType={project.task_type}
          addTo={addingTo}
          onClose={() => setAddingTo(null)}
          onSuccess={(job) => {
            setAddingTo(null);
            setDownloadingBatch(job);
          }}
        />
      )}

      {showEditProject && (
        <ProjectFormModal
          project={project}
          onClose={() => setShowEditProject(false)}
          onSaved={(saved) => {
            setShowEditProject(false);
            setProject((prev) => ({ ...prev, ...saved }));
          }}
        />
      )}

      {movingBatch && (
        <MoveBatchModal
          batch={movingBatch}
          onClose={() => setMovingBatch(null)}
          onMoved={() => {
            setMovingBatch(null);
            loadBatches();
          }}
        />
      )}

      {/* Download Progress Modal */}
      {downloadingBatch && (
        <DownloadProgressModal
          batch={downloadingBatch}
          onComplete={handleDownloadComplete}
          onClose={() => {
            setDownloadingBatch(null);
            loadBatches();
          }}
        />
      )}
    </div>
  );
}

// Pick another project for a batch. Exported because the batch page uses it too.
export function MoveBatchModal({ batch, onClose, onMoved }) {
  const [projects, setProjects] = useState(null);
  const [target, setTarget] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    projectsAPI
      .getAll()
      .then((res) => {
        const others = res.data.filter((p) => p.id !== batch.project);
        setProjects(others);
        if (others.length) setTarget(String(others[0].id));
      })
      .catch(() => {
        setProjects([]);
        setError("Could not load the projects.");
      });
  }, [batch.project]);

  const handleMove = async () => {
    if (!target) return;
    setIsSaving(true);
    setError("");
    try {
      const res = await batchesAPI.update(batch.id, { project: parseInt(target) });
      onMoved(res.data);
    } catch (err) {
      setError(apiErrorText(err, "Could not move the batch."));
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
        <h2 className="text-lg font-semibold text-slate-800 mb-1">
          Move "{batch.name}"
        </h2>
        <p className="text-sm text-slate-500 mb-4">
          Now in: {batch.project_name || "no project"}. Images, boxes and
          assignments stay as they are.
        </p>
        {projects === null ? (
          <div className="flex items-center gap-2 text-slate-500 text-sm mb-4">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading projects...</span>
          </div>
        ) : projects.length === 0 ? (
          <p className="text-sm text-slate-600 mb-4">
            {error ? "" : "There is no other project. Create one on the Projects page first."}
          </p>
        ) : (
          <div className="mb-4">
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Move to
            </label>
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleMove}
            disabled={isSaving || !target}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Move</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// `batch` is a new batch, or an "add data" job of a batch. A job has `add_to` (the id of
// the batch that gets the data) and its progress comes from that batch's add_data_status.
export function DownloadProgressModal({ batch, onComplete, onClose }) {
  const navigate = useNavigate();
  const isAddJob = Boolean(batch.add_to);
  const [status, setStatus] = useState(batch.status);
  const [progressMessage, setProgressMessage] = useState(
    batch.progress_message || "Starting...",
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [totalImages, setTotalImages] = useState(0);
  const [totalVideos, setTotalVideos] = useState(batch.total_videos || 0);
  const [batchType, setBatchType] = useState(
    batch.batch_type || "annotated_frames",
  );
  const [progress, setProgress] = useState({});
  const pollRef = useRef(null);

  useEffect(() => {
    // Start polling for status - poll faster for real-time updates
    const pollStatus = async () => {
      try {
        const response = isAddJob
          ? await batchesAPI.getAddDataStatus(batch.add_to, batch.id)
          : await batchesAPI.getDownloadStatus(batch.id);
        const data = response.data;

        setStatus(data.status);
        setProgressMessage(data.progress_message);
        setErrorMessage(data.error_message);
        setTotalImages(data.total_images);
        setTotalVideos(data.total_videos || 0);
        setBatchType(data.batch_type || "annotated_frames");
        setProgress(data.progress || {});

        if (data.status === "ready" || data.status === "in_progress") {
          // Processing complete
          clearInterval(pollRef.current);
          // An add job stays open, so the admin can read how many images were added.
          if (!isAddJob) setTimeout(onComplete, 1500);
        } else if (data.status === "failed") {
          // Processing failed
          clearInterval(pollRef.current);
        }
      } catch (error) {
        console.error("Failed to poll status:", error);
      }
    };

    pollStatus(); // Initial poll
    pollRef.current = setInterval(pollStatus, 500); // Poll every 500ms for real-time updates

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
      }
    };
  }, [batch.id]);

  const getStageInfo = () => {
    switch (status) {
      case "pending":
        return { icon: Clock, text: "Preparing...", color: "text-slate-600" };
      case "downloading":
        return {
          icon: batch.gdrive_link ? Download : Upload,
          text: batch.gdrive_link
            ? "Downloading from Google Drive..."
            : "Processing uploaded file...",
          color: "text-blue-600",
        };
      case "extracting":
        return {
          icon: FileArchive,
          text: "Extracting zip file",
          color: "text-indigo-600",
        };
      case "splitting_frames":
        return {
          icon: Scissors,
          text: "Splitting video frames",
          color: "text-purple-600",
        };
      case "inferencing":
        return {
          icon: Brain,
          text: progress.no_model ? "Saving frames (inference is off)" : "Running YOLO inference",
          color: "text-orange-600",
        };
      case "processing":
        return {
          icon: Image,
          text: "Finalizing batch...",
          color: "text-amber-600",
        };
      case "ready":
        return {
          icon: CheckCircle,
          text: "Complete!",
          color: "text-green-600",
        };
      case "failed":
        return { icon: AlertCircle, text: "Failed", color: "text-red-600" };
      default:
        return {
          icon: Loader2,
          text: "Processing...",
          color: "text-slate-600",
        };
    }
  };

  const stageInfo = getStageInfo();
  const StageIcon = stageInfo.icon;
  const isComplete = status === "ready" || status === "in_progress";
  const isFailed = status === "failed";

  // Define steps based on batch type
  const isVideoProcessing = batchType === "raw_videos";
  const steps = isVideoProcessing
    ? ["downloading", "splitting_frames", "inferencing", "processing", "ready"]
    : ["downloading", "extracting", "processing", "ready"];

  const stepLabels = isVideoProcessing
    ? [
        batch.gdrive_link ? "Download" : "Upload",
        "Split",
        progress.no_model ? "Save" : "Inference",
        "Finalize",
        "Done",
      ]
    : [
        batch.gdrive_link ? "Download" : "Upload",
        "Extract",
        "Process",
        "Ready",
      ];

  // Calculate progress percentages
  const getFrameExtractionProgress = () => {
    if (progress.total_frames_to_extract > 0) {
      return Math.round(
        (progress.total_frames_extracted / progress.total_frames_to_extract) *
          100,
      );
    }
    return 0;
  };

  const getInferenceProgress = () => {
    if (progress.inference_total > 0) {
      return Math.round(
        (progress.inference_done / progress.inference_total) * 100,
      );
    }
    return 0;
  };

  // Handle viewing partial results
  const handleViewPartialResults = () => {
    clearInterval(pollRef.current);
    navigate(`/batches/${batch.id}`);
  };

  // Streaming imports (Cloudflare R2) run every stage at once and have their own view.
  if (progress.pipeline === "stream" || batch.processing_progress?.pipeline === "stream") {
    return (
      <StreamImportProgress
        batch={batch}
        status={status}
        progress={progress}
        errorMessage={errorMessage}
        onComplete={onComplete}
        onClose={onClose}
        onViewPartial={handleViewPartialResults}
        // The frames of an add job reach the batch only at the end.
        hidePartial={isAddJob}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        className={`bg-white text-slate-900 rounded-2xl shadow-2xl w-full ${
          isVideoProcessing ? "max-w-xl" : "max-w-md"
        } overflow-hidden`}
      >
        {/* Header */}
        <div
          className={`p-5 border-b ${
            isVideoProcessing
              ? "bg-violet-600 text-white"
              : "bg-blue-600 text-white"
          }`}
        >
          <h2 className="text-xl font-semibold text-center">{batch.name}</h2>
          {isAddJob && (
            <p className="text-sm text-center text-white/80 mt-1">
              Adding data to this batch
            </p>
          )}
          {isVideoProcessing && (
            <p className="text-sm text-center text-white/80 mt-1">
              <Video className="w-4 h-4 inline mr-1" />
              Video Processing Pipeline
            </p>
          )}
        </div>

        {/* Progress Content */}
        <div className="p-6">
          {/* Animated Icon */}
          <div className="flex justify-center mb-5">
            <div
              className={`relative ${
                !isComplete && !isFailed ? "animate-pulse" : ""
              }`}
            >
              <div
                className={`w-20 h-20 rounded-full flex items-center justify-center ${
                  isComplete
                    ? "bg-green-100"
                    : isFailed
                      ? "bg-red-100"
                      : isVideoProcessing
                        ? "bg-violet-100"
                        : "bg-blue-100"
                }`}
              >
                <StageIcon
                  className={`w-10 h-10 ${stageInfo.color}`}
                  style={{
                    animation:
                      !isComplete && !isFailed
                        ? "spin 2s linear infinite"
                        : "none",
                  }}
                />
              </div>
              {!isComplete && !isFailed && (
                <div
                  className={`absolute inset-0 rounded-full border-4 ${
                    isVideoProcessing ? "border-violet-400" : "border-blue-400"
                  } animate-ping opacity-20`}
                />
              )}
            </div>
          </div>

          {/* Current Status */}
          <div className="text-center mb-4">
            <p className={`text-lg font-semibold ${stageInfo.color}`}>
              {stageInfo.text}
            </p>
            <p className="text-slate-600 mt-1 text-sm font-mono bg-slate-100 px-3 py-1 rounded-full inline-block">
              {progressMessage}
            </p>
          </div>

          {/* Detailed Progress for Video Processing */}
          {isVideoProcessing && !isComplete && !isFailed && (
            <div className="space-y-4 mb-5">
              {/* Current Video */}
              {progress.current_video && status === "splitting_frames" && (
                <div className="bg-purple-50 rounded-lg p-3">
                  <div className="flex justify-between text-sm mb-2">
                    <span className="font-medium text-purple-700">
                      📹 Video {progress.current_video_index || 0} of{" "}
                      {totalVideos || "?"}
                    </span>
                    <span className="text-purple-600 font-mono">
                      {progress.current_video}
                    </span>
                  </div>
                  <div className="h-2 bg-purple-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-purple-600 rounded-full transition-all duration-300"
                      style={{ width: `${getFrameExtractionProgress()}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-purple-600 mt-1">
                    <span>
                      {progress.total_frames_extracted || 0} frames extracted
                    </span>
                    <span>{getFrameExtractionProgress()}%</span>
                  </div>
                </div>
              )}

              {/* Inference Progress */}
              {status === "inferencing" && (
                <div className="bg-orange-50 rounded-lg p-3">
                  <div className="flex justify-between text-sm mb-2">
                    <span className="font-medium text-orange-700">
                      {progress.no_model ? "Saving frames, no model" : "🧠 YOLO Inference"}
                    </span>
                    <span className="text-orange-600 font-mono">
                      {progress.inference_done || 0} /{" "}
                      {progress.inference_total || "?"}
                    </span>
                  </div>
                  <div className="h-2 bg-orange-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-orange-500 rounded-full transition-all duration-300"
                      style={{ width: `${getInferenceProgress()}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-orange-600 mt-1">
                    <span>
                      {progress.no_model
                        ? "Inference is off"
                        : `${progress.total_detections || 0} detections found`}
                    </span>
                    <span>{getInferenceProgress()}%</span>
                  </div>
                  {progress.current_file && (
                    <p className="text-xs text-orange-500 mt-1 truncate">
                      Processing: {progress.current_file}
                    </p>
                  )}
                </div>
              )}

              {/* Images Ready Counter */}
              {progress.images_ready > 0 && (
                <div className="bg-green-50 rounded-lg p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-5 h-5 text-green-600" />
                    <span className="font-medium text-green-700">
                      {progress.images_ready} images ready
                    </span>
                  </div>
                  <button
                    onClick={handleViewPartialResults}
                    className="text-sm text-green-600 hover:text-green-700 font-medium flex items-center gap-1"
                  >
                    View now
                    <Play className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Error Message */}
          {errorMessage && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
              <p className="text-red-600 text-sm">{errorMessage}</p>
            </div>
          )}

          {/* Complete Message */}
          {isComplete && totalImages > 0 && (
            <div className="bg-green-50 border border-green-200 rounded-lg p-4 mb-4 text-center">
              <p className="text-green-700 font-medium text-lg">
                🎉 {totalImages} images ready for annotation!
              </p>
              {progress.total_detections > 0 && (
                <p className="text-green-600 text-sm mt-1">
                  {progress.total_detections} bounding boxes detected
                </p>
              )}
              {progress.elapsed_seconds && (
                <p className="text-green-500 text-xs mt-2">
                  Completed in {Math.round(progress.elapsed_seconds)}s
                </p>
              )}
            </div>
          )}

          {/* Progress Steps */}
          <div className="flex justify-between items-center px-2">
            {steps.map((step, index) => {
              const currentIndex = steps.indexOf(status);
              const isActive = index <= currentIndex;
              const isCurrent = step === status;

              return (
                <div key={step} className="flex items-center">
                  <div
                    className={`w-3 h-3 rounded-full transition-colors ${
                      isActive
                        ? isVideoProcessing
                          ? "bg-violet-600"
                          : "bg-blue-600"
                        : "bg-slate-200"
                    } ${
                      isCurrent && !isComplete
                        ? "animate-pulse ring-4 ring-violet-200"
                        : ""
                    }`}
                  />
                  {index < steps.length - 1 && (
                    <div
                      className={`${
                        isVideoProcessing ? "w-10" : "w-14"
                      } h-0.5 transition-colors ${
                        index < currentIndex
                          ? isVideoProcessing
                            ? "bg-violet-600"
                            : "bg-blue-600"
                          : "bg-slate-200"
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex justify-between px-0 mt-2">
            {stepLabels.map((label, idx) => (
              <span
                key={idx}
                className="text-xs text-slate-500 text-center"
                style={{ width: isVideoProcessing ? "52px" : "55px" }}
              >
                {label}
              </span>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50">
          {isComplete ? (
            <button
              onClick={onComplete}
              className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <CheckCircle className="w-5 h-5" />
              <span>{isAddJob ? "Done" : "View Batch & Start Annotating"}</span>
            </button>
          ) : isFailed ? (
            <button
              onClick={onClose}
              className="w-full flex items-center justify-center gap-2 bg-slate-600 hover:bg-slate-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
              <span>Close</span>
            </button>
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                {isVideoProcessing
                  ? "Processing video data..."
                  : "Processing..."}
              </p>
              {progress.images_ready > 0 && !isAddJob && (
                <button
                  onClick={handleViewPartialResults}
                  className="text-sm text-violet-600 hover:text-violet-700 font-medium"
                >
                  View partial results →
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// The same window creates a new batch, or adds data to an existing one when `addTo`
// ({ id, name }) is given. Adding data uses the same sources and the same import steps.
export function CreateBatchModal({ projectId, projectName, taskType, onClose, onSuccess, addTo = null }) {
  // A classification project takes image batches only. The video and R2 tabs run a
  // detection model on video frames, so they are hidden there.
  const isClassification = taskType === "classification";
  // Add data: leave out images whose file name is already in the batch.
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  // Progress of a file upload: { sent, total, bytesPerSecond, retrying }.
  const [upload, setUpload] = useState(null);
  const uploadAbort = useRef(null);

  // Closing the window stops a running upload and removes its part on the server.
  const close = () => {
    uploadAbort.current?.abort();
    onClose();
  };
  const [activeTab, setActiveTab] = useState("annotated"); // 'annotated' or 'videos'
  const [uploadType, setUploadType] = useState("gdrive"); // 'gdrive' or 'file'
  const [name, setName] = useState("");
  const [gdriveLink, setGdriveLink] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [dropNote, setDropNote] = useState(""); // why some dropped files were left out
  const [dragOver, setDragOver] = useState(false);
  const [classLabels, setClassLabels] = useState([]);
  const [newLabel, setNewLabel] = useState({
    class_id: "",
    name: "",
    color: "#FF6B6B",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [classesText, setClassesText] = useState("");
  const [labelInputMode, setLabelInputMode] = useState("manual"); // 'manual', 'file', 'paste'

  // Video-specific state
  const [extractEveryNFrames, setExtractEveryNFrames] = useState(20);
  const [selectedModel, setSelectedModel] = useState("");
  const [availableModels, setAvailableModels] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(false);

  // Cloudflare R2 import. The bucket keys stay in this state only and are
  // gone when the window closes.
  const [r2Creds, setR2Creds] = useState({
    endpoint: "",
    access_key_id: "",
    secret_access_key: "",
    bucket: "",
  });
  const [r2Selected, setR2Selected] = useState([]);
  const autoName = useRef("");
  const usesModel = activeTab === "videos" || activeTab === "r2";
  // Inference can be switched off: frames then come in with no boxes.
  const [runInference, setRunInference] = useState(true);
  const needsModel = usesModel && runInference;
  const modelId = needsModel && selectedModel ? parseInt(selectedModel) : null;

  // Picking folders fills in the batch name, unless the user typed their own.
  const chooseR2Folders = (prefixes) => {
    setR2Selected(prefixes);
    if (name && name !== autoName.current) return;
    const last = (p) => p.split("/").filter(Boolean).pop() || "";
    const next = prefixes.length
      ? last(prefixes[0]) + (prefixes.length > 1 ? ` + ${prefixes.length - 1} more` : "")
      : "";
    autoName.current = next;
    setName(next);
  };

  // The chosen files belong to one tab (images or videos), so a tab change clears them.
  const switchTab = (tab) => {
    if (upload) return;
    setActiveTab(tab);
    setSelectedFiles([]);
    setDropNote("");
  };

  // Files from the picker or from a drop. Keeps the types this tab can import.
  const addFiles = (list) => {
    if (upload || list.length === 0) return;
    let tab = activeTab === "r2" ? "annotated" : activeTab;
    // Only videos were dropped on the image tab: they belong to Raw Videos.
    if (tab === "annotated" && !isClassification && list.every(isVideoFile)) tab = "videos";
    const moved = tab !== activeTab;
    if (moved) setActiveTab(tab);
    setUploadType("file");

    const allowed = ACCEPTED_TYPES[tab];
    const good = list.filter((file) => file.size > 0 && allowed.includes(extensionOf(file.name)));
    const leftOut = list.length - good.length;
    setDropNote(
      leftOut
        ? `${leftOut} file${leftOut === 1 ? " was" : "s were"} left out. This tab takes: ${allowed
            .map((ext) => `.${ext}`)
            .join(", ")}.${
            tab === "annotated" && list.some(isVideoFile) ? " Videos go in the Raw Videos tab." : ""
          }`
        : "",
    );
    const key = (file) => `${file.webkitRelativePath || file.name}:${file.size}`;
    setSelectedFiles((previous) => {
      const base = moved ? [] : previous;
      const seen = new Set(base.map(key));
      return [...base, ...good.filter((file) => !seen.has(key(file)))].slice(0, 5000);
    });
    // A new batch with no name yet gets the name of the first file.
    if (!addTo && good.length && !name) {
      setName(good[0].name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragOver(false);
    try {
      addFiles(await filesFromDrop(e.dataTransfer));
    } catch (dropError) {
      setDropNote("These files could not be read. Try the file picker.");
    }
  };

  const defaultColors = [
    "#FF6B6B",
    "#4ECDC4",
    "#45B7D1",
    "#96CEB4",
    "#FFEAA7",
    "#DDA0DD",
    "#98D8C8",
    "#F7DC6F",
    "#BB8FCE",
    "#85C1E9",
  ];

  // Load available models when switching to a tab that runs a model
  useEffect(() => {
    if (usesModel && availableModels.length === 0) {
      loadModels();
    }
  }, [activeTab]);

  const loadModels = async () => {
    setModelsLoading(true);
    try {
      const response = await yoloModelsAPI.getActive();
      setAvailableModels(response.data);
      if (response.data.length > 0) {
        setSelectedModel(response.data[0].id.toString());
      }
    } catch (error) {
      console.error("Failed to load models:", error);
    } finally {
      setModelsLoading(false);
    }
  };

  // Parse classes.txt content (one class name per line, line number = class ID)
  const parseClassesText = (text) => {
    const lines = text
      .trim()
      .split("\n")
      .filter((line) => line.trim());
    const labels = lines.map((line, index) => ({
      class_id: index,
      name: line.trim(),
      color: defaultColors[index % defaultColors.length],
    }));
    setClassLabels(labels);
  };

  // Handle file upload
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result;
        if (typeof text === "string") {
          setClassesText(text);
          parseClassesText(text);
        }
      };
      reader.readAsText(file);
    }
  };

  // Handle paste text change
  const handleTextChange = (e) => {
    const text = e.target.value;
    setClassesText(text);
    if (text.trim()) {
      parseClassesText(text);
    } else {
      setClassLabels([]);
    }
  };

  const addLabel = () => {
    if (newLabel.class_id === "" || !newLabel.name) return;

    setClassLabels([
      ...classLabels,
      {
        class_id: parseInt(newLabel.class_id),
        name: newLabel.name,
        color: newLabel.color,
      },
    ]);

    setNewLabel({
      class_id: classLabels.length + 1,
      name: "",
      color: defaultColors[(classLabels.length + 1) % defaultColors.length],
    });
  };

  const removeLabel = (index) => {
    setClassLabels(classLabels.filter((_, i) => i !== index));
  };

  const clearLabels = () => {
    setClassLabels([]);
    setClassesText("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    // Add data: the server imports into a job of the batch. It answers with the job, and
    // the progress window needs the batch's name and id to follow it.
    const batchName = addTo ? addTo.name : name;
    const appendFields = addTo
      ? { append_to: addTo.id, skip_duplicates: skipDuplicates }
      : {};
    const started = (data) =>
      onSuccess(addTo ? { ...data, name: addTo.name, add_to: addTo.id } : data);

    let uploadedIds = null;
    try {
      let response;

      if (needsModel && !selectedModel) {
        setError("Please select a YOLO model");
        setIsLoading(false);
        return;
      }

      if (activeTab === "r2") {
        response = await batchesAPI.importR2Start({
          ...r2Creds,
          prefixes: r2Selected,
          name: batchName,
          project: projectId,
          yolo_model_id: modelId,
          extract_every_n_frames: extractEveryNFrames,
          class_labels: modelId ? [] : classLabels,
          ...appendFields,
        });
        started(response.data);
        return;
      }

      if (uploadType === "file") {
        // The file goes up in pieces first (any size up to 60 GB). The batch call then
        // only names the finished upload.
        if (selectedFiles.length === 0) {
          setError("Choose at least one file.");
          setIsLoading(false);
          return;
        }
        if (selectedFiles.some((file) => file.size > 60 * 1024 ** 3)) {
          setError("One of the files is over 60 GB. Remove it or split it.");
          setIsLoading(false);
          return;
        }
        uploadAbort.current = new AbortController();
        setUpload({
          sent: 0,
          total: selectedFiles.reduce((sum, file) => sum + file.size, 0),
          bytesPerSecond: 0,
        });
        uploadedIds = await uploadFiles(selectedFiles, {
          onProgress: setUpload,
          signal: uploadAbort.current.signal,
        });

        const formData = new FormData();
        formData.append("name", batchName);
        formData.append("project", projectId);
        formData.append("upload_ids", JSON.stringify(uploadedIds));
        formData.append("class_labels", JSON.stringify(classLabels));
        Object.entries(appendFields).forEach(([key, value]) =>
          formData.append(key, value),
        );

        if (activeTab === "videos") {
          // Left out when inference is off: the server then saves frames with no boxes.
          if (modelId) formData.append("yolo_model_id", modelId);
          formData.append("extract_every_n_frames", extractEveryNFrames);
          response = await batchesAPI.createFromVideoFile(formData);
        } else {
          response = await batchesAPI.createFromFile(formData);
        }
      } else {
        if (activeTab === "videos") {
          // Video batch creation
          response = await batchesAPI.createFromVideos({
            name: batchName,
            project: projectId,
            gdrive_link: gdriveLink,
            yolo_model_id: modelId,
            extract_every_n_frames: extractEveryNFrames,
            class_labels: classLabels,
            ...appendFields,
          });
        } else {
          // Annotated frames batch creation
          response = await batchesAPI.create({
            name: batchName,
            project: projectId,
            gdrive_link: gdriveLink,
            class_labels: classLabels,
            ...appendFields,
          });
        }
      }

      started(response.data);
    } catch (err) {
      setUpload(null);
      setIsLoading(false);
      // The files went up but the batch call failed: do not leave them on the server.
      discardUploads(uploadedIds);
      if (isUploadCancel(err)) return;
      const data = err.response?.data;
      setError(
        data?.error ||
          data?.detail ||
          (err.response
            ? addTo
              ? "Failed to add the data"
              : "Failed to create batch"
            : "The upload stopped: the server could not be reached. Check the connection and try again."),
      );
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        className={`bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col ${
          dragOver ? "ring-4 ring-blue-400" : ""
        }`}
        // Files can be dropped anywhere on the window. It switches to Direct Upload.
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
        }}
        onDrop={handleDrop}
      >
        <div className="p-6 border-b border-slate-200 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold">
              {addTo ? "Add Data to Batch" : "Create New Batch"}
            </h2>
            <p className="text-sm text-slate-500 truncate">
              {addTo ? `Batch: ${addTo.name}` : `In project: ${projectName}`}
            </p>
          </div>
          <button
            onClick={close}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        {isClassification && (
          <div className="px-6 py-3 border-b border-slate-200 bg-indigo-50 text-sm text-indigo-800">
            Classification batch: upload a zip of images. If the zip has one folder per class,
            the folder names become the classes and each image gets the class of its folder.
          </div>
        )}
        <div className={`border-b border-slate-200 ${isClassification ? "hidden" : ""}`}>
          <div className="flex">
            <button
              type="button"
              onClick={() => switchTab("annotated")}
              className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
                activeTab === "annotated"
                  ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50/50"
                  : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Layers className="w-4 h-4" />
              Annotated Frames
            </button>
            <button
              type="button"
              onClick={() => switchTab("videos")}
              className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
                activeTab === "videos"
                  ? "text-violet-600 border-b-2 border-violet-600 bg-violet-50/50"
                  : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Video className="w-4 h-4" />
              Raw Videos
            </button>
            <button
              type="button"
              onClick={() => switchTab("r2")}
              className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
                activeTab === "r2"
                  ? "text-orange-600 border-b-2 border-orange-600 bg-orange-50/50"
                  : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
              }`}
              title="Import data from Cloudflare R2 bucket"
            >
              <Cloud className="w-4 h-4" />
              Cloudflare R2
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
              {error}
            </div>
          )}

          {/* Tab Description */}
          {activeTab === "r2" ? (
            <div className="p-3 rounded-lg bg-orange-50 text-orange-800">
              <p className="text-sm">
                <Cloud className="w-4 h-4 inline mr-1" />
                Import videos from a Cloudflare R2 bucket. Paste the bucket
                details, pick one or more folders, and the server downloads
                every video in them, extracts frames and runs the model.
              </p>
            </div>
          ) : (
          <div
            className={`p-3 rounded-lg ${
              activeTab === "videos"
                ? "bg-violet-50 text-violet-700"
                : "bg-blue-50 text-blue-700"
            }`}
          >
            <p className="text-sm">
              {activeTab === "videos" ? (
                <>
                  <Video className="w-4 h-4 inline mr-1" />
                  {runInference
                    ? "Upload raw video files. We'll extract frames, run YOLO inference, and create annotations automatically."
                    : "Upload raw video files. We'll extract frames. No model runs, so the frames come in with no boxes."}
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4 inline mr-1" />
                  {isClassification
                    ? "Upload the images. Label files are not needed."
                    : "Upload pre-annotated images with YOLO format labels."}
                </>
              )}
            </p>
            <p className="text-xs mt-1 opacity-80">
              <FolderOpen className="w-3 h-3 inline mr-1" />
              Supports both Google Drive folders and zip files
            </p>
          </div>
          )}

          {addTo ? (
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-700 space-y-2">
              <p>
                The new images are added to <span className="font-medium">{addTo.name}</span>.
                They arrive unassigned and not started. Work that is already done is not
                changed.
                {!isClassification &&
                  " A class the batch does not have yet is added to its class list."}
              </p>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-blue-600 focus:ring-blue-500 rounded"
                />
                <span>Skip images whose file name is already in this batch</span>
              </label>
            </div>
          ) : (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Batch Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 ${
                activeTab === "videos"
                  ? "focus:ring-violet-500 focus:border-violet-500"
                  : "focus:ring-blue-500 focus:border-blue-500"
              }`}
              placeholder="e.g., Fire Detection Dataset v1"
              required
            />
          </div>
          )}

          {activeTab === "r2" && (
            <R2ImportFields
              creds={r2Creds}
              setCreds={setR2Creds}
              selected={r2Selected}
              setSelected={chooseR2Folders}
            />
          )}

          {/* Source Selection */}
          <div className={activeTab === "r2" ? "hidden" : ""}>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Source Type
            </label>
            <div className="flex gap-4 mb-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="uploadType"
                  value="gdrive"
                  checked={uploadType === "gdrive"}
                  onChange={(e) => setUploadType(e.target.value)}
                  className="w-4 h-4 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700">
                  Google Drive Link
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="uploadType"
                  value="file"
                  checked={uploadType === "file"}
                  onChange={(e) => setUploadType(e.target.value)}
                  className="w-4 h-4 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700">Direct Upload</span>
              </label>
            </div>

            {uploadType === "gdrive" ? (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Google Drive Link
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={gdriveLink}
                    onChange={(e) => setGdriveLink(e.target.value)}
                    className={`w-full px-4 py-2.5 border border-slate-300 rounded-lg pr-10 focus:ring-2 ${
                      activeTab === "videos"
                        ? "focus:ring-violet-500 focus:border-violet-500"
                        : "focus:ring-blue-500 focus:border-blue-500"
                    }`}
                    placeholder="https://drive.google.com/drive/folders/... or /file/d/..."
                    required={activeTab !== "r2" && uploadType === "gdrive"}
                  />
                  <ExternalLink className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {activeTab === "videos"
                    ? "Link to a folder, zip file, or single video (.mp4, .mov, .avi, etc.)"
                    : "Link to a folder or zip file containing images and .txt annotation files"}
                </p>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Upload Files
                </label>
                {/* Drop area. A click opens the file picker. Files can also be dropped
                    anywhere on this window. */}
                <label
                  className={`flex flex-col items-center justify-center gap-1 w-full px-4 py-6 border-2 border-dashed rounded-lg cursor-pointer text-center transition-colors focus-within:ring-2 ${
                    dragOver
                      ? activeTab === "videos"
                        ? "border-violet-500 bg-violet-50"
                        : "border-blue-500 bg-blue-50"
                      : "border-slate-300 bg-slate-50 hover:bg-slate-100"
                  } ${
                    activeTab === "videos" ? "focus-within:ring-violet-500" : "focus-within:ring-blue-500"
                  } ${upload ? "pointer-events-none opacity-60" : ""}`}
                >
                  <Upload className="w-7 h-7 text-slate-400" />
                  <span className="text-sm text-slate-700">
                    Drop files or a folder here, or <span className="font-medium underline">choose files</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    {activeTab === "videos"
                      ? "Videos (.mp4, .avi, .mov, .mkv, .webm) and zips of videos"
                      : isClassification
                        ? "Images (.jpg, .png, .bmp, .webp) and zips of images"
                        : "Images (.jpg, .png, .bmp, .webp), their .txt label files, and zips of both"}
                    . Many files at once are fine. Up to 60 GB per file.
                  </span>
                  <input
                    type="file"
                    multiple
                    disabled={Boolean(upload)}
                    onChange={(e) => {
                      addFiles(Array.from(e.target.files || []));
                      e.target.value = ""; // the same file can be picked again after a remove
                    }}
                    className="sr-only"
                    accept={(ACCEPTED_TYPES[activeTab] || []).map((ext) => `.${ext}`).join(",")}
                  />
                </label>
                {dropNote && (
                  <p className="text-xs text-amber-700 mt-1.5">{dropNote}</p>
                )}
                {selectedFiles.length > 0 && (
                  <div className="mt-2 border border-slate-200 rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      <span>
                        {selectedFiles.length} file{selectedFiles.length === 1 ? "" : "s"},{" "}
                        {formatUploadSize(selectedFiles.reduce((sum, f) => sum + f.size, 0))}
                      </span>
                      {!upload && (
                        <button
                          type="button"
                          onClick={() => setSelectedFiles([])}
                          className="text-red-600 hover:text-red-700 font-medium"
                        >
                          Remove all
                        </button>
                      )}
                    </div>
                    <ul className="max-h-32 overflow-y-auto divide-y divide-slate-100">
                      {selectedFiles.slice(0, 50).map((file, index) => (
                        <li
                          key={`${file.name}-${file.size}-${index}`}
                          className="flex items-center gap-2 px-3 py-1.5 text-xs"
                        >
                          <span className="flex-1 truncate text-slate-700">{file.name}</span>
                          <span
                            className={`flex-shrink-0 ${
                              file.size > 60 * 1024 ** 3 ? "text-red-600" : "text-slate-500"
                            }`}
                          >
                            {formatUploadSize(file.size)}
                            {file.size > 60 * 1024 ** 3 && " (over 60 GB)"}
                          </span>
                          {!upload && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedFiles((files) => files.filter((_, i) => i !== index))
                              }
                              className="p-0.5 text-slate-400 hover:text-red-600 rounded flex-shrink-0"
                              aria-label={`Remove ${file.name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                      {selectedFiles.length > 50 && (
                        <li className="px-3 py-1.5 text-xs text-slate-500">
                          and {selectedFiles.length - 50} more
                        </li>
                      )}
                    </ul>
                  </div>
                )}
                {upload && (
                  <div className="mt-3" role="status" aria-live="polite">
                    <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-300"
                        style={{
                          width: `${Math.min(100, (upload.sent / upload.total) * 100)}%`,
                        }}
                      />
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5">
                      {upload.retrying
                        ? "Connection lost. Trying again..."
                        : `Uploaded ${formatUploadSize(upload.sent)} of ${formatUploadSize(upload.total)} (${Math.floor((upload.sent / upload.total) * 100)}%)${
                            upload.filesTotal > 1
                              ? `, file ${Math.min(upload.filesDone + 1, upload.filesTotal)} of ${upload.filesTotal}`
                              : ""
                          }`}
                      {!upload.retrying && upload.bytesPerSecond > 0 && (
                        <>
                          {" at "}
                          {formatUploadSize(upload.bytesPerSecond)}/s
                          {upload.sent < upload.total &&
                            `, ${formatDuration((upload.total - upload.sent) / upload.bytesPerSecond)} left`}
                        </>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Keep this window open until the upload ends.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Video-specific options (also used by the R2 import) */}
          {usesModel && (
            <>
              {/* Inference on or off */}
              <label className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  role="switch"
                  checked={runInference}
                  onChange={(e) => setRunInference(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-violet-600"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-700">
                    Run a model on the frames
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    {runInference
                      ? "The model draws the first boxes. Annotators correct them."
                      : "No model runs. Frames come in with no boxes, and annotators draw every box. The import is faster."}
                  </span>
                </span>
              </label>

              {/* Model Selection */}
              {runInference && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  YOLO Model for Inference
                </label>
                {modelsLoading ? (
                  <div className="flex items-center gap-2 text-slate-500 py-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-sm">Loading models...</span>
                  </div>
                ) : availableModels.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-700 rounded-lg text-sm">
                    <p>
                      No active models available. Please upload a YOLO model
                      first.
                    </p>
                    <a
                      href="/models"
                      className="text-amber-800 underline font-medium mt-1 inline-block"
                    >
                      Go to Models →
                    </a>
                  </div>
                ) : (
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500"
                    required
                  >
                    {availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name} v{model.version} (.{model.model_type})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              )}

              {/* Frame Extraction Settings */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Extract Every N Frames
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="1"
                    max="60"
                    value={extractEveryNFrames}
                    onChange={(e) =>
                      setExtractEveryNFrames(parseInt(e.target.value))
                    }
                    className="flex-1 accent-violet-600"
                  />
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={extractEveryNFrames}
                    onChange={(e) =>
                      setExtractEveryNFrames(parseInt(e.target.value) || 1)
                    }
                    className="w-20 px-3 py-2 border border-slate-300 rounded-lg text-center focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Higher values = fewer frames extracted. For 30fps video: 30 =
                  1 frame/sec
                </p>
              </div>
            </>
          )}

          {/* Class Labels - Only for annotated frames tab OR optionally for videos.
              Not when adding data: the batch has its class list already. */}
          {(activeTab === "annotated" || (usesModel && !runInference)) && !addTo && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Class Labels (Optional)
              </label>
              <p className="text-xs text-slate-500 mb-3">
                Define labels for your annotation classes. You can also add
                these later.
              </p>

              {/* Input Mode Selector */}
              <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <button
                  type="button"
                  onClick={() => setLabelInputMode("manual")}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    labelInputMode === "manual"
                      ? "bg-blue-100 text-blue-700 border-2 border-blue-500"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  Manual
                </button>
                <div className="flex gap-2 flex-1">
                  <button
                    type="button"
                    onClick={() => setLabelInputMode("file")}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      labelInputMode === "file"
                        ? "bg-blue-100 text-blue-700 border-2 border-blue-500"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                    }`}
                  >
                    <Upload className="w-4 h-4" />
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setLabelInputMode("paste")}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      labelInputMode === "paste"
                        ? "bg-blue-100 text-blue-700 border-2 border-blue-500"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    Paste
                  </button>
                </div>
              </div>

              {/* File Upload Mode */}
              {labelInputMode === "file" && (
                <div className="mb-4">
                  <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed border-slate-300 rounded-lg cursor-pointer bg-slate-50 hover:bg-slate-100 transition-colors">
                    <div className="flex flex-col items-center justify-center pt-4 pb-4">
                      <Upload className="w-8 h-8 text-slate-400 mb-2" />
                      <p className="text-sm text-slate-500">
                        Click to upload{" "}
                        <span className="font-medium">classes.txt</span>
                      </p>
                    </div>
                    <input
                      type="file"
                      accept=".txt"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <p className="text-xs text-slate-500 mt-2">
                    One class name per line. Line number (0-indexed) = Class ID
                  </p>
                </div>
              )}

              {/* Paste Text Mode */}
              {labelInputMode === "paste" && (
                <div className="mb-4">
                  <textarea
                    value={classesText}
                    onChange={handleTextChange}
                    placeholder="Paste classes.txt content here...&#10;&#10;Example:&#10;fire&#10;smoke&#10;person"
                    className="w-full h-32 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none font-mono"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    One class name per line. Line number (0-indexed) = Class ID
                  </p>
                </div>
              )}

              {/* Manual Input Mode - Responsive Grid */}
              {labelInputMode === "manual" && (
                <div className="grid grid-cols-[4rem_1fr] sm:grid-cols-[4rem_1fr_auto_auto] gap-2 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div className="col-span-1">
                    <label className="text-[10px] uppercase font-bold text-slate-400 mb-1 block pl-1">
                      ID
                    </label>
                    <input
                      type="number"
                      value={newLabel.class_id}
                      onChange={(e) =>
                        setNewLabel({ ...newLabel, class_id: e.target.value })
                      }
                      className="w-full px-2 py-2 border border-slate-300 rounded-lg text-sm text-center"
                      placeholder="#"
                      min="0"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="text-[10px] uppercase font-bold text-slate-400 mb-1 block pl-1">
                      Label Name
                    </label>
                    <input
                      type="text"
                      value={newLabel.name}
                      onChange={(e) =>
                        setNewLabel({ ...newLabel, name: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g. Person"
                    />
                  </div>
                  <div className="col-span-1 sm:col-auto">
                    <label className="text-[10px] uppercase font-bold text-slate-400 mb-1 block pl-1">
                      Color
                    </label>
                    <div className="relative">
                      <input
                        type="color"
                        value={newLabel.color}
                        onChange={(e) =>
                          setNewLabel({ ...newLabel, color: e.target.value })
                        }
                        className="w-full sm:w-10 h-[38px] p-1 bg-white border border-slate-300 rounded-lg cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="col-span-1 sm:col-auto flex flex-col justify-end">
                    <button
                      type="button"
                      onClick={addLabel}
                      className="h-[38px] px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1 w-full"
                    >
                      <Plus className="w-4 h-4" />
                      <span className="sm:hidden">Add</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Class Labels Preview */}
              {classLabels.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-200">
                    <span className="text-sm font-medium text-slate-700">
                      {classLabels.length} class
                      {classLabels.length !== 1 ? "es" : ""} defined
                    </span>
                    <button
                      type="button"
                      onClick={clearLabels}
                      className="text-xs text-red-600 hover:text-red-700 font-medium"
                    >
                      Clear All
                    </button>
                  </div>
                  <div className="max-h-40 overflow-y-auto">
                    <div className="space-y-1 p-2">
                      {classLabels.map((label, index) => (
                        <div
                          key={index}
                          className="flex items-center gap-2 p-2 bg-slate-50 rounded-lg hover:bg-slate-100 transition-colors"
                        >
                          <input
                            type="color"
                            value={label.color}
                            onChange={(e) => {
                              const updated = [...classLabels];
                              updated[index].color = e.target.value;
                              setClassLabels(updated);
                            }}
                            className="w-6 h-6 rounded cursor-pointer border-0"
                          />
                          <span className="text-sm font-mono bg-slate-200 px-1.5 py-0.5 rounded">
                            {label.class_id}
                          </span>
                          <span className="text-sm flex-1">{label.name}</span>
                          <button
                            type="button"
                            onClick={() => removeLabel(index)}
                            className="p-1 hover:bg-slate-200 rounded text-slate-500 hover:text-red-600"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={close}
              className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              {upload ? "Cancel upload" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={
                isLoading ||
                (needsModel && !selectedModel) ||
                (activeTab === "r2" && r2Selected.length === 0)
              }
              className={`flex-1 flex items-center justify-center gap-2 text-white px-4 py-2.5 rounded-lg transition-colors disabled:opacity-50 ${
                activeTab === "r2"
                  ? "bg-orange-600 hover:bg-orange-700"
                  : activeTab === "videos"
                  ? "bg-violet-600 hover:bg-violet-700"
                  : "bg-blue-600 hover:bg-blue-700"
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>
                    {upload && upload.sent < upload.total
                      ? "Uploading..."
                      : addTo
                        ? "Adding..."
                        : "Creating..."}
                  </span>
                </>
              ) : addTo ? (
                <>
                  <Plus className="w-5 h-5" />
                  <span>Add to Batch</span>
                </>
              ) : activeTab === "r2" ? (
                <>
                  <Cloud className="w-5 h-5" />
                  <span>Import & Process</span>
                </>
              ) : activeTab === "videos" ? (
                <>
                  <Play className="w-5 h-5" />
                  <span>Process Videos</span>
                </>
              ) : (
                <>
                  <Download className="w-5 h-5" />
                  <span>Download & Create</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Import from Cloudflare R2: bucket credentials and a folder browser.
// The credentials live only in this form's state. They are never saved to the browser
// (no localStorage), never put in a URL, and are dropped when the window closes.
function R2ImportFields({ creds, setCreds, selected, setSelected }) {
  const [prefix, setPrefix] = useState(null); // null = not connected yet
  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState("");

  const browse = async (p) => {
    setLoading(true);
    setBrowseError("");
    try {
      const res = await batchesAPI.importR2Browse({ ...creds, prefix: p });
      setListing(res.data);
      setPrefix(res.data.prefix);
    } catch (err) {
      setBrowseError(err.response?.data?.error || "Could not open the bucket");
    } finally {
      setLoading(false);
    }
  };

  // Changing the credentials means a different bucket: start over.
  const setField = (k, v) => {
    setCreds({ ...creds, [k]: v });
    setPrefix(null);
    setListing(null);
    setSelected([]);
  };

  const toggle = (p) =>
    setSelected(selected.includes(p) ? selected.filter((x) => x !== p) : [...selected, p]);

  const crumbs = (prefix || "").split("/").filter(Boolean);
  const ready = creds.endpoint && creds.access_key_id && creds.secret_access_key && creds.bucket;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3">
        {[
          ["endpoint", "Endpoint", "https://<account_id>.r2.cloudflarestorage.com", "url"],
          ["access_key_id", "Access key ID", "", "text"],
          ["secret_access_key", "Secret access key", "", "password"],
          ["bucket", "Bucket name", "", "text"],
        ].map(([k, label, ph, type]) => (
          <div key={k}>
            <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
            <input
              type={type}
              value={creds[k]}
              onChange={(e) => setField(k, e.target.value)}
              placeholder={ph}
              autoComplete="off"
              spellCheck={false}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500 font-mono text-sm"
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500 flex items-center gap-1">
        <KeyRound className="w-3 h-3" />
        The keys are used only for this import and are not saved anywhere.
      </p>

      {prefix === null ? (
        <button
          type="button"
          disabled={!ready || loading}
          onClick={() => browse("")}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-orange-300 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
          Connect and show folders
        </button>
      ) : (
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          {/* Breadcrumb */}
          <div className="flex items-center flex-wrap gap-1 px-3 py-2 bg-slate-50 text-sm border-b border-slate-200">
            <button type="button" onClick={() => browse("")} className="font-medium text-orange-700 hover:underline">
              {creds.bucket}
            </button>
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                <ChevronRight className="w-3 h-3 text-slate-400" />
                <button
                  type="button"
                  onClick={() => browse(crumbs.slice(0, i + 1).join("/") + "/")}
                  className="text-slate-700 hover:underline"
                >
                  {c}
                </button>
              </span>
            ))}
            {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400 ml-auto" />}
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
            {listing?.folders.map((f) => (
              <div key={f.prefix} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={selected.includes(f.prefix)}
                  onChange={() => toggle(f.prefix)}
                  className="w-4 h-4 accent-orange-600"
                />
                <button
                  type="button"
                  onClick={() => browse(f.prefix)}
                  className="flex-1 flex items-center gap-2 text-left text-sm text-slate-700"
                  title="Open folder"
                >
                  <Folder className="w-4 h-4 text-orange-500" />
                  <span className="truncate">{f.name}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400 ml-auto" />
                </button>
              </div>
            ))}
            {listing?.videos.map((v) => (
              <div key={v.key} className="flex items-center gap-3 px-3 py-2 text-sm text-slate-500">
                <Video className="w-4 h-4 ml-7" />
                <span className="truncate flex-1">{v.name}</span>
                <span className="text-xs">{formatSize(v.size)}</span>
              </div>
            ))}
            {listing && listing.folders.length === 0 && listing.videos.length === 0 && (
              <p className="px-3 py-4 text-sm text-slate-500">This folder is empty.</p>
            )}
          </div>
          {listing?.videos.length > 0 && prefix && (
            <div className="px-3 py-2 border-t border-slate-200 bg-slate-50">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.includes(prefix)}
                  onChange={() => toggle(prefix)}
                  className="w-4 h-4 accent-orange-600"
                />
                Use this whole folder ({listing.videos.length} videos here, plus sub-folders)
              </label>
            </div>
          )}
        </div>
      )}
      {browseError && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{browseError}</div>
      )}
      {selected.length > 0 && (
        <div className="text-sm text-slate-700">
          <span className="font-medium">{selected.length} folder{selected.length === 1 ? "" : "s"} chosen.</span>{" "}
          Every video in them, sub-folders included, goes into one batch.
          <div className="flex flex-wrap gap-1.5 mt-2">
            {selected.map((p) => (
              <span key={p} className="inline-flex items-center gap-1 px-2 py-1 bg-orange-50 text-orange-800 rounded text-xs">
                {p}
                <button type="button" onClick={() => toggle(p)} className="hover:text-orange-950">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Batch Image Collage Component - Show single preview image
// Batch Image Collage Component - Show collage of up to 3 images
function BatchImageCollage({ batchId }) {
  const [sampleImages, setSampleImages] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const loadSampleImages = async () => {
      try {
        setIsLoading(true);
        const response = await batchesAPI.getImages(batchId, {
          page: 1,
          page_size: 3,
        });
        if (response.data.results) {
          setSampleImages(response.data.results);
        }
      } catch (error) {
        console.error("Failed to load sample images:", error);
      } finally {
        setIsLoading(false);
      }
    };

    loadSampleImages();
  }, [batchId]);

  if (isLoading) {
    return (
      <div className="mb-3 h-32 bg-slate-200 rounded-lg animate-pulse grid grid-cols-3 gap-0.5">
        <div className="bg-slate-300" />
        <div className="bg-slate-300" />
        <div className="bg-slate-300" />
      </div>
    );
  }

  if (sampleImages.length === 0) {
    return null;
  }

  return (
    <div className="mb-3 h-32 rounded-lg overflow-hidden grid grid-cols-3 gap-0.5 bg-slate-100">
      {sampleImages.map((img) => (
        <div key={img.id} className="relative w-full h-full bg-slate-200">
          <AuthImage
            imageId={img.id}
            directUrl={img.image_url}
            alt={img.filename}
            className="w-full h-full object-contain"
            loading="lazy"
          />
        </div>
      ))}
      {/* Fill empty slots if less than 3 images */}
      {[...Array(Math.max(0, 3 - sampleImages.length))].map((_, i) => (
        <div key={`empty-${i}`} className="w-full h-full bg-slate-50" />
      ))}
    </div>
  );
}
