// Live progress for a streaming import (Import from Cloudflare R2).
// Download, split, model and save run at the same time, so each stage gets its own
// live numbers, and every video has its own status line.
import {
  AlertCircle,
  Brain,
  CheckCircle,
  Clock,
  Cloud,
  CloudDownload,
  Database,
  Loader2,
  Play,
  Scissors,
  X,
} from "lucide-react";

export const formatBytes = (bytes) => {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
};

const formatDuration = (s) => {
  if (s == null || !isFinite(s)) return "";
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
const n = (v) => (v || 0).toLocaleString();

const STATE_STYLE = {
  queued: { label: "Waiting", cls: "bg-slate-100 text-slate-600", icon: Clock },
  downloading: { label: "Downloading", cls: "bg-sky-100 text-sky-700", icon: CloudDownload },
  waiting: { label: "Downloaded", cls: "bg-sky-50 text-sky-700", icon: CloudDownload },
  splitting: { label: "Splitting", cls: "bg-violet-100 text-violet-700", icon: Scissors },
  finishing: { label: "Model", cls: "bg-amber-100 text-amber-700", icon: Brain },
  done: { label: "Done", cls: "bg-green-100 text-green-700", icon: CheckCircle },
  failed: { label: "Failed", cls: "bg-red-100 text-red-700", icon: AlertCircle },
};

function Bar({ value, color }) {
  return (
    <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
      <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${value}%` }} />
    </div>
  );
}

function StageCard({ icon: Icon, title, active, done, color, bar, main, sub }) {
  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        active ? "border-slate-300 bg-white shadow-sm" : "border-slate-200 bg-slate-50"
      }`}
    >
      <div className="flex items-center gap-2 mb-2">
        <Icon className={`w-4 h-4 ${done ? "text-green-600" : active ? color.text : "text-slate-400"}`} />
        <span className="text-sm font-medium text-slate-700">{title}</span>
        {active && !done && <Loader2 className={`w-3.5 h-3.5 ml-auto animate-spin ${color.text}`} />}
        {done && <CheckCircle className="w-3.5 h-3.5 ml-auto text-green-600" />}
      </div>
      <div className="text-lg font-semibold text-slate-900 tabular-nums leading-tight">{main}</div>
      <div className="text-xs text-slate-500 mb-2 tabular-nums truncate">{sub}</div>
      <Bar value={bar} color={done ? "bg-green-500" : color.bar} />
    </div>
  );
}

function videoDetail(v) {
  switch (v.state) {
    case "queued":
      return formatBytes(v.size);
    case "downloading":
      return `${formatBytes(v.bytes)} of ${formatBytes(v.size)} (${pct(v.bytes, v.size)}%)`;
    case "waiting":
      return `${formatBytes(v.size)}, about ${n(v.expected)} frames, waiting to split`;
    case "splitting":
      return `${n(v.frames)}${v.expected ? ` of ~${n(v.expected)}` : ""} frames cut, ${n(v.saved)} saved`;
    case "finishing":
      return `${n(v.saved)} of ${n(v.frames)} frames through the model`;
    case "done":
      return `${n(v.frames)} frames, ${n(v.detections)} boxes`;
    case "failed":
      return v.error || "Failed";
    default:
      return "";
  }
}

