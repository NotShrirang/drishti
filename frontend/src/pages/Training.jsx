import { useCallback, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Copy, Cpu, Edit2, Loader2, Play, Plus, Trash2 } from "lucide-react";
import { trainingAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import CompareBoard from "../components/training/CompareBoard";
import ComputeBoard from "../components/training/ComputeBoard";
import RunNowDialog from "../components/training/RunNowDialog";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  ConfirmDialog,
  ErrorNote,
  INPUT,
  RecentRuns,
  RunsTable,
  Spinner,
} from "../components/training/parts";
import {
  RUN_STATUS,
  RUN_STATUS_ORDER,
  baseModelLabel,
  isActive,
  timeAgo,
} from "../components/training/status";
import { useNow, usePolling } from "../components/training/usePolling";

const TABS = [
  { key: "jobs", label: "Jobs" },
  { key: "runs", label: "Runs" },
  { key: "compare", label: "Compare" },
  { key: "compute", label: "Compute" },
];

// Runs come newest first. Groups keep that order: the project with the newest run is first.
function groupByProject(runs) {
  const groups = [];
  runs.forEach((run) => {
    const key = run.group?.key || "none";
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, name: run.group?.name || "No project", runs: [] };
      groups.push(group);
    }
    group.runs.push(run);
  });
  return groups;
}

export default function Training() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === searchParams.get("tab"))
    ? searchParams.get("tab")
    : "jobs";

  return (
    <div className="p-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-5 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Training</h1>
          <p className="text-slate-500 mt-1">
            Train models on the verified data of your projects.
          </p>
        </div>
        <Link to="/training/jobs/new" className={`${BUTTON_PRIMARY} w-full md:w-auto`}>
          <Plus className="w-5 h-5" />
          New job
        </Link>
      </div>

      <div
        role="tablist"
        aria-label="Training views"
        className="flex gap-1 border-b border-slate-200 mb-5"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setSearchParams(t.key === "jobs" ? {} : { tab: t.key })}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-t ${
              tab === t.key
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "jobs" && <JobsTab />}
      {tab === "runs" && <RunsTab />}
      {tab === "compare" && <CompareBoard />}
      {tab === "compute" && <ComputeTab />}
    </div>
  );
}

