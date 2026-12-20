import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ChevronRight, Copy, Edit2, Play, Trash2 } from "lucide-react";
import { trainingAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import DataFlow from "../components/training/DataFlow";
import RunNowDialog from "../components/training/RunNowDialog";
import {
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  ConfirmDialog,
  ErrorNote,
  RunsTable,
  Spinner,
} from "../components/training/parts";
import {
  baseModelLabel,
  extraToText,
  isActive,
} from "../components/training/status";
import { useNow, usePolling } from "../components/training/usePolling";

const STATUS_LABELS = {
  verified: "verified",
  annotated: "annotated",
  being_annotated: "in progress",
  inferred: "not started",
};

function Row({ label, children }) {
  return (
    <div className="flex gap-3 py-1.5 text-sm">
      <dt className="w-32 flex-shrink-0 text-slate-500">{label}</dt>
      <dd className="text-slate-800 min-w-0 break-words">{children}</dd>
    </div>
  );
}

function names(ids, lookup) {
  return ids.map((id) => lookup.get(id) || `#${id}`).join(", ");
}

export default function TrainingJob() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [job, setJob] = useState(null);
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState(location.state?.error || "");
  const [showRun, setShowRun] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await trainingAPI.getJob(id);
      setJob(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(
        e?.response?.status === 404
          ? "This job does not exist any more."
          : apiErrorText(e, "Could not load the job. Check your connection and reload."),
      );
    }
  }, [id]);

  const anyActive = (job?.runs || []).some(isActive);
  usePolling(load, 5000, anyActive, id);
  const now = useNow(1000, anyActive);

  // The options depend on the kind of the job, so they load when the job is known.
  const template = job?.template;
  useEffect(() => {
    if (!template) return undefined;
    let alive = true;
    trainingAPI
      .options(template)
      .then((response) => {
        if (alive) setOptions(response.data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [template]);

  const clone = async () => {
    setActionError("");
    try {
      const response = await trainingAPI.cloneJob(id);
      navigate(`/training/jobs/${response.data.id}/edit`);
    } catch (e) {
      setActionError(apiErrorText(e, "Could not clone the job."));
    }
  };

  const remove = async () => {
    setBusy(true);
    setActionError("");
    try {
      await trainingAPI.deleteJob(id);
      navigate("/training");
    } catch (e) {
      setActionError(apiErrorText(e, "Could not delete the job."));
      setBusy(false);
    }
  };

  if (loadError && !job) {
    return (
      <div className="p-6">
        <ErrorNote>{loadError}</ErrorNote>
        <Link to="/training" className={`${BUTTON_SECONDARY} mt-4`}>
          Back to Training
        </Link>
      </div>
    );
  }
  if (!job) return <Spinner />;

  const config = job.config || {};
  const data = config.data || {};
  const split = data.split || {};
  const projectNames = new Map();
  const batchNames = new Map();
  (options?.projects || []).forEach((project) => {
    projectNames.set(project.id, project.name);
    project.batches.forEach((batch) => batchNames.set(batch.id, batch.name));
  });
  const changedParams = (options?.params || []).filter((spec) => {
    const value = config.params?.[spec.key];
    return value !== undefined && String(value) !== String(spec.default);
  });
  const classChanges = Object.entries(data.class_map || {});
  const batchRules = Object.entries(data.batch_rules || {});
  const extraText = extraToText(config.extra);

  return (
    <div className="p-6">
      <nav className="flex items-center gap-1 text-sm text-slate-500 mb-3" aria-label="Breadcrumb">
        <Link to="/training" className="hover:text-blue-700 focus:outline-none focus-visible:underline">
          Training
        </Link>
        <ChevronRight className="w-4 h-4" />
        <span className="text-slate-800 truncate">{job.name}</span>
      </nav>

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-800 break-words">{job.name}</h1>
          {job.description && (
            <p className="text-slate-500 mt-1 whitespace-pre-wrap">{job.description}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 flex-shrink-0">
          <button onClick={() => setShowRun(true)} className={BUTTON_PRIMARY}>
            <Play className="w-4 h-4" />
            Run now
          </button>
          <Link to={`/training/jobs/${job.id}/edit`} className={BUTTON_SECONDARY}>
            <Edit2 className="w-4 h-4" />
            Edit
          </Link>
          <button onClick={clone} className={BUTTON_SECONDARY}>
            <Copy className="w-4 h-4" />
            Clone
          </button>
          <button
            onClick={() => {
              setActionError("");
              setDeleting(true);
            }}
            className={BUTTON_DANGER}
          >
            <Trash2 className="w-4 h-4" />
            Delete
          </button>
        </div>
      </div>

      {!deleting && <ErrorNote className="mb-4">{actionError}</ErrorNote>}

      <DataFlow job={job} options={options} onSaved={setJob} />

      <div className="grid grid-cols-1 xl:grid-cols-[22rem_minmax(0,1fr)] gap-5 items-start">
        <div className={`${CARD} p-5`}>
          <h2 className="font-semibold text-slate-800 mb-2">Settings</h2>
          <dl className="divide-y divide-slate-100">
            <Row label="Projects">
              {data.project_ids?.length ? names(data.project_ids, projectNames) : "None"}
            </Row>
            {data.batch_ids?.length > 0 && (
              <Row label="Single batches">{names(data.batch_ids, batchNames)}</Row>
            )}
            <Row label="Images used">
              {(data.statuses || []).map((s) => STATUS_LABELS[s] || s).join(", ")}
              {job.task === "classify"
                ? `. Images with no class are left out${
                    data.min_train_images > 0
                      ? `. Classes with fewer than ${data.min_train_images} training images get augmented copies`
                      : ""
                  }${
                    data.max_train_images > 0
                      ? `. Classes with more than ${data.max_train_images} training images keep a random ${data.max_train_images}`
                      : ""
                  }${
                    data.max_val_images > 0
                      ? `. Classes with more than ${data.max_val_images} validation images keep a random ${data.max_val_images}`
                      : ""
                  }`
                : data.include_empty === false
                  ? ". Images with no boxes are left out"
                  : ""}
            </Row>
            <Row label="Validation">
              {split.mode === "batch"
                ? `Batches: ${names(split.val_batch_ids || [], batchNames)}`
                : `${Math.round((split.val_ratio ?? 0.1) * 100)}% of the images, seed ${split.seed ?? 0}`}
            </Row>
            {classChanges.length > 0 && (
              <Row label="Class changes">
                <ul className="space-y-0.5">
                  {classChanges.map(([name, target]) => (
                    <li key={name}>
                      {target === null ? `${name} is left out` : `${name} becomes ${target}`}
                    </li>
                  ))}
                </ul>
              </Row>
            )}
            {batchRules.length > 0 && (
              <Row label="Batch rules">
                <ul className="space-y-0.5">
                  {batchRules.map(([batchId, rule]) => {
                    const changes = Object.keys(rule.class_map || {}).length;
                    const parts = [];
                    if (rule.share < 1) parts.push(`${Math.round(rule.share * 100)}% of its images`);
                    if (changes) parts.push(`${changes} class ${changes === 1 ? "change" : "changes"}`);
                    return (
                      <li key={batchId}>
                        {batchNames.get(Number(batchId)) || `#${batchId}`}: {parts.join(", ")}
                      </li>
                    );
                  })}
                </ul>
              </Row>
            )}
            <Row label="Start model">{baseModelLabel(config.model?.base, options)}</Row>
            <Row label="Compute">
              {job.gpu_count} {job.gpu_count === 1 ? "GPU" : "GPUs"}, priority {job.priority}
            </Row>
            <Row label="Epochs">{config.params?.epochs}</Row>
            <Row label="Image size">{config.params?.imgsz}</Row>
            <Row label="Batch size">{config.params?.batch}</Row>
            {changedParams
              .filter((spec) => !["epochs", "imgsz", "batch"].includes(spec.key))
              .map((spec) => (
                <Row key={spec.key} label={spec.label}>
                  {String(config.params[spec.key])}
                  <span className="text-slate-400"> (default {String(spec.default)})</span>
                </Row>
              ))}
            {extraText && (
              <Row label="Extra arguments">
                <pre className="font-mono text-xs whitespace-pre-wrap">{extraText}</pre>
              </Row>
            )}
          </dl>
          <p className="text-xs text-slate-500 mt-3">
            Parameters not listed here use their default value.
          </p>
        </div>

        <div className={CARD}>
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-semibold text-slate-800">Runs</h2>
          </div>
          {job.runs?.length ? (
            <RunsTable runs={job.runs} showJob={false} now={now} />
          ) : (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500 mb-3">
                This job has not run yet.
              </p>
              <button onClick={() => setShowRun(true)} className={BUTTON_PRIMARY}>
                <Play className="w-4 h-4" />
                Run now
              </button>
            </div>
          )}
        </div>
      </div>

      {showRun && (
        <RunNowDialog
          job={job}
          maxGpus={options?.max_gpus}
          onClose={() => setShowRun(false)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this job?"
          confirmLabel="Delete job"
          onConfirm={remove}
          onClose={() => setDeleting(false)}
          busy={busy}
          error={actionError}
        >
          "{job.name}" and its runs leave the lists. The files of the runs
          stay on the server.
        </ConfirmDialog>
      )}
    </div>
  );
}
