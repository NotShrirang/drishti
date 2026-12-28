import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { batchesAPI } from "../services/api";

// "How much" part of the Download Batch dialog: export all of the scope, a percent of it,
// or as many images as fit in a size limit. The server tells the count and the average
// file size, so the dialog shows what the choice means before the export starts.
//
// onChange gets null (export everything) or { limitCount, pick }.

const PICKS = [
  { value: "spread", label: "Spread evenly", hint: "Every n-th image, so video frames cover the whole drive" },
  { value: "random", label: "Random", hint: "A random choice" },
  { value: "first", label: "First by file name", hint: "The first images in file name order" },
];

function formatBytes(bytes) {
  if (bytes == null) return "?";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function ExportAmount({ batchId, scopeKey, getScopeOpts, onChange }) {
  const [mode, setMode] = useState("all"); // "all" | "percent" | "size"
  const [percent, setPercent] = useState(10);
  const [sizeGb, setSizeGb] = useState(5);
  const [pick, setPick] = useState("spread");
  const [estimate, setEstimate] = useState(null);
  const [loading, setLoading] = useState(false);

  // Count and size of the scope. Asked again when the scope changes.
  useEffect(() => {
    let live = true;
    setLoading(true);
    batchesAPI
      .getExportEstimate(batchId, getScopeOpts())
      .then((res) => live && setEstimate(res.data))
      .catch(() => live && setEstimate(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // getScopeOpts changes with every render; scopeKey says when the scope really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, scopeKey]);

  const total = estimate?.count ?? 0;
  const avg = estimate?.avg_bytes ?? null;
  let count = total;
  if (mode === "percent") {
    count = Math.max(1, Math.round((total * Math.min(100, Math.max(1, percent))) / 100));
  } else if (mode === "size" && avg) {
    count = Math.max(1, Math.floor((Math.max(0.1, sizeGb) * 1024 ** 3) / avg));
  }
  count = Math.min(count, total);
  const limited = mode !== "all" && count < total;

  useEffect(() => {
    onChange(limited ? { limitCount: count, pick } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limited, count, pick]);

  const tab = (value, label, disabled = false) => (
    <button
      type="button"
      key={value}
      disabled={disabled}
      onClick={() => setMode(value)}
      className={`flex-1 px-3 py-1.5 text-sm rounded-md transition-colors ${
        mode === value ? "bg-white shadow text-blue-700 font-medium" : "text-slate-600 hover:text-slate-800"
      } disabled:opacity-40`}
    >
      {label}
    </button>
  );

  return (
    <div className="mt-3">
      <label className="block text-sm font-medium text-slate-700 mb-1">How much</label>
      <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
        {tab("all", "All")}
        {tab("percent", "Percent")}
        {tab("size", "Size limit", !avg)}
      </div>

      {mode === "percent" && (
        <div className="flex items-center gap-3 mt-2">
          <input
            type="range"
            min="1"
            max="100"
            value={percent}
            onChange={(e) => setPercent(parseInt(e.target.value, 10))}
            className="flex-1 accent-blue-600"
          />
          <input
            type="number"
            min="1"
            max="100"
            value={percent}
            onChange={(e) => setPercent(parseInt(e.target.value, 10) || 1)}
            className="w-20 px-2 py-1.5 border border-slate-300 rounded-lg text-sm"
          />
          <span className="text-sm text-slate-500">%</span>
        </div>
      )}

      {mode === "size" && (
        <div className="flex items-center gap-2 mt-2">
          <span className="text-sm text-slate-600">At most</span>
          <input
            type="number"
            min="0.1"
            step="0.5"
            value={sizeGb}
            onChange={(e) => setSizeGb(parseFloat(e.target.value) || 0.1)}
            className="w-24 px-2 py-1.5 border border-slate-300 rounded-lg text-sm"
          />
          <span className="text-sm text-slate-600">GB of images</span>
        </div>
      )}

      {mode !== "all" && (
        <div className="mt-2">
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
          >
            {PICKS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-400 mt-1">{PICKS.find((p) => p.value === pick)?.hint}</p>
        </div>
      )}

      <p className="text-sm text-slate-600 mt-2">
        {loading ? (
          <span className="flex items-center gap-2 text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Counting images…
          </span>
        ) : (
          <>
            <span className="font-semibold text-slate-800">{count.toLocaleString()}</span>
            {limited && <> of {total.toLocaleString()}</>} images, about{" "}
            <span className="font-semibold text-slate-800">{avg ? formatBytes(count * avg) : "unknown size"}</span>
            {avg && <span className="text-slate-400"> ({formatBytes(avg)} per image)</span>}
          </>
        )}
      </p>
    </div>
  );
}
