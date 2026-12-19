import { useState, useEffect } from "react";
import { useAuthStore } from "../stores/authStore";
import { yoloModelsAPI } from "../services/api";
import {
  Plus,
  Brain,
  Upload,
  X,
  Loader2,
  CheckCircle,
  XCircle,
  Trash2,
  ToggleLeft,
  ToggleRight,
  FileText,
  Tag,
  Calendar,
  HardDrive,
  Edit2,
  Save,
} from "lucide-react";

export default function Models() {
  const { hasAdminAccess, isMLEngineer, isDataAdmin } = useAuthStore();
  const [models, setModels] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [selectedModel, setSelectedModel] = useState(null);
  const [editingModelId, setEditingModelId] = useState(null);
  const [editingModelName, setEditingModelName] = useState("");

  useEffect(() => {
    loadModels();
  }, []);

  const loadModels = async () => {
    try {
      const response = await yoloModelsAPI.getAll();
      setModels(response.data);
    } catch (error) {
      console.error("Failed to load models:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleActive = async (model) => {
    try {
      await yoloModelsAPI.toggleActive(model.id);
      loadModels();
    } catch (error) {
      console.error("Failed to toggle model:", error);
    }
  };

  const handleDelete = async (model) => {
    if (
      !confirm(
        `Are you sure you want to delete "${model.name} v${model.version}"?`
      )
    ) {
      return;
    }
    try {
      await yoloModelsAPI.delete(model.id);
      loadModels();
    } catch (error) {
      console.error("Failed to delete model:", error);
    }
  };

  const canEdit = isMLEngineer() || isDataAdmin();

  const handleStartEdit = (model) => {
    if (!canEdit) return;
    setEditingModelId(model.id);
    setEditingModelName(model.name);
  };

  const handleCancelEdit = () => {
    setEditingModelId(null);
    setEditingModelName("");
  };

  const handleSaveEdit = async (modelId) => {
    if (!editingModelName.trim()) {
      alert("Model name cannot be empty");
      return;
    }
    try {
      await yoloModelsAPI.update(modelId, { name: editingModelName.trim() });
      setEditingModelId(null);
      setEditingModelName("");
      loadModels();
    } catch (error) {
      console.error("Failed to update model name:", error);
      alert(error.response?.data?.error || "Failed to update model name");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-violet-600/30 border-t-violet-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">YOLO Models</h1>
          <p className="text-slate-500 mt-1">
            Manage your inference models with version control
          </p>
        </div>
        {hasAdminAccess() && (
          <button
            onClick={() => setShowUploadModal(true)}
            className="flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-lg transition-colors w-full md:w-auto"
          >
            <Plus className="w-5 h-5" />
            <span>Upload Model</span>
          </button>
        )}
      </div>

      {/* Models Grid */}
      {models.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <Brain className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-800 mb-2">
            No models yet
          </h3>
          <p className="text-slate-500 mb-4">
            Upload your first YOLO model to start processing raw videos
          </p>
          {hasAdminAccess() && (
            <button
              onClick={() => setShowUploadModal(true)}
              className="inline-flex items-center gap-2 bg-violet-600 hover:bg-violet-700 text-white px-4 py-2 rounded-lg transition-colors"
            >
              <Upload className="w-5 h-5" />
              <span>Upload Model</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {models.map((model) => (
            <div
              key={model.id}
              className={`bg-white rounded-xl shadow-sm border p-5 transition-all ${
                model.is_active
                  ? "border-violet-200 ring-2 ring-violet-100"
                  : "border-slate-200 opacity-75"
              }`}
            >
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2 rounded-lg ${
                      model.is_active ? "bg-violet-100" : "bg-slate-100"
                    }`}
                  >
                    <Brain
                      className={`w-5 h-5 ${
                        model.is_active ? "text-violet-600" : "text-slate-400"
                      }`}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    {editingModelId === model.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingModelName}
                          onChange={(e) => setEditingModelName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              handleSaveEdit(model.id);
                            } else if (e.key === "Escape") {
                              handleCancelEdit();
                            }
                          }}
                          className="flex-1 px-2 py-1 text-sm font-semibold text-slate-800 border border-violet-300 rounded focus:outline-none focus:ring-2 focus:ring-violet-500"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveEdit(model.id)}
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
                          {model.name}
                        </h3>
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleStartEdit(model);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-violet-600 rounded transition-all"
                            title="Edit model name"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                        v{model.version}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          model.model_type === "pt"
                            ? "bg-orange-100 text-orange-700"
                            : "bg-blue-100 text-blue-700"
                        }`}
                      >
                        .{model.model_type}
                      </span>
                      {model.task === "classify" && (
                        <span
                          className="px-2 py-0.5 rounded text-xs font-medium bg-violet-100 text-violet-700"
                          title="Gives a whole image one class. It is not offered for finding boxes in a batch."
                        >
                          Classifier
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {model.is_active ? (
                    <CheckCircle className="w-5 h-5 text-green-500" />
                  ) : (
                    <XCircle className="w-5 h-5 text-slate-300" />
                  )}
                </div>
              </div>

              {/* Model Info */}
              <div className="space-y-2 mb-4">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Calendar className="w-4 h-4" />
                  <span>{new Date(model.created_at).toLocaleDateString()}</span>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <HardDrive className="w-4 h-4" />
                  <span>{model.file_size_display || "Unknown"}</span>
                </div>
                {model.class_names && model.class_names.length > 0 && (
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Tag className="w-4 h-4" />
                    <span>{model.class_names.length} classes</span>
                  </div>
                )}
              </div>

              {/* Class Names Preview */}
              {model.class_names && model.class_names.length > 0 && (
                <div className="mb-4 p-2 bg-slate-50 rounded-lg">
                  <div className="flex flex-wrap gap-1">
                    {model.class_names.slice(0, 5).map((name, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 bg-white border border-slate-200 rounded text-xs"
                      >
                        {name}
                      </span>
                    ))}
                    {model.class_names.length > 5 && (
                      <span className="px-2 py-0.5 text-slate-400 text-xs">
                        +{model.class_names.length - 5} more
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Actions */}
              {hasAdminAccess() && (
                <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                  <button
                    onClick={() => handleToggleActive(model)}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      model.is_active
                        ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        : "bg-green-100 text-green-700 hover:bg-green-200"
                    }`}
                  >
                    {model.is_active ? (
                      <>
                        <ToggleRight className="w-4 h-4" />
                        Deactivate
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="w-4 h-4" />
                        Activate
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => setSelectedModel(model)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-sm font-medium text-slate-600 transition-colors"
                  >
                    <FileText className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(model)}
                    className="px-3 py-2 bg-red-100 hover:bg-red-200 rounded-lg text-sm font-medium text-red-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <UploadModelModal
          onClose={() => setShowUploadModal(false)}
          onSuccess={() => {
            setShowUploadModal(false);
            loadModels();
          }}
        />
      )}

      {/* Model Details Modal */}
      {selectedModel && (
        <ModelDetailsModal
          model={selectedModel}
          onClose={() => setSelectedModel(null)}
          onUpdate={loadModels}
        />
      )}
    </div>
  );
}

function UploadModelModal({ onClose, onSuccess }) {
  const [name, setName] = useState("");
  const [version, setVersion] = useState("1.0");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [classNames, setClassNames] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (
        droppedFile.name.endsWith(".pt") ||
        droppedFile.name.endsWith(".onnx")
      ) {
        setFile(droppedFile);
        if (!name) {
          // Auto-fill name from filename
          const baseName = droppedFile.name.replace(/\.(pt|onnx)$/, "");
          setName(baseName);
        }
      } else {
        setError("Only .pt and .onnx files are supported");
      }
    }
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      if (!name) {
        const baseName = selectedFile.name.replace(/\.(pt|onnx)$/, "");
        setName(baseName);
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const formData = new FormData();
      formData.append("name", name);
      formData.append("version", version);
      formData.append("description", description);
      formData.append("file", file);
      formData.append("class_names", classNames);

      await yoloModelsAPI.upload(formData);
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to upload model");
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Upload YOLO Model</h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
              {error}
            </div>
          )}

          {/* File Upload */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Model File
            </label>
            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              className={`relative border-2 border-dashed rounded-lg transition-colors ${
                dragActive
                  ? "border-violet-500 bg-violet-50"
                  : file
                  ? "border-green-300 bg-green-50"
                  : "border-slate-300 hover:border-slate-400"
              }`}
            >
              <input
                type="file"
                accept=".pt,.onnx"
                onChange={handleFileChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <div className="p-6 text-center">
                {file ? (
                  <>
                    <CheckCircle className="w-10 h-10 text-green-500 mx-auto mb-2" />
                    <p className="font-medium text-slate-800">{file.name}</p>
                    <p className="text-sm text-slate-500 mt-1">
                      {(file.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                    <p className="text-sm text-slate-600">
                      Drop your model file here or{" "}
                      <span className="text-violet-600 font-medium">
                        browse
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Supports .pt and .onnx files
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Model Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500"
              placeholder="e.g., Fire Detection Model"
              required
            />
          </div>

          {/* Version */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Version
            </label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500"
              placeholder="e.g., 1.0"
              required
            />
            <p className="text-xs text-slate-500 mt-1">
              Use semantic versioning (e.g., 1.0, 2.1.3)
            </p>
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Description (Optional)
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500 resize-none"
              placeholder="Brief description of the model..."
              rows={2}
            />
          </div>

          {/* Class Names */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Class Names (Optional)
            </label>
            <textarea
              value={classNames}
              onChange={(e) => setClassNames(e.target.value)}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500 resize-none font-mono text-sm"
              placeholder="One class per line:&#10;fire&#10;smoke&#10;person"
              rows={4}
            />
            <p className="text-xs text-slate-500 mt-1">
              Enter class names (one per line) matching your model's output
              classes
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading || !file}
              className="flex-1 flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-lg transition-colors disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5" />
                  <span>Upload Model</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ModelDetailsModal({ model, onClose, onUpdate }) {
  const [classNames, setClassNames] = useState(
    model.class_names ? model.class_names.join("\n") : ""
  );
  const [isLoading, setIsLoading] = useState(false);

  const handleSaveClassNames = async () => {
    setIsLoading(true);
    try {
      await yoloModelsAPI.updateClassNames(model.id, classNames);
      onUpdate();
      onClose();
    } catch (error) {
      console.error("Failed to update class names:", error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <h2 className="text-xl font-semibold">{model.name}</h2>
            <p className="text-sm text-slate-500">v{model.version}</p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Model Info */}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 mb-1">File Type</p>
              <p className="font-medium">.{model.model_type}</p>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 mb-1">File Size</p>
              <p className="font-medium">
                {model.file_size_display || "Unknown"}
              </p>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 mb-1">Uploaded By</p>
              <p className="font-medium">
                {model.uploaded_by_name || "Unknown"}
              </p>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 mb-1">Created</p>
              <p className="font-medium">
                {new Date(model.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>

          {/* Description */}
          {model.description && (
            <div>
              <p className="text-sm font-medium text-slate-700 mb-1">
                Description
              </p>
              <p className="text-sm text-slate-600">{model.description}</p>
            </div>
          )}

          {/* Class Names Editor */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Class Names
            </label>
            <textarea
              value={classNames}
              onChange={(e) => setClassNames(e.target.value)}
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-violet-500 resize-none font-mono text-sm"
              placeholder="One class per line..."
              rows={6}
            />
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveClassNames}
              disabled={isLoading}
              className="flex-1 flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-lg transition-colors disabled:opacity-50"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                "Save Changes"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
