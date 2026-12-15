import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { CARD } from "./parts";
import {
  RUN_STATUS,
  formatDuration,
  secondsBetween,
  statusOf,
} from "./status";

// The time ranges the lanes can show. The server sends the runs of the last 24 hours.
const WINDOWS = [1, 6, 24];
// The lane is cut into 8 parts. Each tick is this many eighths back from now.
const TICKS = [8, 7, 6, 5, 4, 3, 2, 1];

function tickLabel(hoursAgo) {
  if (hoursAgo >= 1 && Number.isInteger(hoursAgo)) return `${hoursAgo} h ago`;
  return `${Math.round(hoursAgo * 60)} min ago`;
}

function gpuLanes(data) {
  if (data.cpu_only) {
    return [{ key: "cpu", label: "CPU", cpu: true, allowed: true }];
  }
  const allowed = new Set(data.allowed_gpus || []);
  const byIndex = new Map();
  (data.gpus || []).forEach((gpu) => byIndex.set(gpu.index, gpu));
  const indexes = new Set([...byIndex.keys(), ...allowed]);
  [...(data.running || []), ...(data.recent || [])].forEach((run) =>
    (run.gpu_ids || []).forEach((id) => indexes.add(id)),
  );
  return [...indexes]
    .sort((a, b) => a - b)
    .map((index) => ({
      key: `gpu-${index}`,
      index,
      label: `GPU ${index}`,
      gpu: byIndex.get(index),
      // With no heartbeat yet, the allowed list is empty and every GPU counts as usable.
      allowed: allowed.size === 0 || allowed.has(index),
    }));
}

function runsOfLane(lane, runs) {
  if (lane.cpu) return runs;
  return runs.filter((run) => (run.gpu_ids || []).includes(lane.index));
}

function Block({ run, startMs, nowMs, windowMs }) {
  const s = statusOf(run.status);
  const from = Math.max(new Date(run.started_at).getTime(), startMs);
  const to = run.finished_at ? new Date(run.finished_at).getTime() : nowMs;
  if (to <= startMs) return null;
  const left = ((from - startMs) / windowMs) * 100;
  const width = Math.max(((to - from) / windowMs) * 100, 0.6);
  const live = !run.finished_at;
  const duration = formatDuration(
    secondsBetween(run.started_at, run.finished_at, nowMs),
  );
  const label = `${run.job_name} #${run.number}`;
  return (
    <Link
      to={`/training/runs/${run.id}`}
      title={`${label}: ${s.label}, ${duration}`}
      aria-label={`${label}: ${s.label}, ${duration}`}
      style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
      className={`absolute top-1.5 bottom-1.5 rounded ${s.solid} text-white text-xs font-medium px-1.5 flex items-center overflow-hidden whitespace-nowrap hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-blue-500 ${
        live ? "rounded-r-none" : ""
      }`}
    >
      <span className="truncate">{label}</span>
      {live && (
        <span className="absolute right-0 top-0 bottom-0 w-1 bg-white/70 animate-pulse" />
      )}
    </Link>
  );
}

function LaneHeader({ lane }) {
  const gpu = lane.gpu;
  const usedShare =
    gpu && gpu.memory_total ? (gpu.memory_used / gpu.memory_total) * 100 : 0;
  return (
    <div className="w-44 flex-shrink-0 pr-3 py-2">
      <div className="text-sm font-medium text-slate-800">{lane.label}</div>
      {gpu ? (
        <>
          <div className="text-xs text-slate-500 truncate" title={gpu.name}>
            {gpu.name}
          </div>
          <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-slate-500 rounded-full"
              style={{ width: `${Math.min(usedShare, 100)}%` }}
            />
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {(gpu.memory_used / 1024).toFixed(1)} of{" "}
            {(gpu.memory_total / 1024).toFixed(0)} GB, {gpu.utilization}% busy
          </div>
        </>
      ) : (
        <div className="text-xs text-slate-400">
          {lane.cpu ? "No GPU on this server" : "No live numbers"}
        </div>
      )}
    </div>
  );
}

