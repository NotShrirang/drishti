import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import { projectsAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import {
  Plus,
  Briefcase,
  FolderOpen,
  Image,
  CheckCircle,
  ShieldCheck,
  Edit2,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

export default function Projects() {
  const { hasAdminAccess, isMLEngineer, isSuperAdmin } = useAuthStore();
  const [projects, setProjects] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // null = closed, {} = new project, {id, ...} = edit that project
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const canManage = hasAdminAccess();
  const canDelete = isMLEngineer() || isSuperAdmin();

  const loadProjects = async () => {
    try {
      const response = await projectsAPI.getAll();
      setProjects(response.data);
      setLoadError("");
    } catch (error) {
      console.error("Failed to load projects:", error);
      setLoadError("Could not load the projects. Check your connection and reload.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Projects</h1>
          <p className="text-slate-500 mt-1">
            {canManage
              ? "Each project holds a set of batches. Open a project to see its batches."
              : "Open a project to see the batches assigned to you."}
          </p>
        </div>
        {canManage && (
          <button
            onClick={() => setEditing({})}
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg transition-colors w-full md:w-auto"
          >
            <Plus className="w-5 h-5" />
            <span>New Project</span>
          </button>
        )}
      </div>

      {loadError && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700 text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {projects.length === 0 && !loadError ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <Briefcase className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-800 mb-2">
            {canManage ? "No projects yet" : "Nothing is assigned to you yet"}
          </h3>
          <p className="text-slate-500 mb-4">
            {canManage
              ? "Create a project, then add batches to it."
              : "A project shows up here when an admin assigns images to you."}
          </p>
          {canManage && (
            <button
              onClick={() => setEditing({})}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span>Create Project</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <Link
              key={project.id}
              to={`/projects/${project.id}`}
              className="group bg-white rounded-xl shadow-sm border border-slate-200 p-5 hover:shadow-md transition-shadow"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-blue-100 rounded-lg flex-shrink-0">
                    <Briefcase className="w-5 h-5 text-blue-600" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-800 truncate">
                      {project.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {project.batch_count}{" "}
                      {project.batch_count === 1 ? "batch" : "batches"}
                      {project.task_type === "classification" && (
                        <span className="ml-2 px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                          Classification
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                {canManage && (
                  <div className="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        setEditing(project);
                      }}
                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                      title="Rename or edit the description"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    {canDelete && !project.is_default && (
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          setDeleting(project);
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                        title="Delete project"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-500 mb-4 line-clamp-2 min-h-[2.5rem]">
                {project.description || "No description"}
              </p>

              <div className="grid grid-cols-4 gap-2 mb-4">
                <Stat icon={FolderOpen} tone="slate" value={project.batch_count} label="Batches" />
                <Stat icon={Image} tone="slate" value={project.total_images} label="Images" />
                <Stat icon={CheckCircle} tone="green" value={project.annotated_images} label="Done" />
                <Stat icon={ShieldCheck} tone="emerald" value={project.verified_images} label="Verified" />
              </div>

              <div className="relative pt-1">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-slate-500">Annotation Progress</span>
                  <span className="text-xs font-medium text-slate-700">
                    {project.progress_percentage}%
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all"
                    style={{ width: `${project.progress_percentage}%` }}
                  />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {editing && (
        <ProjectFormModal
          project={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            loadProjects();
          }}
        />
      )}

      {deleting && (
        <DeleteProjectModal
          project={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            loadProjects();
          }}
        />
      )}
    </div>
  );
}

const TONES = {
  slate: ["bg-slate-50", "text-slate-400"],
  green: ["bg-green-50", "text-green-500"],
  emerald: ["bg-emerald-50", "text-emerald-500"],
};

// "icon" is a lucide component. It is renamed to a capital letter so JSX can render it.
function Stat({ icon: StatIcon, tone, value, label }) {
  const [bg, fg] = TONES[tone];
  return (
    <div className={`text-center p-2 rounded-lg ${bg}`}>
      <StatIcon className={`w-4 h-4 mx-auto mb-1 ${fg}`} />
      <p className="text-sm font-medium">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}

export function ProjectFormModal({ project, onClose, onSaved }) {
  const isNew = !project.id;
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const [taskType, setTaskType] = useState(project.task_type || "detection");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter a project name.");
      return;
    }
    setIsSaving(true);
    setError("");
    try {
      const data = { name: name.trim(), description: description.trim() };
      // The task type is chosen once, when the project is created.
      if (isNew) data.task_type = taskType;
      const response = isNew
        ? await projectsAPI.create(data)
        : await projectsAPI.update(project.id, data);
      onSaved(response.data);
    } catch (err) {
      setError(apiErrorText(err, "Could not save the project."));
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-xl w-full max-w-md"
      >
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-800">
            {isNew ? "New Project" : "Edit Project"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={255}
              autoFocus
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="For example: Highway defects"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Description <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="What this project is about"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Task
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                ["detection", "Object detection", "Draw boxes around objects"],
                ["classification", "Classification", "One class per image, no boxes"],
              ].map(([value, title, hint]) => (
                <button
                  key={value}
                  type="button"
                  disabled={!isNew}
                  onClick={() => setTaskType(value)}
                  data-testid={`task-${value}`}
                  className={`text-left px-3 py-2 rounded-lg border ${
                    taskType === value
                      ? "border-blue-500 bg-blue-50"
                      : "border-slate-300 hover:bg-slate-50"
                  } ${!isNew && taskType !== value ? "opacity-40" : ""}`}
                >
                  <div className="text-sm font-medium text-slate-800">{title}</div>
                  <div className="text-xs text-slate-500">{hint}</div>
                </button>
              ))}
            </div>
            {!isNew && (
              <p className="text-xs text-slate-500 mt-1">
                The task of a project cannot change after it is created.
              </p>
            )}
          </div>
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-3 p-5 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isNew ? "Create Project" : "Save"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

function DeleteProjectModal({ project, onClose, onDeleted }) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState("");

  const handleDelete = async () => {
    setIsDeleting(true);
    setError("");
    try {
      await projectsAPI.delete(project.id);
      onDeleted();
    } catch (err) {
      setError(apiErrorText(err, "Could not delete the project."));
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
        <h2 className="text-lg font-semibold text-slate-800 mb-2">
          Delete "{project.name}"?
        </h2>
        <p className="text-sm text-slate-600 mb-4">
          Only an empty project can be deleted. Move or delete its batches first.
        </p>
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
            onClick={handleDelete}
            disabled={isDeleting}
            className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Delete Project</span>
          </button>
        </div>
      </div>
    </div>
  );
}
