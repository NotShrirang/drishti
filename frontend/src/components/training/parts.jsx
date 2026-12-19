import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Loader2, X } from "lucide-react";
import {
  fitnessOf,
  isClassify,
  formatDateTime,
  formatDuration,
  formatMetric,
  gpuText,
  secondsBetween,
  statusOf,
} from "./status";

export const BUTTON_PRIMARY =
  "inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";
export const BUTTON_SECONDARY =
  "inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 border border-slate-300 px-4 py-2 rounded-lg transition-colors text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";
export const BUTTON_DANGER =
  "inline-flex items-center justify-center gap-2 bg-white hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed text-red-700 border border-red-300 px-4 py-2 rounded-lg transition-colors text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2";
export const INPUT =
  "w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-500";
export const CARD = "bg-white rounded-xl shadow-sm border border-slate-200";

export function Spinner() {
  return (
    <div className="flex items-center justify-center h-full min-h-[12rem]">
      <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
    </div>
  );
}

export function ErrorNote({ children, className = "" }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className={`p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-red-700 text-sm ${className}`}
    >
      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <span className="whitespace-pre-wrap break-words min-w-0">{children}</span>
    </div>
  );
}

export function StatusBadge({ status }) {
  const s = statusOf(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${s.badge}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${s.solid} ${
          status === "running" ? "animate-pulse" : ""
        }`}
      />
      {s.label}
    </span>
  );
}

// A small square for one run in a row of recent runs.
export function StateMark({ run }) {
  const s = statusOf(run.status);
  return (
    <Link
      to={`/training/runs/${run.id}`}
      title={`Run ${run.number}: ${s.label}`}
      aria-label={`Run ${run.number}: ${s.label}`}
      onClick={(e) => e.stopPropagation()}
      className={`block w-3.5 h-5 rounded-sm ${s.solid} hover:ring-2 hover:ring-offset-1 hover:ring-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-blue-500 ${
        run.status === "running" ? "animate-pulse" : ""
      }`}
    />
  );
}

// Oldest on the left, newest on the right. "runs" comes newest first.
export function RecentRuns({ runs }) {
  if (!runs || runs.length === 0) {
    return <span className="text-xs text-slate-400">No runs yet</span>;
  }
  return (
    <div className="flex items-center gap-1">
      {[...runs].reverse().map((run) => (
        <StateMark key={run.id} run={run} />
      ))}
    </div>
  );
}

export function RunsTable({ runs, showJob = true, now }) {
  const navigate = useNavigate();
  if (!runs || runs.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        No runs here yet.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            {showJob && <th className="px-4 py-2.5 font-medium">Job</th>}
            <th className="px-4 py-2.5 font-medium">Run</th>
            <th className="px-4 py-2.5 font-medium">Status</th>
            <th className="px-4 py-2.5 font-medium">Epoch</th>
            <th className="px-4 py-2.5 font-medium" title="mAP50-95 for a box model, top-1 accuracy for a classifier">
              Best score
            </th>
            <th className="px-4 py-2.5 font-medium">GPUs</th>
            <th className="px-4 py-2.5 font-medium">Started</th>
            <th className="px-4 py-2.5 font-medium">Duration</th>
            <th className="px-4 py-2.5 font-medium">By</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr
              key={run.id}
              tabIndex={0}
              onClick={() => navigate(`/training/runs/${run.id}`)}
              onKeyDown={(e) => {
                if (e.key === "Enter") navigate(`/training/runs/${run.id}`);
              }}
              className="border-b border-slate-100 last:border-0 hover:bg-slate-50 cursor-pointer focus:outline-none focus-visible:bg-blue-50"
            >
              {showJob && (
                <td className="px-4 py-2.5 text-slate-800 max-w-[16rem] truncate">
                  {run.job_name}
                </td>
              )}
              <td className="px-4 py-2.5 text-slate-800 whitespace-nowrap">
                Run {run.number}
              </td>
              <td className="px-4 py-2.5">
                <StatusBadge status={run.status} />
              </td>
              <td className="px-4 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                {run.epochs ? `${run.epoch} of ${run.epochs}` : ""}
              </td>
              <td className="px-4 py-2.5 text-slate-600 tabular-nums whitespace-nowrap" title={fitnessOf(run).label}>
                {formatMetric(run.best?.[fitnessOf(run).key])}
                {isClassify(run) && run.best?.[fitnessOf(run).key] !== undefined && (
                  <span className="ml-1 text-xs text-slate-400">top-1</span>
                )}
              </td>
              <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                {gpuText(run)}
              </td>
              <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                {run.started_at ? formatDateTime(run.started_at) : "Not started"}
              </td>
              <td className="px-4 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                {formatDuration(
                  run.finished_at || !now
                    ? run.duration_seconds
                    : secondsBetween(run.started_at, null, now),
                )}
              </td>
              <td className="px-4 py-2.5 text-slate-600">
                {run.created_by_name || ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// "full" fills almost the whole window, for looking at a picture.
export function Dialog({ title, onClose, children, footer, wide = false, full = false }) {
  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white rounded-xl shadow-xl w-full flex flex-col ${
          full ? "h-full max-w-none" : `max-h-[90dvh] ${wide ? "max-w-2xl" : "max-w-md"}`
        }`}
      >
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-slate-400 hover:text-slate-600 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className={`p-5 space-y-4 overflow-y-auto ${full ? "flex-1" : ""}`}>{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-3 p-5 border-t border-slate-200">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
  busy,
  error,
  danger = true,
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={BUTTON_SECONDARY} autoFocus>
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={danger ? BUTTON_DANGER : BUTTON_PRIMARY}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm text-slate-600">{children}</div>
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
}