export default function ComputeBoard({ data }) {
  const [hours, setHours] = useState(24);
  const windowMs = hours * 3600 * 1000;
  const nowMs = new Date(data.server_time).getTime();
  const startMs = nowMs - windowMs;
  const lanes = gpuLanes(data);
  const runs = [...(data.recent || []), ...(data.running || [])].filter(
    (run) => run.started_at,
  );
  const queue = data.queue || [];
  const legend = ["running", "stopping", "succeeded", "failed", "stopped"];

  return (
    <div className="space-y-4">
      {!data.trainer?.alive && (
        <div
          role="alert"
          className="p-3 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2 text-amber-900 text-sm"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            The trainer is not running. Queued runs wait until it starts.
          </span>
        </div>
      )}
      {data.no_gpu && (
        <div
          role="alert"
          className="p-3 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2 text-amber-900 text-sm"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            The trainer cannot see any GPU. Queued runs wait. If this stays for more than a
            minute, restart the trainer container on the server.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_20rem] gap-4 items-start">
        <div className={`${CARD} p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-3">
              <h2 className="font-semibold text-slate-800">GPUs</h2>
              <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden" role="group" aria-label="Time range">
                {WINDOWS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHours(h)}
                    aria-pressed={hours === h}
                    className={`px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      hours === h
                        ? "bg-blue-600 text-white"
                        : "bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    Last {h} h
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {legend.map((key) => (
                <span
                  key={key}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-600"
                >
                  <span className={`w-2.5 h-2.5 rounded-sm ${RUN_STATUS[key].solid}`} />
                  {RUN_STATUS[key].label}
                </span>
              ))}
            </div>
          </div>

          {lanes.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No GPU is known yet. The list appears when the trainer starts.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[46rem]">
                {lanes.map((lane) => {
                  const laneRuns = runsOfLane(lane, runs);
                  return (
                    <div
                      key={lane.key}
                      className="flex items-stretch border-t border-slate-100 first:border-t-0"
                    >
                      <LaneHeader lane={lane} />
                      <div
                        className={`relative flex-1 min-h-[3.5rem] border-l border-slate-200 ${
                          lane.allowed
                            ? "bg-slate-50"
                            : "bg-[repeating-linear-gradient(135deg,#f1f5f9_0,#f1f5f9_6px,#e2e8f0_6px,#e2e8f0_12px)]"
                        }`}
                      >
                        {TICKS.map((t) => (
                          <span
                            key={t}
                            className="absolute top-0 bottom-0 border-l border-slate-200/80"
                            style={{ left: `${((8 - t) / 8) * 100}%` }}
                          />
                        ))}
                        {!lane.allowed && (
                          <span className="absolute inset-0 flex items-center px-3 text-xs text-slate-600">
                            Kept for auto annotation
                          </span>
                        )}
                        {lane.allowed && laneRuns.length === 0 && (
                          <span className="absolute inset-0 flex items-center px-3 text-xs text-slate-400">
                            Free
                          </span>
                        )}
                        {laneRuns.map((run) => (
                          <Block
                            key={run.id}
                            run={run}
                            startMs={startMs}
                            nowMs={nowMs}
                            windowMs={windowMs}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
                <div className="flex">
                  <div className="w-44 flex-shrink-0" />
                  <div className="relative flex-1 h-6 border-l border-slate-200">
                    {TICKS.map((t) => (
                      <span
                        key={t}
                        className="absolute top-1 text-xs text-slate-400 -translate-x-1/2 tabular-nums"
                        style={{ left: `${((8 - t) / 8) * 100}%` }}
                      >
                        {t === 8 ? "" : tickLabel((hours * t) / 8)}
                      </span>
                    ))}
                    <span className="absolute top-1 right-0 text-xs text-slate-500">
                      now
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className={`${CARD} p-4`}>
          <h2 className="font-semibold text-slate-800 mb-1">Queue</h2>
          <p className="text-xs text-slate-500 mb-3">
            Runs start in this order when enough GPUs are free.
          </p>
          {queue.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No run is waiting.</p>
          ) : (
            <ol className="space-y-2">
              {queue.map((run, i) => (
                <li key={run.id}>
                  <Link
                    to={`/training/runs/${run.id}`}
                    className="flex items-start gap-3 p-2 -mx-2 rounded-lg hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-medium flex items-center justify-center flex-shrink-0 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-800 truncate">
                        {run.job_name} #{run.number}
                      </span>
                      <span className="block text-xs text-slate-500">
                        Needs {run.gpu_count} {run.gpu_count === 1 ? "GPU" : "GPUs"}
                        , priority {run.priority}
                        {run.resume ? ", continues from a checkpoint" : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
