import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { imagesAPI } from "../services/api";
import {
  ClipboardList,
  CheckCircle,
  Clock,
  Play,
  FolderOpen,
  Image,
} from "lucide-react";

export default function MyWork() {
  const [workData, setWorkData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadMyWork();
  }, []);

  const loadMyWork = async () => {
    try {
      const response = await imagesAPI.getMyWork();
      setWorkData(response.data);
    } catch (error) {
      console.error("Failed to load work data:", error);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!workData) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-500">Failed to load work data</p>
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-800">My Work</h1>
        <p className="text-slate-500 mt-1">Track your assigned annotations</p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-slate-500">Total Assigned</p>
              <p className="text-3xl font-bold mt-1">
                {workData.total_assigned}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-blue-100">
              <Image className="w-5 h-5 text-blue-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-slate-500">Completed</p>
              <p className="text-3xl font-bold mt-1 text-green-600">
                {workData.completed}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-green-100">
              <CheckCircle className="w-5 h-5 text-green-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-slate-500">Pending</p>
              <p className="text-3xl font-bold mt-1 text-amber-600">
                {workData.pending}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-100">
              <Clock className="w-5 h-5 text-amber-600" />
            </div>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 mb-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-medium text-slate-800">Overall Progress</h3>
          <span className="text-sm font-medium text-slate-600">
            {workData.total_assigned > 0
              ? Math.round((workData.completed / workData.total_assigned) * 100)
              : 0}
            %
          </span>
        </div>
        <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 rounded-full transition-all duration-500"
            style={{
              width: `${
                workData.total_assigned > 0
                  ? (workData.completed / workData.total_assigned) * 100
                  : 0
              }%`,
            }}
          />
        </div>
      </div>

      {/* Batches */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200">
        <div className="p-4 border-b border-slate-200">
          <h2 className="font-semibold text-slate-800">Assigned Batches</h2>
        </div>

        {workData.batches.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardList className="w-12 h-12 text-slate-300 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-slate-800 mb-2">
              No assignments yet
            </h3>
            <p className="text-slate-500">
              You don't have any images assigned to you yet. Contact your admin.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {workData.batches.map((batchData) => (
              <div key={batchData.batch.id} className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-blue-100 rounded-lg">
                      <FolderOpen className="w-5 h-5 text-blue-600" />
                    </div>
                    <div>
                      <h3 className="font-medium text-slate-800">
                        {batchData.batch.name}
                      </h3>
                      <p className="text-sm text-slate-500">
                        {batchData.batch.project_name
                          ? `${batchData.batch.project_name} · `
                          : ""}
                        {batchData.total} images assigned
                      </p>
                    </div>
                  </div>
                  <Link
                    to={`/annotate/${batchData.batch.id}`}
                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
                  >
                    <Play className="w-4 h-4" />
                    Continue
                  </Link>
                </div>

                <div className="flex items-center gap-4">
                  <div className="flex-1">
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-green-500 rounded-full"
                        style={{
                          width: `${(batchData.completed / batchData.total) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                  <span className="text-sm text-slate-600">
                    {batchData.completed}/{batchData.total} done
                  </span>
                </div>

                <div className="flex gap-4 mt-3 text-sm">
                  <span className="flex items-center gap-1 text-green-600">
                    <CheckCircle className="w-4 h-4" />
                    {batchData.completed} completed
                  </span>
                  <span className="flex items-center gap-1 text-amber-600">
                    <Clock className="w-4 h-4" />
                    {batchData.pending} pending
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