export default function StreamImportProgress({
  batch,
  status,
  progress: p,
  errorMessage,
  onComplete,
  onClose,
  onViewPartial,
  hidePartial = false,
}) {
  const isComplete = status === "ready" || status === "in_progress";
  const isFailed = status === "failed";
  const running = !isComplete && !isFailed;
  const byState = p.videos_by_state || {};
  const total = p.videos_total || batch.total_videos || 0;
  const failed = byState.failed || 0;
  const working = total - failed;
  const downloadsDone = (byState.queued || 0) + (byState.downloading || 0) === 0 && total > 0;
  const splitsDone = downloadsDone && (byState.waiting || 0) + (byState.splitting || 0) === 0;
  const framesExpected = Math.max(p.frames_expected || 0, p.frames_extracted || 0);
  const overall = isComplete ? 100 : pct(p.images_ready, framesExpected);
  const classes = Object.entries(p.class_counts || {});
  const videos = p.videos || [];

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 bg-gradient-to-br from-orange-500 to-amber-500 text-white">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold truncate">{batch.name}</h2>
              <p className="text-sm text-white/85">Import from Cloudflare R2</p>
            </div>
            <div className="text-right text-sm shrink-0">
              <div className="font-semibold tabular-nums">
                {isComplete ? "Done" : isFailed ? "Failed" : `${overall}%`}
              </div>
              <div className="text-white/85 tabular-nums">
                {formatDuration(p.elapsed_seconds)} elapsed
              </div>
            </div>
          </div>
          <div className="mt-4 h-2 bg-white/25 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${isFailed ? "bg-red-200" : "bg-white"}`}
              style={{ width: `${overall}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-xs text-white/90 tabular-nums">
            <span>
              {n(p.images_ready)} of {framesExpected ? `~${n(framesExpected)}` : "?"} frames saved
            </span>
            <span>
              {running && p.eta_seconds != null
                ? `About ${formatDuration(p.eta_seconds)} left`
                : running
                  ? "Estimating time left..."
                  : ""}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Stages: all four run at the same time */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StageCard
              icon={CloudDownload}
              title="Download"
              active={running && !downloadsDone}
              done={downloadsDone}
              color={{ text: "text-sky-600", bar: "bg-sky-500" }}
              bar={pct(p.bytes_done, p.bytes_total)}
              main={`${n(p.downloaded)} / ${n(working)}`}
              sub={
                running && !downloadsDone && p.download_speed
                  ? `${formatBytes(p.download_speed)}/s, ${formatBytes(p.bytes_done)} of ${formatBytes(p.bytes_total)}`
                  : `${formatBytes(p.bytes_done)} of ${formatBytes(p.bytes_total)}`
              }
            />
            <StageCard
              icon={Scissors}
              title="Split"
              active={running && (byState.splitting || 0) > 0}
              done={splitsDone}
              color={{ text: "text-violet-600", bar: "bg-violet-500" }}
              bar={pct(p.split_done, working)}
              main={`${n(p.frames_extracted)} frames`}
              sub={`${n(p.split_done)} of ${n(working)} videos split`}
            />
            <StageCard
              icon={Brain}
              title={p.no_model ? "Model (off)" : "Model"}
              active={running && (p.inference_fps > 0 || (byState.finishing || 0) > 0)}
              done={isComplete}
              color={{ text: "text-amber-600", bar: "bg-amber-500" }}
              bar={pct(p.inferred, framesExpected)}
              main={`${n(p.inferred)} frames`}
              sub={p.inference_fps ? `${p.inference_fps} frames/s` : "Waiting for frames"}
            />
            <StageCard
              icon={Database}
              title="Save"
              active={running && p.images_ready > 0}
              done={isComplete}
              color={{ text: "text-green-600", bar: "bg-green-500" }}
              bar={pct(p.images_ready, framesExpected)}
              main={`${n(p.images_ready)} images`}
              sub={p.uploaded ? `${n(p.uploaded)} uploaded to storage` : `${n(p.total_detections)} boxes`}
            />
          </div>

          {/* Boxes found */}
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-slate-700">Boxes found</span>
              <span className="text-sm font-semibold tabular-nums">{n(p.total_detections)}</span>
            </div>
            {classes.length ? (
              <div className="flex flex-wrap gap-1.5">
                {classes.map(([name, count]) => (
                  <span key={name} className="px-2 py-0.5 rounded-full bg-slate-100 text-xs text-slate-700 tabular-nums">
                    {name} <span className="font-semibold">{n(count)}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {p.images_ready ? "The model has not found anything yet." : "Shows up once the first frames are saved."}
              </p>
            )}
          </div>

          {/* Error */}
          {errorMessage && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{errorMessage}</div>
          )}

          {/* Videos */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-slate-700">Videos</span>
              <span className="text-xs text-slate-500 tabular-nums">
                {n(byState.done)} done
                {byState.downloading ? `, ${byState.downloading} downloading` : ""}
                {byState.splitting ? `, ${byState.splitting} splitting` : ""}
                {byState.queued ? `, ${byState.queued} waiting` : ""}
                {failed ? `, ${failed} failed` : ""}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {videos.length === 0 && (
                <div className="p-3 text-sm text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Starting...
                </div>
              )}
              {videos.map((v, i) => {
                const st = STATE_STYLE[v.state] || STATE_STYLE.queued;
                const Icon = st.icon;
                const inner =
                  v.state === "downloading"
                    ? pct(v.bytes, v.size)
                    : v.state === "splitting" && v.expected
                      ? pct(v.frames, v.expected)
                      : v.state === "finishing"
                        ? pct(v.saved, v.frames)
                        : null;
                return (
                  <div key={`${v.folder}/${v.name}/${i}`} className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${st.cls}`}>
                        <Icon className={`w-3 h-3 ${["downloading", "splitting", "finishing"].includes(v.state) ? "animate-pulse" : ""}`} />
                        {st.label}
                      </span>
                      <span className="text-sm text-slate-800 truncate" title={`${v.folder}/${v.name}`}>
                        {v.folder && <span className="text-slate-400">{v.folder}/</span>}
                        {v.name}
                      </span>
                    </div>
                    <div className={`text-xs mt-1 ${v.state === "failed" ? "text-red-600" : "text-slate-500"} tabular-nums`}>
                      {videoDetail(v)}
                    </div>
                    {inner != null && (
                      <div className="mt-1.5">
                        <Bar value={inner} color="bg-slate-400" />
                      </div>
                    )}
                  </div>
                );
              })}
              {p.videos_hidden > 0 && (
                <div className="px-3 py-2 text-xs text-slate-500">and {n(p.videos_hidden)} more videos not shown</div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50">
          {isComplete ? (
            <button
              onClick={onComplete}
              className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <CheckCircle className="w-5 h-5" />
              <span>{hidePartial ? "Done" : "View Batch & Start Annotating"}</span>
            </button>
          ) : isFailed ? (
            <button
              onClick={onClose}
              className="w-full flex items-center justify-center gap-2 bg-slate-600 hover:bg-slate-700 text-white px-4 py-2.5 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
              <span>Close</span>
            </button>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-500">
                You can close this. The import keeps running on the server.
              </p>
              <div className="flex items-center gap-3 shrink-0">
                {p.images_ready > 0 && !hidePartial && (
                  <button
                    onClick={onViewPartial}
                    className="text-sm text-orange-600 hover:text-orange-700 font-medium flex items-center gap-1"
                  >
                    View images so far <Play className="w-3 h-3" />
                  </button>
                )}
                <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-800 font-medium">
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
