import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Check,
  ChevronRight,
  Loader2,
  PackagePlus,
  Play,
  RotateCcw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { trainingAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import AddModelDialog from "../components/training/AddModelDialog";
import LogPanel from "../components/training/LogPanel";
import RunCharts from "../components/training/RunCharts";
import RunFiles from "../components/training/RunFiles";
import RunValidation from "../components/training/RunValidation";
import {
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  ConfirmDialog,
  ErrorNote,
  Spinner,
  StatusBadge,
} from "../components/training/parts";
import {
  fitnessOf,
  isClassify,
  unitOf,
  baseModelLabel,
  extraToText,
  formatDateTime,
  formatDuration,
  formatMetric,
  formatNumber,
  gpuText,
  isActive,
  secondsBetween,
  statusOf,
} from "../components/training/status";
import { useNow, usePolling } from "../components/training/usePolling";

function StepIcon({ status }) {
  const s = statusOf(status);
  const base = `w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${s.solid}`;
  if (status === "running") {
    return (
      <span className={`${base} text-white`}>
        <Loader2 className="w-4 h-4 animate-spin" />
      </span>
    );
  }
  if (status === "succeeded") {
    return (
      <span className={`${base} text-white`}>
        <Check className="w-4 h-4" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className={`${base} text-white`}>
        <X className="w-4 h-4" />
      </span>
    );
  }
  if (status === "stopped") {
    return (
      <span className={`${base} text-white`}>
        <Square className="w-3 h-3" />
      </span>
    );
  }
  return <span className={`${base} border border-slate-300`} />;
}

function Steps({ steps, now }) {
  if (!steps || steps.length === 0) return null;
  return (
    <ol className="flex flex-wrap items-center gap-y-3">
      {steps.map((step, i) => {
        const s = statusOf(step.status);
        const seconds = secondsBetween(
          step.started_at,
          step.finished_at,
          step.status === "running" ? now : new Date(step.started_at || 0).getTime(),
        );
        return (
          <li key={step.key} className="flex items-center">
            {i > 0 && <span className="w-8 sm:w-14 h-px bg-slate-300 mx-2" aria-hidden="true" />}
            <span className="flex items-center gap-2">
              <StepIcon status={step.status} />
              <span>
                <span className="block text-sm font-medium text-slate-800">
                  {step.label || step.key}
                </span>
                <span className={`block text-xs ${s.text}`}>
                  {s.label}
                  {step.started_at ? `, ${formatDuration(seconds)}` : ""}
                </span>
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, children }) {
  return (
    <div className="flex gap-3 py-1 text-sm">
      <dt className="w-36 flex-shrink-0 text-slate-500">{label}</dt>
      <dd className="text-slate-800 min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default function TrainingRun() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [run, setRun] = useState(null);
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [confirm, setConfirm] = useState(""); // "stop" | "delete" | ""
  const [busy, setBusy] = useState("");
  const [addModel, setAddModel] = useState(false);
  const [added, setAdded] = useState(null); // the model that was just added

  const load = useCallback(async () => {
    try {
      const response = await trainingAPI.getRun(id);
      setRun(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(
        e?.response?.status === 404
          ? "This run does not exist any more."
          : apiErrorText(e, "Could not load the run. Check your connection and reload."),
      );
    }
  }, [id]);

  // A different run in the same page (after "Run again") starts empty.
  const shown = run && String(run.id) === String(id) ? run : null;
  const active = isActive(shown);
  // A finished run can be validated later (the Validate button). The page follows that too.
  const validateStatus = shown?.steps?.find((s) => s.key === "validate")?.status;
  const validating = !active && (validateStatus === "queued" || validateStatus === "running");
  usePolling(load, 3000, active || validating || !shown, id);
  const now = useNow(1000, active || validating);

  useEffect(() => {
    let alive = true;
    trainingAPI
      .options()
      .then((response) => {
        if (alive) setOptions(response.data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const stop = async () => {
    setBusy("stop");
    setActionError("");
    try {
      const response = await trainingAPI.stopRun(id);
      setRun(response.data);
      setConfirm("");
    } catch (e) {
      setActionError(apiErrorText(e, "Could not stop the run."));
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    setBusy("delete");
    setActionError("");
    try {
      await trainingAPI.deleteRun(id);
      navigate(`/training/jobs/${run.job}`);
    } catch (e) {
      setActionError(apiErrorText(e, "Could not delete the run."));
      setBusy("");
    }
  };

  const retry = async (kind, body) => {
    setBusy(kind);
    setActionError("");
    try {
      const response = await trainingAPI.retryRun(id, body);
      if (String(response.data.id) === String(id)) {
        setRun(response.data);
      } else {
        navigate(`/training/runs/${response.data.id}`);
      }
    } catch (e) {
      setActionError(apiErrorText(e, "Could not start the run."));
    } finally {
      setBusy("");
    }
  };

  if (loadError && !shown) {
    return (
      <div className="p-6">
        <ErrorNote>{loadError}</ErrorNote>
        <Link to="/training?tab=runs" className={`${BUTTON_SECONDARY} mt-4`}>
          Back to the runs
        </Link>
      </div>
    );
  }
  if (!shown) return <Spinner />;

  const finished = !active;
  const canStop = run.status === "queued" || run.status === "running";
  const canContinue =
    (run.status === "failed" || run.status === "stopped") && run.can_resume;
  const snapshot = run.snapshot || {};
  const hasSnapshot = typeof snapshot.train_images === "number";
  const config = run.config || {};
  const params = config.params || {};
  const extraText = extraToText(config.extra);
  const specs = options?.params || [];
  const paramRows = specs.length
    ? specs.filter((spec) => params[spec.key] !== undefined).map((spec) => ({
        key: spec.key,
        label: spec.label,
        value: params[spec.key],
        changed: String(params[spec.key]) !== String(spec.default),
      }))
    : Object.entries(params).map(([key, value]) => ({ key, label: key, value, changed: false }));
  const duration = formatDuration(
    run.finished_at ? run.duration_seconds : secondsBetween(run.started_at, null, now),
  );

  return (
    <div className="p-6">
      <nav className="flex flex-wrap items-center gap-1 text-sm text-slate-500 mb-3" aria-label="Breadcrumb">
        <Link to="/training" className="hover:text-blue-700 focus:outline-none focus-visible:underline">
          Training
        </Link>
        <ChevronRight className="w-4 h-4" />
        <Link
          to={`/training/jobs/${run.job}`}
          className="hover:text-blue-700 focus:outline-none focus-visible:underline truncate max-w-[16rem]"
        >
          {run.job_name}
        </Link>
        <ChevronRight className="w-4 h-4" />
        <span className="text-slate-800">Run {run.number}</span>
      </nav>

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-800 break-words">
              {run.job_name}, run {run.number}
            </h1>
            <StatusBadge status={run.status} />
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {run.status === "queued"
              ? `Waiting for ${run.gpu_count} ${run.gpu_count === 1 ? "GPU" : "GPUs"} since ${formatDateTime(run.queued_at)}`
              : `${gpuText(run)}${duration ? `, ${duration}` : ""}${run.started_at ? `, started ${formatDateTime(run.started_at)}` : ""}`}
            {run.created_by_name ? `, by ${run.created_by_name}` : ""}
            {run.resume && active ? ". Continues from a checkpoint" : ""}
          </p>
          {run.epochs > 0 && run.status !== "queued" && (
            <div className="mt-3 max-w-md">
              <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                <span>
                  Epoch {run.epoch} of {run.epochs}
                </span>
                {typeof run.best?.[fitnessOf(run).key] === "number" && (
                  <span>
                    Best {fitnessOf(run).label} {formatMetric(run.best[fitnessOf(run).key])}
                  </span>
                )}
              </div>
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${statusOf(run.status).solid}`}
                  style={{ width: `${Math.min(100, (run.epoch / run.epochs) * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 flex-shrink-0">
          {canStop && (
            <button
              onClick={() => {
                setActionError("");
                setConfirm("stop");
              }}
              className={BUTTON_DANGER}
            >
              <Square className="w-4 h-4" />
              Stop run
            </button>
          )}
          {run.status === "stopping" && (
            <span className="text-sm text-amber-700 py-2">Stopping. This can take a few seconds.</span>
          )}
          {canContinue && (
            <button
              onClick={() => retry("resume", { resume: true })}
              disabled={!!busy}
              className={BUTTON_PRIMARY}
            >
              {busy === "resume" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Continue from checkpoint
            </button>
          )}
          {finished && run.has_weights && (
            <button
              onClick={() => {
                setAdded(null);
                setAddModel(true);
              }}
              className={BUTTON_PRIMARY}
              title="Copy the weights of this run to the Models page"
            >
              <PackagePlus className="w-4 h-4" />
              Add to Models
            </button>
          )}
          {finished && (
            <>
              <button
                onClick={() => retry("again", {})}
                disabled={!!busy}
                className={BUTTON_SECONDARY}
                title="A new run with the same settings and a new data snapshot"
              >
                {busy === "again" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                Run again
              </button>
              {hasSnapshot && (
                <button
                  onClick={() => retry("same", { same_data: true })}
                  disabled={!!busy}
                  className={BUTTON_SECONDARY}
                  title="A new run with the same settings and the data snapshot of this run"
                >
                  {busy === "same" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                  Run again on the same data
                </button>
              )}
              <button
                onClick={() => {
                  setActionError("");
                  setConfirm("delete");
                }}
                className={BUTTON_DANGER}
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            </>
          )}
        </div>
      </div>

      {!confirm && <ErrorNote className="mb-4">{actionError}</ErrorNote>}
      {loadError && <ErrorNote className="mb-4">{loadError}</ErrorNote>}
      {added && (
        <p role="status" className="mb-4 p-3 text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg">
          Added to Models as "{added.name}", version {added.version}.{" "}
          <Link to="/models" className="font-medium underline focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 rounded">
            Open Models
          </Link>
        </p>
      )}
      {!added && run.models?.length > 0 && (
        <p className="mb-4 text-sm text-slate-600">
          On the{" "}
          <Link to="/models" className="text-blue-700 hover:underline focus:outline-none focus-visible:underline">
            Models page
          </Link>{" "}
          as {run.models.map((m) => `"${m.name}" version ${m.version}`).join(", ")}.
        </p>
      )}

      <div className={`${CARD} p-5 mb-5`}>
        <Steps steps={run.steps} now={now} />
        {run.status === "failed" && run.error_message && (
          <div role="alert" className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg">
            <p className="text-sm font-medium text-red-800 mb-1">The run failed</p>
            <pre className="text-xs text-red-800 whitespace-pre-wrap break-words font-mono max-h-48 overflow-auto">
              {run.error_message}
            </pre>
          </div>
        )}
        {run.status !== "failed" && run.error_message && (
          <p className="mt-4 text-sm text-slate-600 whitespace-pre-wrap">{run.error_message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <RunCharts run={run} />

          <div className={`${CARD} p-5`}>
            <h2 className="font-semibold text-slate-800 mb-3">Log</h2>
            <LogPanel key={run.id} runId={run.id} active={active} />
          </div>

          <div className={`${CARD} p-5`}>
            <h2 className="font-semibold text-slate-800 mb-3">Files</h2>
            <RunFiles runId={run.id} refreshKey={`${run.status}-${run.epoch}`} />
          </div>
        </div>

        <div className="space-y-5">
          <div className={`${CARD} p-5`}>
            <h2 className="font-semibold text-slate-800 mb-2">Data snapshot</h2>
            {!hasSnapshot ? (
              <p className="text-sm text-slate-500">
                {active
                  ? "The snapshot is not ready yet."
                  : "This run stopped before the snapshot was ready."}
              </p>
            ) : (
              <>
                <dl>
                  <Fact label="Train images">{formatNumber(snapshot.train_images)}</Fact>
                  <Fact label="Validation images">{formatNumber(snapshot.val_images)}</Fact>
                  {snapshot.reused_from && (
                    <Fact label="Taken from">
                      <Link
                        to={`/training/runs/${snapshot.reused_from}`}
                        className="text-blue-700 hover:underline focus:outline-none focus-visible:underline"
                      >
                        the snapshot of run id {snapshot.reused_from}
                      </Link>
                    </Fact>
                  )}
                  {snapshot.missing_files > 0 && (
                    <Fact label="Left out">
                      {formatNumber(snapshot.missing_files)} images whose file is not on this server
                    </Fact>
                  )}
                  {snapshot.skipped_empty > 0 && (
                    <Fact label={isClassify(run) ? "No class" : "No boxes"}>
                      {formatNumber(snapshot.skipped_empty)} images left out
                    </Fact>
                  )}
                  {snapshot.clipped_boxes > 0 && (
                    <Fact label="Boxes cut">
                      {formatNumber(snapshot.clipped_boxes)} boxes reached over the image edge and were cut to fit
                    </Fact>
                  )}
                  {snapshot.dropped_boxes > 0 && (
                    <Fact label="Boxes dropped">
                      {formatNumber(snapshot.dropped_boxes)} boxes were fully outside the image
                    </Fact>
                  )}
                </dl>
                {snapshot.classes?.length > 0 && (
                  <table className="w-full text-sm mt-3">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200">
                        <th className="py-1.5 font-medium">Class</th>
                        <th className="py-1.5 font-medium text-right">Train {unitOf(run)}</th>
                        <th className="py-1.5 font-medium text-right">Val {unitOf(run)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.classes.map((c, i) => (
                        <tr key={c.name} className="border-b border-slate-100 last:border-0">
                          <td className="py-1.5 text-slate-800">
                            <span className="text-slate-400 tabular-nums mr-2">{i}</span>
                            {c.name}
                          </td>
                          <td className="py-1.5 text-right tabular-nums text-slate-600">{formatNumber(c.train_boxes)}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-600">{formatNumber(c.val_boxes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>

          <div className={`${CARD} p-5`}>
            <h2 className="font-semibold text-slate-800 mb-2">Settings of this run</h2>
            <dl>
              <Fact label="Start model">{baseModelLabel(config.model?.base, options)}</Fact>
              <Fact label="GPUs asked">{run.gpu_count}</Fact>
              <Fact label="Priority">{run.priority}</Fact>
              {paramRows.map((row) => (
                <Fact key={row.key} label={row.label}>
                  <span className={row.changed ? "font-medium" : ""}>{String(row.value)}</span>
                </Fact>
              ))}
              {extraText && (
                <Fact label="Extra arguments">
                  <pre className="font-mono text-xs whitespace-pre-wrap">{extraText}</pre>
                </Fact>
              )}
            </dl>
            {specs.length > 0 && (
              <p className="text-xs text-slate-500 mt-2">
                Values in bold differ from the default.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <RunValidation run={run} active={active} onRun={setRun} />
      </div>

      {addModel && (
        <AddModelDialog
          run={run}
          onClose={() => setAddModel(false)}
          onAdded={(model) => {
            setAddModel(false);
            setAdded(model);
            load();
          }}
        />
      )}

      {confirm === "stop" && (
        <ConfirmDialog
          title="Stop this run?"
          confirmLabel="Stop run"
          onConfirm={stop}
          onClose={() => setConfirm("")}
          busy={busy === "stop"}
          error={actionError}
        >
          {run.status === "queued"
            ? "The run leaves the queue."
            : "Training stops now. The weights saved so far stay, and you can continue from the last checkpoint later."}
        </ConfirmDialog>
      )}
      {confirm === "delete" && (
        <ConfirmDialog
          title="Delete this run?"
          confirmLabel="Delete run and files"
          onConfirm={remove}
          onClose={() => setConfirm("")}
          busy={busy === "delete"}
          error={actionError}
        >
          The run and all its files are deleted from the server: the weights,
          the log, the plots and the data snapshot. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
