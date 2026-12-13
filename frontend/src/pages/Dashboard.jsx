import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import { batchesAPI, imagesAPI } from "../services/api";
import {
  FolderOpen,
  Image,
  CheckCircle,
  Clock,
  TrendingUp,
  ArrowRight,
} from "lucide-react";

export default function Dashboard() {
  const { user } = useAuthStore();
  const [stats, setStats] = useState({
    totalBatches: 0,
    totalImages: 0,
    completedImages: 0,
    pendingImages: 0,
  });
  const [recentBatches, setRecentBatches] = useState([]);
  const [myWork, setMyWork] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      const batchesRes = await batchesAPI.getAll();
      const batches = batchesRes.data;

      const totalImages = batches.reduce((sum, b) => sum + b.total_images, 0);
      const verifiedImages = batches.reduce(
        (sum, b) => sum + b.verified_images,
        0,
      );

      setStats({
        totalBatches: batches.length,
        totalImages,
        completedImages: verifiedImages,
        pendingImages: totalImages - verifiedImages,
      });

      setRecentBatches(batches.slice(0, 5));

      // Load my work for annotators
      if (user?.role === "data_annotator") {
        const workRes = await imagesAPI.getMyWork();
        setMyWork(workRes.data);
      }
    } catch (error) {
      console.error("Failed to load dashboard data:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const StatCard = ({ icon: Icon, label, value, color, subtext }) => (
    <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-slate-500">{label}</p>
          <p className="text-2xl font-bold mt-1">{value}</p>
          {subtext && <p className="text-xs text-slate-400 mt-1">{subtext}</p>}
        </div>
        <div className={`p-2.5 rounded-lg ${color}`}>
          <Icon className="w-5 h-5 text-white" />
        </div>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-800">
          Welcome back, {user?.first_name || user?.username}!
        </h1>
        <p className="text-slate-500 mt-1">
          Here's an overview of your annotation progress
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          icon={FolderOpen}
          label="Total Batches"
          value={stats.totalBatches}
          color="bg-blue-500"
        />
        <StatCard
          icon={Image}
          label="Total Images"
          value={stats.totalImages.toLocaleString()}
          color="bg-purple-500"
        />
        <StatCard
          icon={CheckCircle}
          label="Verified"
          value={stats.completedImages.toLocaleString()}
          color="bg-green-500"
          subtext={`${stats.totalImages > 0 ? Math.round((stats.completedImages / stats.totalImages) * 100) : 0}% complete`}
        />
        <StatCard
          icon={Clock}
          label="Pending"
          value={stats.pendingImages.toLocaleString()}
          color="bg-amber-500"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Batches */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Recent Batches</h2>
            <Link
              to="/projects"
              className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              View all <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {recentBatches.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No batches yet. Create one to get started.
              </div>
            ) : (
              recentBatches.map((batch) => (
                <Link
                  key={batch.id}
                  to={`/batches/${batch.id}`}
                  className="flex items-center justify-between p-4 hover:bg-slate-50 transition-colors"
                >
                  <div>
                    <p className="font-medium text-slate-800">{batch.name}</p>
                    <p className="text-sm text-slate-500">
                      {batch.total_images} images
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block px-2.5 py-1 rounded-full text-xs font-medium ${
                        batch.status === "completed"
                          ? "bg-green-100 text-green-700"
                          : batch.status === "in_progress"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {batch.status.replace("_", " ")}
                    </span>
                    <p className="text-sm text-slate-500 mt-1">
                      {batch.progress_percentage}% done
                    </p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* My Work (for annotators) */}
        {user?.role === "data_annotator" && myWork && (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-semibold text-slate-800">My Assigned Work</h2>
              <Link
                to="/my-work"
                className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
              >
                View all <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-3 gap-4 mb-4">
                <div className="text-center p-3 bg-slate-50 rounded-lg">
                  <p className="text-2xl font-bold text-slate-800">
                    {myWork.total_assigned}
                  </p>
                  <p className="text-xs text-slate-500">Assigned</p>
                </div>
                <div className="text-center p-3 bg-green-50 rounded-lg">
                  <p className="text-2xl font-bold text-green-600">
                    {myWork.completed}
                  </p>
                  <p className="text-xs text-slate-500">Completed</p>
                </div>
                <div className="text-center p-3 bg-amber-50 rounded-lg">
                  <p className="text-2xl font-bold text-amber-600">
                    {myWork.pending}
                  </p>
                  <p className="text-xs text-slate-500">Pending</p>
                </div>
              </div>
              {myWork.batches?.length > 0 && (
                <div className="space-y-2">
                  {myWork.batches.map((b) => (
                    <Link
                      key={b.batch.id}
                      to={`/annotate/${b.batch.id}`}
                      className="flex items-center justify-between p-3 bg-slate-50 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <span className="font-medium text-sm">
                        {b.batch.name}
                      </span>
                      <span className="text-sm text-slate-500">
                        {b.completed}/{b.total} done
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Progress Overview (for admins) */}
        {user?.role !== "data_annotator" && (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200">
            <div className="p-4 border-b border-slate-200">
              <h2 className="font-semibold text-slate-800">Quick Actions</h2>
            </div>
            <div className="p-4 space-y-3">
              <Link
                to="/projects"
                className="flex items-center gap-3 p-4 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
              >
                <div className="p-2 bg-blue-500 rounded-lg">
                  <FolderOpen className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="font-medium text-slate-800">Upload New Batch</p>
                  <p className="text-sm text-slate-500">
                    Import data from Google Drive
                  </p>
                </div>
              </Link>
              <Link
                to="/users"
                className="flex items-center gap-3 p-4 bg-purple-50 rounded-lg hover:bg-purple-100 transition-colors"
              >
                <div className="p-2 bg-purple-500 rounded-lg">
                  <TrendingUp className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="font-medium text-slate-800">
                    View Annotator Progress
                  </p>
                  <p className="text-sm text-slate-500">
                    Track team performance
                  </p>
                </div>
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
