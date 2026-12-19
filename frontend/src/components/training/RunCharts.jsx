import { useMemo, useState } from "react";
import LineChart from "./LineChart";
import { CARD } from "./parts";
import { FITNESS_KEY, FITNESS_KEY_CLASSIFY, formatDuration, formatMetric, isClassify } from "./status";

const BLUE = "#2563eb";
const AMBER = "#d97706";
const VIOLET = "#7c3aed";
const GREEN = "#16a34a";
const CYAN = "#0891b2";
const PINK = "#db2777";
const ORANGE = "#ea580c";

// One panel per number, grouped like the sections of a Weights and Biases run.
const SECTIONS = [
  {
    title: "Accuracy on the validation images",
    hint: "Higher is better. The green line marks the best epoch.",
    panels: [
      { title: "mAP50-95", series: [{ key: FITNESS_KEY, label: "mAP50-95", color: GREEN }], max: 1 },
      { title: "mAP50", series: [{ key: "metrics/mAP50(B)", label: "mAP50", color: CYAN }], max: 1 },
      { title: "Precision", series: [{ key: "metrics/precision(B)", label: "Precision", color: PINK }], max: 1 },
      { title: "Recall", series: [{ key: "metrics/recall(B)", label: "Recall", color: ORANGE }], max: 1 },
    ],
  },
  {
    title: "Loss",
    hint: "Lower is better. When the validation line goes up while the train line still goes down, the model is overfitting.",
    panels: [
      {
        title: "Box loss",
        series: [
          { key: "train/box_loss", label: "Train", color: BLUE },
          { key: "val/box_loss", label: "Validation", color: BLUE, dashed: true },
        ],
      },
      {
        title: "Class loss",
        series: [
          { key: "train/cls_loss", label: "Train", color: AMBER },
          { key: "val/cls_loss", label: "Validation", color: AMBER, dashed: true },
        ],
      },
      {
        title: "DFL loss",
        series: [
          { key: "train/dfl_loss", label: "Train", color: VIOLET },
          { key: "val/dfl_loss", label: "Validation", color: VIOLET, dashed: true },
        ],
      },
    ],
  },
  {
    title: "Training process",
    hint: "",
    panels: [
      {
        title: "Learning rate",
        plain: true,
        series: [
          { key: "lr/pg0", label: "Group 0", color: BLUE },
          { key: "lr/pg1", label: "Group 1", color: AMBER },
          { key: "lr/pg2", label: "Group 2", color: VIOLET },
        ],
      },
      {
        title: "Seconds per epoch",
        plain: true,
        series: [{ key: "epoch_seconds", label: "Seconds", color: "#475569" }],
      },
      {
        title: "Box loss gap (validation minus train)",
        plain: true,
        series: [{ key: "gap/box", label: "Validation minus train", color: PINK }],
      },
    ],
  },
];

// A classifier has other numbers: accuracy instead of mAP, and one loss.
const SECTIONS_CLASSIFY = [
  {
    title: "Accuracy on the validation images",
    hint: "Higher is better. The green line marks the best epoch.",
    panels: [
      {
        title: "Top-1 accuracy",
        series: [{ key: FITNESS_KEY_CLASSIFY, label: "Top-1 accuracy", color: GREEN }],
        max: 1,
      },
      {
        title: "Top-5 accuracy",
        series: [{ key: "metrics/accuracy_top5", label: "Top-5 accuracy", color: CYAN }],
        max: 1,
      },
    ],
  },
  {
    title: "Loss",
    hint: "Lower is better. When the validation line goes up while the train line still goes down, the model is overfitting.",
    panels: [
      {
        title: "Loss",
        series: [
          { key: "train/loss", label: "Train", color: BLUE },
          { key: "val/loss", label: "Validation", color: BLUE, dashed: true },
        ],
      },
    ],
  },
  {
    ...SECTIONS[2],
    panels: SECTIONS[2].panels.filter((panel) => !panel.series.some((s) => s.key === "gap/box")),
  },
];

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

// Adds the numbers that are not in results.csv: the time of each epoch and the loss gap.
function withDerived(metrics) {
  return metrics.map((row, i) => {
    const out = { ...row };
    const before = i > 0 ? metrics[i - 1] : null;
    if (typeof row.time === "number") {
      const seconds = row.time - (before && typeof before.time === "number" ? before.time : 0);
      // "time" starts again from zero when a run continues from a checkpoint.
      if (seconds > 0) out.epoch_seconds = seconds;
    }
    if (typeof row["val/box_loss"] === "number" && typeof row["train/box_loss"] === "number") {
      out["gap/box"] = row["val/box_loss"] - row["train/box_loss"];
    }
    return out;
  });
}

function Tile({ label, value, note }) {
  return (
    <div className="px-4 py-3 bg-slate-50 rounded-lg min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-semibold text-slate-800 tabular-nums truncate">{value}</div>
      {note && <div className="text-xs text-slate-500 truncate">{note}</div>}
    </div>
  );
}

