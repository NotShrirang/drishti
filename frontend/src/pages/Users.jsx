import { useState, useEffect } from "react";
import { useAuthStore } from "../stores/authStore";
import { usersAPI } from "../services/api";
import {
  Users as UsersIcon,
  UserPlus,
  Shield,
  Database,
  PenTool,
  X,
  Loader2,
  CheckCircle,
  Clock,
  Eye,
  EyeOff,
  Timer,
  Box,
  TrendingUp,
  Zap,
  Brain,
  Server,
  PencilLine,
  ShieldAlert,
  UserX,
  AlertTriangle,
  Edit2,
  Save,
} from "lucide-react";

// Speed per task. Classifying (one key per image) is far faster than drawing boxes, so
// the two are shown apart and never averaged together.
function taskPerf(stat) {
  const byTask = stat.performance_by_task || {};
  const det = byTask.detection?.total_images_annotated ? byTask.detection : null;
  const cls = byTask.classification?.total_images_annotated ? byTask.classification : null;
  const totalTime = (det?.total_time_spent_seconds || 0) + (cls?.total_time_spent_seconds || 0);
  return { det, cls, totalTime };
}

export default function Users() {
  const { isMLEngineer, isSuperAdmin, hasAdminAccess, isDataAdmin, user: currentUser } =
    useAuthStore();
  const [deactivating, setDeactivating] = useState(null); // the user in the confirm window
  const [users, setUsers] = useState([]);
  const [annotatorStats, setAnnotatorStats] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTab, setActiveTab] = useState("all");
  const [showPerformanceStats, setShowPerformanceStats] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [editingUsername, setEditingUsername] = useState("");

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    try {
      const [usersRes, annotatorsRes] = await Promise.all([
        usersAPI.getAll(),
        usersAPI.getAnnotators(),
      ]);
      setUsers(usersRes.data);
      setAnnotatorStats(annotatorsRes.data);
    } catch (error) {
      console.error("Failed to load users:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const getRoleIcon = (role) => {
    switch (role) {
      case "super_admin":
        return <Shield className="w-4 h-4 text-red-500" />;
      case "ml_engineer":
        return <Brain className="w-4 h-4 text-purple-500" />;
      case "data_admin":
        return <Server className="w-4 h-4 text-blue-500" />;
      case "data_annotator":
        return <PencilLine className="w-4 h-4 text-green-500" />;
      default:
        return null;
    }
  };

  const getRoleBadge = (role) => {
    const styles = {
      super_admin: "bg-red-100 text-red-700",
      ml_engineer: "bg-purple-100 text-purple-700",
      data_admin: "bg-blue-100 text-blue-700",
      data_annotator: "bg-green-100 text-green-700",
    };
    return styles[role] || "bg-slate-100 text-slate-600";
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

  const filteredUsers =
    activeTab === "all" ? users : users.filter((u) => u.role === activeTab);

  const canEdit = isMLEngineer() || isDataAdmin();

  // Same rule as the server: admins deactivate annotators, only a super admin
  // deactivates another admin, and nobody deactivates their own account.
  const canDeactivate = (user) =>
    hasAdminAccess() &&
    user.id !== currentUser?.id &&
    (isSuperAdmin() || user.role === "data_annotator");

  const handleStartEdit = (user) => {
    if (!canEdit) return;
    setEditingUserId(user.id);
    setEditingUsername(user.username);
  };

  const handleCancelEdit = () => {
    setEditingUserId(null);
    setEditingUsername("");
  };

  const handleSaveEdit = async (userId) => {
    if (!editingUsername.trim()) {
      alert("Username cannot be empty");
      return;
    }
    try {
      await usersAPI.update(userId, { username: editingUsername.trim() });
      setEditingUserId(null);
      setEditingUsername("");
      loadUsers();
    } catch (error) {
      console.error("Failed to update username:", error);
      alert(error.response?.data?.error || "Failed to update username");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Users</h1>
          <p className="text-slate-500 mt-1">
            Manage users and track annotator progress
          </p>
        </div>
        {hasAdminAccess() && (
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg transition-colors w-full md:w-auto"
          >
            <UserPlus className="w-5 h-5" />
            <span>Add User</span>
          </button>
        )}
      </div>

      {/* Role Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:border-red-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-red-600 rounded-xl">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {users.filter((u) => u.role === "super_admin").length}
              </p>
              <p className="text-sm text-slate-500">Super Admins</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:border-purple-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-purple-600 rounded-xl">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {users.filter((u) => u.role === "ml_engineer").length}
              </p>
              <p className="text-sm text-slate-500">ML Engineers</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:border-blue-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-xl">
              <Database className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {users.filter((u) => u.role === "data_admin").length}
              </p>
              <p className="text-sm text-slate-500">Data Admins</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:border-emerald-300 transition-colors">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-600 rounded-xl">
              <PenTool className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">
                {users.filter((u) => u.role === "data_annotator").length}
              </p>
              <p className="text-sm text-slate-500">Data Annotators</p>
            </div>
          </div>
        </div>
      </div>

      {/* Annotator Progress with Performance Stats */}
      {annotatorStats.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 mb-6">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-800 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              Annotator Progress & Performance
            </h2>
            {hasAdminAccess() && (
              <button
                onClick={() => setShowPerformanceStats(!showPerformanceStats)}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors w-full sm:w-auto"
              >
                {showPerformanceStats ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
                {showPerformanceStats ? "Hide Speeds" : "Show Speeds"}
              </button>
            )}
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-slate-100">
            {annotatorStats.map((stat) => {
              const { det, cls, totalTime } = taskPerf(stat);
              const progressPercent =
                stat.total_assigned > 0
                  ? (stat.total_completed / stat.total_assigned) * 100
                  : 0;

              return (
                <div
                  key={stat.user.id}
                  className="p-4 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-emerald-600 rounded-xl flex-shrink-0 flex items-center justify-center text-white font-bold shadow-sm shadow-emerald-200">
                        {stat.user.username.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">
                          {stat.user.first_name || stat.user.username}
                        </p>
                        <p className="text-sm text-slate-500 truncate">
                          @{stat.user.username}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-blue-100 text-blue-700">
                        <PencilLine className="w-3 h-3" />
                        {stat.annotated || 0}
                      </span>
                      <span className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-emerald-100 text-emerald-700">
                        <CheckCircle className="w-3 h-3" />
                        {stat.verified || 0}
                      </span>
                      <span className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-amber-100 text-amber-700">
                        <Clock className="w-3 h-3" />
                        {stat.pending}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="flex items-center gap-3 mb-2">
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          progressPercent >= 90
                            ? "bg-emerald-500"
                            : progressPercent >= 50
                              ? "bg-amber-500"
                              : "bg-blue-500"
                        }`}
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-semibold min-w-[32px] text-right ${
                        progressPercent >= 90
                          ? "text-emerald-600"
                          : progressPercent >= 50
                            ? "text-amber-600"
                            : "text-blue-600"
                      }`}
                    >
                      {Math.round(progressPercent)}%
                    </span>
                  </div>

                  {/* Assigned batches */}
                  {stat.batches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {stat.batches.map((batch) => (
                        <span
                          key={batch.id}
                          className="px-2 py-0.5 bg-slate-100 rounded text-xs font-medium text-slate-600"
                        >
                          {batch.name}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Performance stats (collapsible) */}
                  {showPerformanceStats && hasAdminAccess() && (det || cls) && (
                    <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
                      <div className="p-2 bg-blue-50 rounded-lg">
                        <p className="text-[10px] uppercase text-blue-600 font-bold">
                          Per Image (boxes)
                        </p>
                        <p className="text-sm font-bold text-slate-700">
                          {det ? formatSpeed(det.avg_seconds_per_frame) : "N/A"}
                        </p>
                      </div>
                      <div className="p-2 bg-sky-50 rounded-lg">
                        <p className="text-[10px] uppercase text-sky-600 font-bold">
                          Per Image (classify)
                        </p>
                        <p className="text-sm font-bold text-slate-700">
                          {cls ? formatSpeed(cls.avg_seconds_per_frame) : "N/A"}
                        </p>
                      </div>
                      <div className="p-2 bg-violet-50 rounded-lg">
                        <p className="text-[10px] uppercase text-violet-600 font-bold">
                          Per Box
                        </p>
                        <p className="text-sm font-bold text-slate-700">
                          {det ? formatSpeed(det.avg_seconds_per_box) : "N/A"}
                        </p>
                      </div>
                      <div className="p-2 bg-slate-100 rounded-lg">
                        <p className="text-[10px] uppercase text-slate-500 font-bold">
                          Total Time
                        </p>
                        <p className="text-sm font-bold text-slate-700">
                          {formatTime(totalTime)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                    Annotator
                  </th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                    Batches
                  </th>
                  <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                    Annotated
                  </th>
                  <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                    Verified
                  </th>
                  <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                    Pending
                  </th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-slate-600 min-w-[180px]">
                    Progress
                  </th>
                  {showPerformanceStats && hasAdminAccess() && (
                    <>
                      <th className="text-center px-4 py-3 text-sm font-medium text-blue-600 bg-blue-50/50" title="Seconds per image on box drawing (detection) batches">
                        Per Image (boxes)
                      </th>
                      <th className="text-center px-4 py-3 text-sm font-medium text-sky-600 bg-sky-50/50" title="Seconds per image on classification batches. Kept apart, because one key per image is far faster than drawing boxes">
                        Per Image (classify)
                      </th>
                      <th className="text-center px-4 py-3 text-sm font-medium text-violet-600 bg-violet-50/50">
                        Per Box
                      </th>
                      <th className="text-center px-4 py-3 text-sm font-medium text-emerald-600 bg-emerald-50/50">
                        Boxes/min
                      </th>
                      <th className="text-center px-4 py-3 text-sm font-medium text-amber-600 bg-amber-50/50">
                        Total Boxes
                      </th>
                      <th className="text-center px-4 py-3 text-sm font-medium text-slate-600 bg-slate-100/50">
                        Total Time
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {annotatorStats.map((stat) => {
                  const { det, cls, totalTime } = taskPerf(stat);
                  const progressPercent =
                    stat.total_assigned > 0
                      ? (stat.total_completed / stat.total_assigned) * 100
                      : 0;

                  return (
                    <tr
                      key={stat.user.id}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 bg-emerald-600 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0 shadow-sm shadow-emerald-200">
                            {stat.user.username.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">
                              {stat.user.first_name || stat.user.username}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              @{stat.user.username}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {stat.batches.length > 0 ? (
                            stat.batches.map((batch) => (
                              <span
                                key={batch.id}
                                className="px-2 py-0.5 bg-slate-100 rounded text-xs font-medium text-slate-600"
                              >
                                {batch.name}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 text-sm">-</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-medium bg-blue-100 text-blue-700">
                          <PencilLine className="w-3.5 h-3.5" />
                          {stat.annotated || 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-medium bg-emerald-100 text-emerald-700">
                          <CheckCircle className="w-3.5 h-3.5" />
                          {stat.verified || 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-medium bg-amber-100 text-amber-700">
                          <Clock className="w-3.5 h-3.5" />
                          {stat.pending}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                progressPercent >= 90
                                  ? "bg-emerald-500"
                                  : progressPercent >= 50
                                    ? "bg-amber-500"
                                    : "bg-blue-500"
                              }`}
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>
                          <span
                            className={`text-xs font-semibold min-w-[32px] text-right ${
                              progressPercent >= 90
                                ? "text-emerald-600"
                                : progressPercent >= 50
                                  ? "text-amber-600"
                                  : "text-blue-600"
                            }`}
                          >
                            {Math.round(progressPercent)}%
                          </span>
                        </div>
                      </td>
                      {showPerformanceStats && hasAdminAccess() && (
                        <>
                          <td className="px-4 py-3 text-center bg-blue-50/30" title={det ? `${det.total_images_annotated} images` : ""}>
                            <span className="text-sm font-medium text-slate-700">
                              {det ? formatSpeed(det.avg_seconds_per_frame) : "N/A"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center bg-sky-50/30" title={cls ? `${cls.total_images_annotated} images` : ""}>
                            <span className="text-sm font-medium text-slate-700">
                              {cls ? formatSpeed(cls.avg_seconds_per_frame) : "N/A"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center bg-violet-50/30">
                            <span className="text-sm font-medium text-slate-700">
                              {det ? formatSpeed(det.avg_seconds_per_box) : "N/A"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center bg-emerald-50/30">
                            <span className="text-sm font-medium text-slate-700">
                              {det && det.avg_boxes_per_second > 0
                                ? (det.avg_boxes_per_second * 60).toFixed(1)
                                : "N/A"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center bg-amber-50/30">
                            <span className="text-sm font-medium text-slate-700">
                              {det ? det.total_boxes_created || 0 : "0"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center bg-slate-50/50">
                            <span className="text-sm font-medium text-slate-700">
                              {formatTime(totalTime)}
                            </span>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h2 className="font-semibold text-slate-800">All Users</h2>
          <div className="flex flex-wrap gap-2">
            {[
              "all",
              "super_admin",
              "ml_engineer",
              "data_admin",
              "data_annotator",
            ].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 md:flex-none px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === tab
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab === "all"
                  ? "All"
                  : tab
                      .replace("_", " ")
                      .split()
                      .map((word) => word.toUpperCase())
                      .join(" ")}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile List View */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredUsers.map((user) => (
            <div key={user.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white font-bold shadow-sm">
                    {user.username.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800">
                      {user.username}
                    </p>
                    <p className="text-sm text-slate-500">
                      {user.first_name} {user.last_name}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    user.is_active
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {user.is_active ? "Active" : "Inactive"}
                </span>
              </div>

              <div className="flex flex-col gap-3 pt-1">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                        Role
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${getRoleBadge(
                          user.role,
                        )}`}
                      >
                        {getRoleIcon(user.role)}
                        {user.role.replace("_", " ").toUpperCase()}
                      </span>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                        Annotations
                      </p>
                      <p className="font-bold text-slate-700 text-base">
                        {user.total_annotations}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {canDeactivate(user) && (
                <button
                  onClick={() => setDeactivating(user)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-600 bg-red-50 rounded-lg"
                >
                  <UserX className="w-4 h-4" />
                  Deactivate
                </button>
              )}

              {/* QA Stats Row */}
              {user.qa_annotations_validated > 0 && (
                <div className="flex items-center gap-3 mt-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5 text-xs">
                    <ShieldAlert className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-slate-500">QA:</span>
                    <span className="font-medium text-slate-700">
                      {user.qa_annotations_validated} validated
                    </span>
                  </div>
                  {user.qa_issues_found > 0 && (
                    <div className="flex items-center gap-1 text-xs text-amber-600">
                      <AlertTriangle className="w-3 h-3" />
                      <span className="font-medium">
                        {user.qa_issues_found} issues
                      </span>
                    </div>
                  )}
                  <span
                    className={`ml-auto px-2 py-0.5 rounded-full text-xs font-bold ${
                      user.qa_error_rate === 0
                        ? "bg-emerald-100 text-emerald-700"
                        : user.qa_error_rate < 5
                          ? "bg-yellow-100 text-yellow-700"
                          : user.qa_error_rate < 15
                            ? "bg-orange-100 text-orange-700"
                            : "bg-red-100 text-red-700"
                    }`}
                  >
                    {user.qa_error_rate}% error
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2 text-xs text-slate-400 pl-1 mt-2">
                <span className="truncate">{user.email || "No email"}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                  User
                </th>
                <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                  Email
                </th>
                <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                  Role
                </th>
                <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                  Annotations
                </th>
                <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                  QA Validated
                </th>
                <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                  QA Issues
                </th>
                <th className="text-center px-4 py-3 text-sm font-medium text-slate-600">
                  Error Rate
                </th>
                <th className="text-left px-4 py-3 text-sm font-medium text-slate-600">
                  Status
                </th>
                {hasAdminAccess() && <th className="px-4 py-3" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((user) => (
                <tr
                  key={user.id}
                  className="hover:bg-slate-50 transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 bg-blue-600 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
                        {editingUserId === user.id
                          ? editingUsername.charAt(0).toUpperCase()
                          : user.username.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        {editingUserId === user.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingUsername}
                              onChange={(e) =>
                                setEditingUsername(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  handleSaveEdit(user.id);
                                } else if (e.key === "Escape") {
                                  handleCancelEdit();
                                }
                              }}
                              className="px-2 py-1 text-sm font-medium text-slate-800 border border-blue-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                              autoFocus
                            />
                            <button
                              onClick={() => handleSaveEdit(user.id)}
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
                            <p className="font-medium text-slate-800">
                              {user.username}
                            </p>
                            {canEdit && (
                              <button
                                onClick={() => handleStartEdit(user)}
                                className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-blue-600 rounded transition-all"
                                title="Edit username"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                        <p className="text-sm text-slate-500">
                          {user.first_name} {user.last_name}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {user.email || "-"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${getRoleBadge(
                        user.role,
                      )}`}
                    >
                      {getRoleIcon(user.role)}
                      {user.role.replace("_", " ").toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 font-medium">
                    {user.total_annotations}
                  </td>
                  <td className="px-4 py-3 text-center text-slate-600">
                    {user.qa_annotations_validated || 0}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {user.qa_issues_found > 0 ? (
                      <div className="flex items-center justify-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        <span className="font-medium text-amber-600">
                          {user.qa_issues_found}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {user.qa_annotations_validated > 0 ? (
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                          user.qa_error_rate === 0
                            ? "bg-emerald-100 text-emerald-700"
                            : user.qa_error_rate < 5
                              ? "bg-yellow-100 text-yellow-700"
                              : user.qa_error_rate < 15
                                ? "bg-orange-100 text-orange-700"
                                : "bg-red-100 text-red-700"
                        }`}
                      >
                        {user.qa_error_rate}%
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                        user.is_active
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {user.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  {hasAdminAccess() && (
                    <td className="px-4 py-3 text-right">
                      {canDeactivate(user) && (
                        <button
                          onClick={() => setDeactivating(user)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg whitespace-nowrap"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          Deactivate
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <CreateUserModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            setShowCreateModal(false);
            loadUsers();
          }}
        />
      )}
      {deactivating && (
        <DeactivateUserModal
          user={deactivating}
          onClose={() => setDeactivating(null)}
          onDone={() => {
            setDeactivating(null);
            loadUsers();
          }}
        />
      )}
    </div>
  );
}

// Confirm window for a soft delete. It says what happens and asks what to do with
// the images the user has not finished.
function DeactivateUserModal({ user, onClose, onDone }) {
  const [openImages, setOpenImages] = useState(null);
  const [release, setRelease] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    usersAPI
      .deactivateCheck(user.id)
      .then((res) => setOpenImages(res.data.open_images))
      .catch((err) => setError(err.response?.data?.error || "Could not check this user."));
  }, [user.id]);

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await usersAPI.deactivate(user.id, release);
      onDone();
    } catch (err) {
      setError(err.response?.data?.error || "Could not deactivate the user. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deactivate-title"
        className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-6"
      >
        <h2 id="deactivate-title" className="text-lg font-semibold">
          Deactivate {user.username}?
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-600 list-disc pl-5">
          <li>They are signed out and can not sign in again.</li>
          <li>They leave the Users page and the assignment lists.</li>
          <li>Their finished work, boxes and stats stay as they are.</li>
          <li>
            You can not undo this here. Only the admin panel (<code>/admin/</code>) can
            reactivate a user.
          </li>
        </ul>

        {openImages > 0 && (
          <label className="mt-4 flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={release}
              onChange={(e) => setRelease(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Unassign their {openImages.toLocaleString()} unfinished image
              {openImages === 1 ? "" : "s"}, so you can give them to someone else.
              {!release && (
                <span className="block text-amber-700 mt-1">
                  If you leave this off, these images stay assigned to a user who can not work on them.
                </span>
              )}
            </span>
          </label>
        )}

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            Cancel
          </button>
          <button
            onClick={confirm}
            disabled={busy || openImages === null}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Deactivate user
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateUserModal({ onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    first_name: "",
    last_name: "",
    role: "data_annotator",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      await usersAPI.create(formData);
      onSuccess();
    } catch (err) {
      setError(
        err.response?.data?.username?.[0] ||
          err.response?.data?.error ||
          "Failed to create user",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50 sticky top-0 z-10">
          <h2 className="text-xl font-bold text-slate-800">Create New User</h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/80 rounded-lg transition-colors"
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

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                First Name
              </label>
              <input
                type="text"
                value={formData.first_name}
                onChange={(e) =>
                  setFormData({ ...formData, first_name: e.target.value })
                }
                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Last Name
              </label>
              <input
                type="text"
                value={formData.last_name}
                onChange={(e) =>
                  setFormData({ ...formData, last_name: e.target.value })
                }
                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Username *
            </label>
            <input
              type="text"
              value={formData.username}
              onChange={(e) =>
                setFormData({ ...formData, username: e.target.value })
              }
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Email
            </label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Password *
            </label>
            <input
              type="password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              required
              minLength={6}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Role *
            </label>
            <select
              value={formData.role}
              onChange={(e) =>
                setFormData({ ...formData, role: e.target.value })
              }
              className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              required
            >
              <option value="data_annotator">Data Annotator</option>
              <option value="data_admin">Data Admin</option>
              <option value="ml_engineer">ML Engineer</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>

          <div className="flex gap-3 pt-4">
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
                  <UserPlus className="w-5 h-5" />
                  Create User
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
