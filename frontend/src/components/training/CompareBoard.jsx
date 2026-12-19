import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, BarChart3 } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import LineChart from "./LineChart";
import { CARD, ErrorNote, INPUT, Spinner, StatusBadge } from "./parts";
import {
  FITNESS_KEY,
  FITNESS_KEY_CLASSIFY,
  isClassify,
  baseModelLabel,
  formatDuration,
  formatMetric,
  formatNumber,
  isActive,
} from "./status";
import { usePolling } from "./usePolling";

// One colour per run. After ten runs the colours start again with a dashed line.
const RUN_COLORS = [
  "#2563eb",
  "#ea580c",
  "#16a34a",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#ca8a04",
  "#475569",
  "#65a30d",
];

// The columns of the runs table that hold the result of the best epoch.
const RESULTS_DETECT = [
  { key: FITNESS_KEY, label: "mAP50-95" },
  { key: "metrics/mAP50(B)", label: "mAP50" },
  { key: "metrics/precision(B)", label: "Precision" },
  { key: "metrics/recall(B)", label: "Recall" },
];

const CHART_GROUPS_DETECT = [
  {
    title: "Accuracy on validation",
    hint: "Higher is better.",
    charts: [
      { key: FITNESS_KEY, title: "mAP50-95", fixedMax: 1 },
      { key: "metrics/mAP50(B)", title: "mAP50", fixedMax: 1 },
      { key: "metrics/precision(B)", title: "Precision", fixedMax: 1 },
      { key: "metrics/recall(B)", title: "Recall", fixedMax: 1 },
    ],
  },
  {
    title: "Loss on validation",
    hint: "Lower is better. A loss that goes up again while the training loss falls means overfitting.",
    charts: [
      { key: "val/box_loss", title: "Val box loss" },
      { key: "val/cls_loss", title: "Val class loss" },
      { key: "val/dfl_loss", title: "Val dfl loss" },
    ],
  },
  {
    title: "Loss on training",
    hint: "Lower is better.",
    charts: [
      { key: "train/box_loss", title: "Train box loss" },
      { key: "train/cls_loss", title: "Train class loss" },
      { key: "train/dfl_loss", title: "Train dfl loss" },
    ],
  },
  {
    title: "Learning rate",
    hint: "",
    charts: [{ key: "lr/pg0", title: "Learning rate" }],
  },
];

// The same two lists for the runs of a classification project.
const RESULTS_CLASSIFY = [
  { key: FITNESS_KEY_CLASSIFY, label: "Top-1 accuracy" },
  { key: "metrics/accuracy_top5", label: "Top-5 accuracy" },
];

const CHART_GROUPS_CLASSIFY = [
  {
    title: "Accuracy on validation",
    hint: "Higher is better.",
    charts: [
      { key: FITNESS_KEY_CLASSIFY, title: "Top-1 accuracy", fixedMax: 1 },
      { key: "metrics/accuracy_top5", title: "Top-5 accuracy", fixedMax: 1 },
    ],
  },
  {
    title: "Loss",
    hint: "Lower is better. A validation loss that goes up again while the training loss falls means overfitting.",
    charts: [
      { key: "val/loss", title: "Validation loss" },
      { key: "train/loss", title: "Training loss" },
    ],
  },
  CHART_GROUPS_DETECT[CHART_GROUPS_DETECT.length - 1],
];

const runLabel = (run) => `${run.job_name}, run ${run.number}`;

// Smooths a list of numbers the way TensorBoard does. weight 0 changes nothing.
function smooth(values, weight) {
  if (!(weight > 0)) return values;
  let last = 0;
  let count = 0;
  return values.map((value) => {
    if (typeof value !== "number") return value;
    last = last * weight + (1 - weight) * value;
    count += 1;
    return last / (1 - Math.pow(weight, count));
  });
}

// One row per epoch, one column per run: [{ epoch, r12: 0.41, r13: 0.38 }].
function pivot(runs, key, weight) {
  const byEpoch = new Map();
  runs.forEach((run) => {
    const points = run.metrics.filter((m) => typeof m[key] === "number");
    const values = smooth(
      points.map((m) => m[key]),
      weight,
    );
    points.forEach((m, i) => {
      if (!byEpoch.has(m.epoch)) byEpoch.set(m.epoch, { epoch: m.epoch });
      byEpoch.get(m.epoch)[`r${run.id}`] = values[i];
    });
  });
  return [...byEpoch.values()].sort((a, b) => a.epoch - b.epoch);
}

