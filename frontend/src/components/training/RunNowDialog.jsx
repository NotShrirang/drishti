import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Play } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  Dialog,
  ErrorNote,
  INPUT,
} from "./parts";
import { extraToText } from "./status";

// A finished run whose own data snapshot can be used again.
function hasSnapshot(run) {
  if (run.has_snapshot !== undefined) return run.has_snapshot;
  const step = (run.steps || []).find((s) => s.key === "snapshot");
  return (
    ["succeeded", "failed", "stopped"].includes(run.status) &&
    step?.status === "succeeded"
  );
}

// Starts a run of a job. The values changed here are for this run only.
// "job" needs id, name, config, gpu_count and priority. Its runs are loaded here.
export default function RunNowDialog({ job, maxGpus, onClose }) {
  const navigate = useNavigate();
  const params = job.config?.params || {};
  const [epochs, setEpochs] = useState(String(params.epochs ?? ""));
  const [imgsz, setImgsz] = useState(String(params.imgsz ?? ""));
  const [batch, setBatch] = useState(String(params.batch ?? ""));
  const [gpuCount, setGpuCount] = useState(job.gpu_count || 1);
  const [priority, setPriority] = useState(String(job.priority ?? 0));
  const [extra, setExtra] = useState(extraToText(job.config?.extra));
  const [reuseRun, setReuseRun] = useState("");
  const [runs, setRuns] = useState(job.runs || []);
  const [limit, setLimit] = useState(maxGpus || 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [detail, options] = await Promise.all([
          job.runs ? null : trainingAPI.getJob(job.id),
          maxGpus ? null : trainingAPI.options(),
        ]);
        if (!alive) return;
        if (detail) setRuns(detail.data.runs || []);
        if (options) setLimit(options.data.max_gpus || 1);
      } catch {
        // The dialog still works without the list of old runs.
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [job.id, job.runs, maxGpus]);

  const snapshotRuns = runs.filter(hasSnapshot);
  const gpuChoices = Array.from(
    { length: Math.max(limit || 1, gpuCount) },
    (_, i) => i + 1,
  );

  const start = async () => {
    setBusy(true);
    setError("");
    const changed = {};
    if (epochs !== "" && Number(epochs) !== params.epochs) changed.epochs = epochs;
    if (imgsz !== "" && Number(imgsz) !== params.imgsz) changed.imgsz = imgsz;
    if (batch !== "" && Number(batch) !== params.batch) changed.batch = batch;
    const config = { params: changed, extra };
    if (reuseRun) config.data = { reuse_run: Number(reuseRun) };
    try {
      const response = await trainingAPI.runJob(job.id, {
        config,
        gpu_count: gpuCount,
        priority,
      });
      navigate(`/training/runs/${response.data.id}`);
    } catch (e) {
      setError(apiErrorText(e, "Could not start the run. Try again."));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Run "${job.name}"`}
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button onClick={start} disabled={busy} className={BUTTON_PRIMARY}>
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            Run now
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-500">
        Changes here are for this run only. The job keeps its saved values.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 mb-1">
            Epochs
          </span>
          <input
            type="number"
            min="1"
            value={epochs}
            onChange={(e) => setEpochs(e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 mb-1">
            Image size
          </span>
          <input
            type="number"
            min="32"
            value={imgsz}
            onChange={(e) => setImgsz(e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 mb-1">
            Batch size
          </span>
          <input
            type="number"
            min="-1"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            className={INPUT}
          />
        </label>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 mb-1">
            GPUs
          </span>
          <select
            value={gpuCount}
            onChange={(e) => setGpuCount(Number(e.target.value))}
            className={INPUT}
          >
            {gpuChoices.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block text-sm font-medium text-slate-700 mb-1">
            Priority
          </span>
          <input
            type="number"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className={INPUT}
          />
          <span className="block text-xs text-slate-500 mt-1">
            A higher number starts earlier in the queue.
          </span>
        </label>
      </div>
      <label className="block">
        <span className="block text-sm font-medium text-slate-700 mb-1">
          Data
        </span>
        <select
          value={reuseRun}
          onChange={(e) => setReuseRun(e.target.value)}
          className={INPUT}
        >
          <option value="">Take a new snapshot of the data</option>
          {snapshotRuns.map((run) => (
            <option key={run.id} value={run.id}>
              Use the data snapshot of run {run.number} again
            </option>
          ))}
        </select>
        <span className="block text-xs text-slate-500 mt-1">
          A new snapshot includes images verified since the last run. An old
          snapshot gives a fair comparison with that run.
        </span>
      </label>
      <label className="block">
        <span className="block text-sm font-medium text-slate-700 mb-1">
          Extra arguments{" "}
          <span className="text-slate-400 font-normal">(optional)</span>
        </span>
        <textarea
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          rows={3}
          spellCheck={false}
          placeholder="copy_paste: 0.1"
          className={`${INPUT} font-mono`}
        />
      </label>
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
}