function JobsTab() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [running, setRunning] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const now = useNow(30000);

  const load = useCallback(async () => {
    try {
      const response = await trainingAPI.getJobs();
      setJobs(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(apiErrorText(e, "Could not load the jobs. Check your connection and reload."));
      setJobs((old) => old || []);
    }
  }, []);

  const anyActive = (jobs || []).some((job) =>
    (job.recent_runs || []).some(isActive),
  );
  usePolling(load, 5000, anyActive);

  const clone = async (job) => {
    setActionError("");
    try {
      const response = await trainingAPI.cloneJob(job.id);
      navigate(`/training/jobs/${response.data.id}/edit`);
    } catch (e) {
      setActionError(apiErrorText(e, "Could not clone the job."));
    }
  };

  const remove = async () => {
    setBusy(true);
    setActionError("");
    try {
      await trainingAPI.deleteJob(deleting.id);
      setDeleting(null);
      await load();
    } catch (e) {
      setActionError(apiErrorText(e, "Could not delete the job."));
    } finally {
      setBusy(false);
    }
  };

  if (jobs === null) return <Spinner />;

  return (
    <>
      <ErrorNote className="mb-4">{loadError}</ErrorNote>
      {!deleting && <ErrorNote className="mb-4">{actionError}</ErrorNote>}

      {jobs.length === 0 && !loadError ? (
        <div className={`${CARD} p-12 text-center`}>
          <Cpu className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-800 mb-2">
            No training jobs yet
          </h3>
          <p className="text-slate-500 mb-4 max-w-md mx-auto">
            A job saves which data, which model and which settings to train
            with. You can run it as often as you like.
          </p>
          <Link to="/training/jobs/new" className={BUTTON_PRIMARY}>
            <Plus className="w-5 h-5" />
            Create the first job
          </Link>
        </div>
      ) : (
        <div className={`${CARD} divide-y divide-slate-100`}>
          {jobs.map((job) => (
            <div
              key={job.id}
              className="p-4 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6"
            >
              <div className="min-w-0 flex-1">
                <Link
                  to={`/training/jobs/${job.id}`}
                  className="font-semibold text-slate-800 hover:text-blue-700 focus:outline-none focus-visible:underline"
                >
                  {job.name}
                </Link>
                {job.description && (
                  <p className="text-sm text-slate-500 line-clamp-1">
                    {job.description}
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  {job.group?.project_ids?.length ? `${job.group.name}. ` : ""}
                  Starts from {baseModelLabel(job.config?.model?.base)},{" "}
                  {job.gpu_count} {job.gpu_count === 1 ? "GPU" : "GPUs"}
                </p>
              </div>
              <div className="flex items-center gap-4 lg:w-72 flex-shrink-0">
                <RecentRuns runs={job.recent_runs} />
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  {job.last_run_at
                    ? `Last run ${timeAgo(job.last_run_at, now)}`
                    : ""}
                </span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => setRunning(job)}
                  className={`${BUTTON_SECONDARY} !px-3 !py-1.5`}
                >
                  <Play className="w-4 h-4" />
                  Run now
                </button>
                <Link
                  to={`/training/jobs/${job.id}/edit`}
                  title="Edit"
                  aria-label={`Edit ${job.name}`}
                  className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <Edit2 className="w-4 h-4" />
                </Link>
                <button
                  onClick={() => clone(job)}
                  title="Clone"
                  aria-label={`Clone ${job.name}`}
                  className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setActionError("");
                    setDeleting(job);
                  }}
                  title="Delete"
                  aria-label={`Delete ${job.name}`}
                  className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {running && (
        <RunNowDialog job={running} onClose={() => setRunning(null)} />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this job?"
          confirmLabel="Delete job"
          onConfirm={remove}
          onClose={() => setDeleting(null)}
          busy={busy}
          error={actionError}
        >
          "{deleting.name}" and its runs leave the lists. The files of the
          runs stay on the server.
        </ConfirmDialog>
      )}
    </>
  );
}

function RunsTab() {
  const [runs, setRuns] = useState(null);
  const [status, setStatus] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await trainingAPI.getRuns(status ? { status } : undefined);
      setRuns(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(apiErrorText(e, "Could not load the runs. Check your connection and reload."));
      setRuns((old) => old || []);
    } finally {
      setRefreshing(false);
    }
  }, [status]);

  const anyActive = (runs || []).some(isActive);
  usePolling(load, 5000, anyActive);
  const now = useNow(1000, anyActive);

  // A new filter needs a fresh list. usePolling only starts again when "active" changes.
  const changeStatus = async (value) => {
    setStatus(value);
    setRefreshing(true);
    try {
      const response = await trainingAPI.getRuns(value ? { status: value } : undefined);
      setRuns(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(apiErrorText(e, "Could not load the runs."));
    } finally {
      setRefreshing(false);
    }
  };

  if (runs === null) return <Spinner />;

  return (
    <>
      <ErrorNote className="mb-4">{loadError}</ErrorNote>
      <div className="flex items-center gap-3 mb-3">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Status
          <select
            value={status}
            onChange={(e) => changeStatus(e.target.value)}
            className={`${INPUT} !w-44`}
          >
            <option value="">All</option>
            {RUN_STATUS_ORDER.map((key) => (
              <option key={key} value={key}>
                {RUN_STATUS[key].label}
              </option>
            ))}
          </select>
        </label>
        {refreshing && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
      </div>
      {runs.length === 0 ? (
        <div className={CARD}>
          <RunsTable runs={runs} now={now} />
        </div>
      ) : (
        <div className="space-y-5">
          {groupByProject(runs).map((group) => (
            <section key={group.key} className={CARD} aria-label={group.name}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
                <h2 className="font-semibold text-slate-800">
                  {group.name}
                  <span className="ml-2 text-sm font-normal text-slate-500">
                    {group.runs.length} {group.runs.length === 1 ? "run" : "runs"}
                  </span>
                </h2>
                <Link
                  to={`/training?tab=compare&project=${encodeURIComponent(group.key)}`}
                  className="text-sm text-blue-700 hover:underline focus:outline-none focus-visible:underline"
                >
                  Compare these runs
                </Link>
              </div>
              <RunsTable runs={group.runs} now={now} />
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function ComputeTab() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await trainingAPI.compute();
      setData(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(apiErrorText(e, "Could not load the GPUs. Check your connection and reload."));
    }
  }, []);
  usePolling(load, 5000, true);

  if (data === null && !loadError) return <Spinner />;
  return (
    <>
      <ErrorNote className="mb-4">{loadError}</ErrorNote>
      {data && <ComputeBoard data={data} />}
    </>
  );
}