// Every setting of a run as { name: text }, to find the ones that differ.
function settingsOf(run) {
  const out = {
    "Start model": baseModelLabel(run.model),
    GPUs: String(run.gpu_count),
    "Training images": run.train_images == null ? "" : formatNumber(run.train_images),
    "Validation images": run.val_images == null ? "" : formatNumber(run.val_images),
    Classes: run.classes ? String(run.classes) : "",
  };
  Object.entries(run.params || {}).forEach(([key, value]) => {
    out[key] = value === null ? "" : String(value);
  });
  Object.entries(run.extra || {}).forEach(([key, value]) => {
    out[key] = typeof value === "object" ? JSON.stringify(value) : String(value);
  });
  return out;
}

function SortHeader({ label, column, sort, onSort, right = false }) {
  const active = sort.column === column;
  return (
    <th
      className={`px-3 py-2.5 font-medium ${right ? "text-right" : "text-left"}`}
      aria-sort={active ? (sort.down ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          active ? "text-slate-800" : "hover:text-slate-800"
        }`}
      >
        {label}
        {active &&
          (sort.down ? (
            <ArrowDown className="w-3.5 h-3.5" />
          ) : (
            <ArrowUp className="w-3.5 h-3.5" />
          ))}
      </button>
    </th>
  );
}

// The Compare tab: the runs of one project side by side, like an experiment dashboard.
export default function CompareBoard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const wanted = searchParams.get("project") || "";
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  // Run ids the user switched off. Runs with no finished epoch are never drawn.
  const [off, setOff] = useState([]);
  const [focus, setFocus] = useState(null);
  const [weight, setWeight] = useState(0);
  // "score" is the main result of the project's kind of model: mAP50-95 or top-1 accuracy.
  const [picked, setSort] = useState({ column: "score", down: true });
  // The runs of one project are all of one kind, because a project has one task type.
  const classify = (data?.runs || []).length > 0 && data.runs.every(isClassify);
  const RESULTS = classify ? RESULTS_CLASSIFY : RESULTS_DETECT;
  const CHART_GROUPS = classify ? CHART_GROUPS_CLASSIFY : CHART_GROUPS_DETECT;
  const sort = useMemo(
    () => (picked.column === "score" ? { ...picked, column: RESULTS[0].key } : picked),
    [picked, RESULTS],
  );

  const load = useCallback(async () => {
    try {
      const response = await trainingAPI.compare(wanted);
      setData(response.data);
      setLoadError("");
    } catch (e) {
      setLoadError(apiErrorText(e, "Could not load the runs. Check your connection and reload."));
    }
  }, [wanted]);

  const anyActive = (data?.runs || []).some(isActive);
  usePolling(load, 10000, anyActive, wanted);

  const runs = useMemo(() => {
    // The oldest run gets the first colour, so a new run never changes the colours of the others.
    // A finished run with no epoch is never drawn, so it does not use up a colour.
    const byAge = [...(data?.runs || [])].sort((a, b) => a.id - b.id);
    let next = 0;
    return byAge.map((run) => {
      const hasEpochs = run.metrics.length > 0;
      const i = hasEpochs || isActive(run) ? next++ : 0;
      return {
        ...run,
        color: RUN_COLORS[i % RUN_COLORS.length],
        dashed: i >= RUN_COLORS.length,
        hasEpochs,
      };
    });
  }, [data]);

  const sorted = useMemo(() => {
    const value = (run) => {
      if (sort.column === "run") return run.id;
      if (sort.column === "epoch") return run.epoch;
      if (sort.column === "duration") return run.duration_seconds ?? -1;
      return run.best?.[sort.column] ?? -1;
    };
    return [...runs].sort((a, b) => (sort.down ? value(b) - value(a) : value(a) - value(b)));
  }, [runs, sort]);

  const shown = runs.filter((run) => run.hasEpochs && !off.includes(run.id));
  const series = shown.map((run) => ({
    key: `r${run.id}`,
    label: runLabel(run),
    color: run.color,
    dashed: run.dashed,
    faded: focus !== null && focus !== run.id,
  }));

  // The best value of each result among the shown runs, to mark it in the table.
  const top = {};
  RESULTS.forEach((r) => {
    const values = shown.map((run) => run.best?.[r.key]).filter((v) => typeof v === "number");
    top[r.key] = values.length > 1 ? Math.max(...values) : null;
  });

  // The settings that are not the same in all shown runs.
  const differing = [];
  if (shown.length > 1) {
    const all = shown.map(settingsOf);
    const names = [];
    all.forEach((settings) =>
      Object.keys(settings).forEach((name) => {
        if (!names.includes(name)) names.push(name);
      }),
    );
    names.forEach((name) => {
      const values = all.map((s) => s[name] ?? "");
      if (new Set(values).size > 1) differing.push({ name, values });
    });
  }

  const onSort = (column) =>
    setSort(sort.column === column ? { column, down: !sort.down } : { column, down: true });

  const toggle = (id) =>
    setOff((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));

  const pickProject = (key) => {
    setOff([]);
    setFocus(null);
    setData(null);
    setSearchParams({ tab: "compare", project: key });
  };

  if (data === null && !loadError) return <Spinner />;
  if (data === null) return <ErrorNote>{loadError}</ErrorNote>;

  if (data.groups.length === 0) {
    return (
      <div className={`${CARD} p-12 text-center`}>
        <BarChart3 className="w-12 h-12 text-slate-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-slate-800 mb-2">No runs to compare yet</h3>
        <p className="text-slate-500 max-w-md mx-auto">
          Run a job. Its numbers show up here after the first epoch, next to the other runs of the
          same project.
        </p>
      </div>
    );
  }

  const withEpochs = runs.filter((run) => run.hasEpochs);

  return (
    <div className="space-y-5">
      <ErrorNote>{loadError}</ErrorNote>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="text-sm text-slate-600">
          <span className="block mb-1">Project</span>
          <select
            value={data.group || ""}
            onChange={(e) => pickProject(e.target.value)}
            className={`${INPUT} !w-72`}
          >
            {data.groups.map((group) => (
              <option key={group.key} value={group.key}>
                {group.name} ({group.run_count} {group.run_count === 1 ? "run" : "runs"})
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          <span className="block mb-1">
            Smooth the lines: {weight === 0 ? "off" : weight.toFixed(2)}
          </span>
          <input
            type="range"
            min="0"
            max="0.95"
            step="0.05"
            value={weight}
            onChange={(e) => setWeight(Number(e.target.value))}
            className="w-56 accent-blue-600"
          />
        </label>
        <div className="flex gap-3 text-sm ml-auto">
          <button
            type="button"
            onClick={() => setOff([])}
            className="text-blue-700 hover:underline focus:outline-none focus-visible:underline"
          >
            Show all
          </button>
          <button
            type="button"
            onClick={() => setOff(runs.map((run) => run.id))}
            className="text-blue-700 hover:underline focus:outline-none focus-visible:underline"
          >
            Hide all
          </button>
        </div>
      </div>

      {data.left_out > 0 && (
        <p className="text-sm text-slate-500">
          This project has more runs. The newest {data.limit} are shown.
        </p>
      )}

      <div className={CARD}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2.5 font-medium text-left w-10">
                  <span className="sr-only">Show in the charts</span>
                </th>
                <SortHeader label="Run" column="run" sort={sort} onSort={onSort} />
                <th className="px-3 py-2.5 font-medium text-left">Status</th>
                <SortHeader label="Epoch" column="epoch" sort={sort} onSort={onSort} right />
                {RESULTS.map((r) => (
                  <SortHeader key={r.key} label={r.label} column={r.key} sort={sort} onSort={onSort} right />
                ))}
                <th className="px-3 py-2.5 font-medium text-left">Start model</th>
                <th className="px-3 py-2.5 font-medium text-right">Image size</th>
                <th className="px-3 py-2.5 font-medium text-right">Batch</th>
                <th className="px-3 py-2.5 font-medium text-right">Train images</th>
                <SortHeader label="Duration" column="duration" sort={sort} onSort={onSort} right />
              </tr>
            </thead>
            <tbody>
              {sorted.map((run) => {
                const visible = run.hasEpochs && !off.includes(run.id);
                return (
                  <tr
                    key={run.id}
                    onMouseEnter={() => setFocus(visible ? run.id : null)}
                    onMouseLeave={() => setFocus(null)}
                    className={`border-b border-slate-100 last:border-0 ${
                      focus === run.id ? "bg-slate-50" : ""
                    } ${visible ? "" : "text-slate-400"}`}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={visible}
                        disabled={!run.hasEpochs}
                        onChange={() => toggle(run.id)}
                        aria-label={`Show ${runLabel(run)} in the charts`}
                        className="w-4 h-4 accent-blue-600 align-middle"
                      />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <svg width="18" height="8" aria-hidden="true">
                          <line
                            x1="0"
                            y1="4"
                            x2="18"
                            y2="4"
                            stroke={visible ? run.color : "#cbd5e1"}
                            strokeWidth="3"
                            strokeDasharray={run.dashed ? "5 3" : undefined}
                          />
                        </svg>
                        <Link
                          to={`/training/runs/${run.id}`}
                          className="text-slate-800 hover:text-blue-700 focus:outline-none focus-visible:underline"
                        >
                          {runLabel(run)}
                        </Link>
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {run.epochs ? `${run.epoch} of ${run.epochs}` : ""}
                    </td>
                    {RESULTS.map((r) => {
                      const value = run.best?.[r.key];
                      const isTop = visible && top[r.key] !== null && value === top[r.key];
                      return (
                        <td
                          key={r.key}
                          className={`px-3 py-2 text-right tabular-nums ${
                            isTop ? "font-semibold text-green-700" : ""
                          }`}
                          title={isTop ? "Best of the shown runs" : undefined}
                        >
                          {run.hasEpochs ? formatMetric(value) : ""}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 whitespace-nowrap">{baseModelLabel(run.model)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{run.params?.imgsz ?? ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{run.params?.batch ?? ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {run.train_images == null ? "" : formatNumber(run.train_images)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatDuration(run.duration_seconds)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-2.5 text-xs text-slate-500 border-t border-slate-100">
          The results are those of each run's best epoch. Green marks the best of the shown runs.
          {runs.length > withEpochs.length
            ? " A run with no finished epoch has nothing to draw."
            : ""}
        </p>
      </div>

      {withEpochs.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-sm text-slate-500`}>
          No run of this project has finished an epoch yet.
        </div>
      ) : (
        CHART_GROUPS.map((group) => (
          <section key={group.title} className={`${CARD} p-5`}>
            <div className="flex flex-wrap items-baseline gap-x-3 mb-4">
              <h2 className="text-base font-semibold text-slate-800">{group.title}</h2>
              {group.hint && <p className="text-sm text-slate-500">{group.hint}</p>}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-x-6 gap-y-6">
              {group.charts.map((chart) => (
                <LineChart
                  key={chart.key}
                  title={chart.title}
                  rows={pivot(shown, chart.key, weight)}
                  series={series}
                  fixedMax={chart.fixedMax}
                  legend={false}
                  emptyText={
                    shown.length === 0 ? "Tick a run in the table above." : "No numbers for this yet."
                  }
                />
              ))}
            </div>
          </section>
        ))
      )}

      <section className={CARD}>
        <div className="px-5 pt-5 pb-3">
          <h2 className="text-base font-semibold text-slate-800">Settings that differ</h2>
          <p className="text-sm text-slate-500">
            Only the settings that are not the same in all shown runs.
          </p>
        </div>
        {shown.length < 2 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Show two or more runs to compare their settings.</p>
        ) : differing.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">The shown runs have the same settings.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-y border-slate-200">
                  <th className="px-5 py-2.5 font-medium">Setting</th>
                  {shown.map((run) => (
                    <th key={run.id} className="px-3 py-2.5 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: run.color }} />
                        {runLabel(run)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {differing.map((row) => (
                  <tr key={row.name} className="border-b border-slate-100 last:border-0">
                    <td className="px-5 py-2 text-slate-600 whitespace-nowrap">{row.name}</td>
                    {row.values.map((value, i) => (
                      <td key={shown[i].id} className="px-3 py-2 text-slate-800 tabular-nums">
                        {value === "" ? <span className="text-slate-400">not set</span> : value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