// The charts of one run: a row of key numbers, then one small chart per number.
export default function RunCharts({ run }) {
  const [weight, setWeight] = useState(0);
  const [fit, setFit] = useState(true);
  const metrics = useMemo(() => run.metrics || [], [run.metrics]);
  const bestEpoch = typeof run.best?.epoch === "number" ? run.best.epoch : undefined;
  const classify = isClassify(run);

  const rows = useMemo(() => withDerived(metrics), [metrics]);

  // Every key gets a smoothed copy under "s:<key>". The raw line stays under it, faint.
  const smoothed = useMemo(() => {
    if (!(weight > 0)) return rows;
    const keys = new Set();
    rows.forEach((row) => Object.keys(row).forEach((key) => key !== "epoch" && keys.add(key)));
    const out = rows.map((row) => ({ ...row }));
    keys.forEach((key) => {
      const points = out.filter((row) => typeof row[key] === "number");
      const values = smooth(
        points.map((row) => row[key]),
        weight,
      );
      points.forEach((row, i) => {
        row[`s:${key}`] = values[i];
      });
    });
    return out;
  }, [rows, weight]);

  const seriesOf = (panel) => {
    if (!(weight > 0) || panel.plain) return panel.series;
    return panel.series.flatMap((s) => [
      { ...s, key: `s:${s.key}` },
      { ...s, quiet: true, dashed: false, of: `s:${s.key}` },
    ]);
  };

  const last = metrics.length ? metrics[metrics.length - 1] : null;
  const bestRow = metrics.find((m) => m.epoch === bestEpoch) || null;
  const lastLr = last && typeof last["lr/pg0"] === "number" ? last["lr/pg0"] : null;
  const times = rows.map((r) => r.epoch_seconds).filter((v) => typeof v === "number");
  const perEpoch = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  const left = perEpoch && run.status === "running" && run.epochs > run.epoch ? perEpoch * (run.epochs - run.epoch) : null;
  const sinceBest = last && typeof bestEpoch === "number" ? last.epoch - bestEpoch : null;

  return (
    <div className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-4">
        <h2 className="font-semibold text-slate-800">Charts</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-700">
          <label className="inline-flex items-center gap-2">
            <span>Smooth the lines: {weight === 0 ? "off" : weight.toFixed(2)}</span>
            <input
              type="range"
              min="0"
              max="0.95"
              step="0.05"
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
              className="w-32 accent-blue-600"
            />
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={fit}
              onChange={(e) => setFit(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            Zoom the y axis to the data
          </label>
        </div>
      </div>

      {metrics.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
          {classify ? (
            <>
              <Tile
                label="Best top-1 accuracy"
                value={formatMetric(bestRow?.[FITNESS_KEY_CLASSIFY]) || "none"}
                note={typeof bestEpoch === "number" ? `epoch ${bestEpoch}` : ""}
              />
              <Tile label="Top-5 accuracy at best" value={formatMetric(bestRow?.["metrics/accuracy_top5"]) || "none"} />
              <Tile label="Validation loss at best" value={formatMetric(bestRow?.["val/loss"]) || "none"} />
            </>
          ) : (
            <>
              <Tile
                label="Best mAP50-95"
                value={formatMetric(bestRow?.[FITNESS_KEY]) || "none"}
                note={typeof bestEpoch === "number" ? `epoch ${bestEpoch}` : ""}
              />
              <Tile label="mAP50 at best" value={formatMetric(bestRow?.["metrics/mAP50(B)"]) || "none"} />
              <Tile label="Precision at best" value={formatMetric(bestRow?.["metrics/precision(B)"]) || "none"} />
              <Tile label="Recall at best" value={formatMetric(bestRow?.["metrics/recall(B)"]) || "none"} />
            </>
          )}
          <Tile
            label="Epochs since the best"
            value={sinceBest === null ? "none" : String(sinceBest)}
            note={sinceBest === 0 ? "still improving" : ""}
          />
          <Tile
            label="Time per epoch"
            value={perEpoch ? formatDuration(Math.round(perEpoch)) : "none"}
            note={
              left
                ? `about ${formatDuration(Math.round(left))} left`
                : lastLr !== null
                  ? `learning rate ${formatMetric(lastLr)}`
                  : ""
            }
          />
        </div>
      )}

      <div className="space-y-7">
        {(classify ? SECTIONS_CLASSIFY : SECTIONS).map((section) => (
          <section key={section.title}>
            <div className="flex flex-wrap items-baseline gap-x-3 mb-3">
              <h3 className="text-sm font-semibold text-slate-800">{section.title}</h3>
              {section.hint && <p className="text-xs text-slate-500">{section.hint}</p>}
            </div>
            {/* Two per row at most: a narrower chart has numbers too small to read. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-5">
              {section.panels.map((panel) => (
                <LineChart
                  key={panel.title}
                  title={panel.title}
                  rows={smoothed}
                  series={seriesOf(panel)}
                  bestEpoch={bestEpoch}
                  fixedMax={panel.max}
                  fit={fit}
                  legend={panel.series.length > 1}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
