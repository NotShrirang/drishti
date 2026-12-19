// One colour per run state, used for badges, state marks, steps and the GPU lanes.
// The class names are written in full so Tailwind keeps them.
export const RUN_STATUS = {
  queued: {
    label: "Queued",
    badge: "bg-slate-100 text-slate-700 border-slate-300",
    solid: "bg-slate-400",
    text: "text-slate-600",
    hex: "#94a3b8",
  },
  running: {
    label: "Running",
    badge: "bg-blue-50 text-blue-700 border-blue-300",
    solid: "bg-blue-600",
    text: "text-blue-700",
    hex: "#2563eb",
  },
  stopping: {
    label: "Stopping",
    badge: "bg-amber-50 text-amber-800 border-amber-300",
    solid: "bg-amber-500",
    text: "text-amber-700",
    hex: "#f59e0b",
  },
  succeeded: {
    label: "Succeeded",
    badge: "bg-green-50 text-green-700 border-green-300",
    solid: "bg-green-600",
    text: "text-green-700",
    hex: "#16a34a",
  },
  failed: {
    label: "Failed",
    badge: "bg-red-50 text-red-700 border-red-300",
    solid: "bg-red-600",
    text: "text-red-700",
    hex: "#dc2626",
  },
  stopped: {
    label: "Stopped",
    badge: "bg-slate-200 text-slate-800 border-slate-400",
    solid: "bg-slate-700",
    text: "text-slate-800",
    hex: "#334155",
  },
  // Only for the steps of a run.
  pending: {
    label: "Waiting",
    badge: "bg-white text-slate-500 border-slate-300",
    solid: "bg-slate-200",
    text: "text-slate-500",
    hex: "#e2e8f0",
  },
};

export const RUN_STATUS_ORDER = [
  "queued",
  "running",
  "stopping",
  "succeeded",
  "failed",
  "stopped",
];

export const ACTIVE_STATUSES = ["queued", "running", "stopping"];

export const statusOf = (status) => RUN_STATUS[status] || RUN_STATUS.queued;

export const isActive = (run) => ACTIVE_STATUSES.includes(run?.status);

export const FITNESS_KEY = "metrics/mAP50-95(B)";
export const FITNESS_KEY_CLASSIFY = "metrics/accuracy_top1";

// A run or job is for boxes ("detect") or for one class per image ("classify").
export const isClassify = (item) => item?.task === "classify";

// The number that says how good a run is: its key in the metrics, and its name.
export const fitnessOf = (item) =>
  isClassify(item)
    ? { key: FITNESS_KEY_CLASSIFY, label: "top-1 accuracy" }
    : { key: FITNESS_KEY, label: "mAP50-95" };

// "boxes" for a box model. For a classifier each image is one example.
export const unitOf = (item) => (isClassify(item) ? "images" : "boxes");

// 3725 -> "1 h 2 min", 65 -> "1 min 5 s", 7 -> "7 s"
export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return "";
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s % 60} s`;
  return `${s} s`;
}

// Seconds from "from" to "to" (or to nowMs when the end is missing).
export function secondsBetween(from, to, nowMs) {
  if (!from) return null;
  const start = new Date(from).getTime();
  const end = to ? new Date(to).getTime() : nowMs;
  return Math.max(0, (end - start) / 1000);
}

export function formatDateTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(value, nowMs) {
  if (!value) return "never";
  const seconds = Math.max(0, (nowMs - new Date(value).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatNumber(value) {
  return typeof value === "number" ? value.toLocaleString() : "0";
}

// 0.51234 -> "0.512"
export function formatMetric(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 0.001) return value.toExponential(2);
  return value.toFixed(abs >= 100 ? 1 : 3);
}

// "model:3" or "run:12" or "yolo11m.pt" as text for people.
// options is the answer of /training/options/ and may be missing.
// The start model lists of the form, as [[group label, models]]. Standard models come in
// families (YOLO, ResNet, EfficientNet and so on), each its own group.
export function startModelGroups(options) {
  const groups = [];
  (options?.base_models || []).forEach((m) => {
    const label = m.group && m.group !== "YOLO" ? `${m.group} (torchvision)` : "YOLO";
    let group = groups.find(([name]) => name === label);
    if (!group) {
      group = [label, []];
      groups.push(group);
    }
    group[1].push(m);
  });
  groups.push(["Uploaded models", options?.uploaded_models || []]);
  groups.push(["Best weights of a run", options?.run_models || []]);
  return groups.filter(([, list]) => list.length > 0);
}

export function baseModelLabel(base, options) {
  if (!base) return "";
  if (base.startsWith("tv:")) return `${base.slice(3)} (torchvision)`;
  const all = [
    ...(options?.uploaded_models || []),
    ...(options?.run_models || []),
  ];
  const found = all.find((m) => m.value === base);
  if (found) return found.label;
  if (base.startsWith("model:")) return `Uploaded model ${base.slice(6)}`;
  if (base.startsWith("run:")) return `Best weights of run ${base.slice(4)}`;
  return base;
}

export function gpuText(run) {
  if (run.gpu_ids && run.gpu_ids.length) {
    return `GPU ${run.gpu_ids.join(", ")}`;
  }
  return run.gpu_count === 1 ? "1 GPU" : `${run.gpu_count} GPUs`;
}

// The stored "extra" object as "name: value" lines for the YAML field.
export function extraToText(extra) {
  if (!extra) return "";
  if (typeof extra === "string") return extra;
  return Object.entries(extra)
    .map(([key, value]) => {
      if (value === null) return `${key}: null`;
      if (typeof value === "object") return `${key}: ${JSON.stringify(value)}`;
      return `${key}: ${value}`;
    })
    .join("\n");
}
