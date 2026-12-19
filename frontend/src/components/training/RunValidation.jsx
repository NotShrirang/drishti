import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ClipboardCheck, Loader2, X } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ErrorNote } from "./parts";
import { formatDateTime, formatMetric, formatNumber } from "./status";

const CLASS_COLORS = [
  "#2563eb", "#d97706", "#7c3aed", "#16a34a", "#db2777",
  "#0891b2", "#ea580c", "#4f46e5", "#65a30d", "#be123c",
];

const CURVES = [
  { key: "pr", title: "Precision and recall", hint: "A curve near the top right corner is better." },
  { key: "f1", title: "F1 by confidence", hint: "The top of this curve is a good confidence threshold." },
  { key: "precision", title: "Precision by confidence", hint: "" },
  { key: "recall", title: "Recall by confidence", hint: "" },
];

const COLUMNS = [
  { key: "name", label: "Class", text: true },
  { key: "images", label: "Images", count: true },
  { key: "instances", label: "Boxes", count: true },
  { key: "precision", label: "Precision" },
  { key: "recall", label: "Recall" },
  { key: "f1", label: "F1" },
  { key: "map50", label: "mAP50" },
  { key: "map5095", label: "mAP50-95", bar: true },
];

// A classifier has one class per image: no boxes and no mAP. F1 is its number per class.
const COLUMNS_CLASSIFY = [
  { key: "name", label: "Class", text: true },
  { key: "images", label: "Images", count: true },
  { key: "precision", label: "Precision" },
  { key: "recall", label: "Recall" },
  { key: "f1", label: "F1", bar: true },
];

const metric = (value) => (typeof value === "number" ? formatMetric(value) : "none");

function Tile({ label, value, note }) {
  return (
    <div className="px-4 py-3 bg-slate-50 rounded-lg min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-semibold text-slate-800 tabular-nums truncate">{value}</div>
      {note && <div className="text-xs text-slate-500 truncate">{note}</div>}
    </div>
  );
}

// The numbers of every class. A click on a column head sorts by it. A click on a row
// marks the class in the curves.
function ClassTable({ classes, overall, totals, picked, onPick, columns = COLUMNS }) {
  const [sort, setSort] = useState({ key: columns.find((c) => c.bar)?.key || "name", down: true });
  const rows = useMemo(() => {
    const list = [...classes];
    list.sort((a, b) => {
      const va = a[sort.key];
      const vb = b[sort.key];
      const order =
        typeof va === "string" ? va.localeCompare(vb) : (va ?? -1) - (vb ?? -1);
      return sort.down ? -order : order;
    });
    return list;
  }, [classes, sort]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-slate-500 border-b border-slate-200">
            {columns.map((column) => {
              const active = sort.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort.down ? "descending" : "ascending") : "none"}
                  className={`py-2 font-medium whitespace-nowrap ${column.text ? "text-left" : "text-right pl-4"}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort((old) => ({
                        key: column.key,
                        down: old.key === column.key ? !old.down : !column.text,
                      }))
                    }
                    className={`inline-flex items-center gap-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 hover:text-slate-800 ${
                      active ? "text-slate-800" : ""
                    }`}
                  >
                    {column.label}
                    {active &&
                      (sort.down ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />)}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-800">
            {columns.map((column) =>
              column.text ? (
                <td key={column.key} className="py-2 pl-2">
                  All classes
                </td>
              ) : (
                <td key={column.key} className={`py-2 text-right tabular-nums ${column.bar ? "pr-2" : ""}`}>
                  {column.count ? formatNumber(totals[column.key]) : metric(overall[column.key])}
                </td>
              ),
            )}
          </tr>
          {rows.map((row) => {
            const on = picked === row.name;
            return (
              <tr
                key={row.name}
                onClick={() => onPick(on ? null : row.name)}
                className={`border-b border-slate-100 last:border-0 cursor-pointer ${
                  on ? "bg-blue-50" : "hover:bg-slate-50"
                }`}
              >
                <td className="py-1.5 pl-2 text-slate-800">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPick(on ? null : row.name);
                    }}
                    className="text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    title="Mark this class in the curves"
                  >
                    {row.name}
                  </button>
                </td>
                {columns
                  .filter((column) => !column.text)
                  .map((column) =>
                    column.bar ? (
                      <td key={column.key} className="py-1.5 pl-4 pr-2">
                        <span className="flex items-center justify-end gap-2">
                          <span className="hidden sm:block w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden" aria-hidden="true">
                            <span
                              className="block h-full bg-green-600 rounded-full"
                              style={{ width: `${Math.max(0, Math.min(1, row[column.key] || 0)) * 100}%` }}
                            />
                          </span>
                          <span className="tabular-nums text-slate-800 w-12 text-right">{metric(row[column.key])}</span>
                        </span>
                      </td>
                    ) : (
                      <td key={column.key} className="py-1.5 text-right tabular-nums text-slate-600">
                        {column.count ? formatNumber(row[column.key]) : metric(row[column.key])}
                      </td>
                    ),
                  )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const CW = 420;
const CH = 300;
const CP = { left: 40, right: 12, top: 10, bottom: 34 };

// One curve of the validation, with x and y from 0 to 1: the mean of all classes as a
// thick line and one thin line per class.
function CurveChart({ title, hint, curve, picked, mark }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const xs = curve.x || [];
  const plotW = CW - CP.left - CP.right;
  const plotH = CH - CP.top - CP.bottom;
  const x = (v) => CP.left + Math.max(0, Math.min(1, v)) * plotW;
  const y = (v) => CP.top + plotH - Math.max(0, Math.min(1, v)) * plotH;
  const path = (ys) =>
    ys
      .map((v, i) => (typeof v === "number" ? `${x(xs[i]).toFixed(1)},${y(v).toFixed(1)}` : null))
      .filter(Boolean)
      .map((p, i) => `${i ? "L" : "M"}${p}`)
      .join("");
  const classes = curve.classes || [];
  const many = classes.length > CLASS_COLORS.length;
  const single = classes.length === 1;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const nearest = (clientX) => {
    const box = svgRef.current.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * CW;
    let best = 0;
    xs.forEach((v, i) => {
      if (Math.abs(x(v) - px) < Math.abs(x(xs[best]) - px)) best = i;
    });
    return best;
  };
  const focus = picked ? classes.find((c) => c.name === picked) : null;
  const readFrom = focus ? focus.y : curve.mean || [];
  const readName = focus ? focus.name : single ? classes[0].name : "All classes";

  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
      <p className="text-xs text-slate-500 mb-1 min-h-[1rem]">{hint}</p>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CW} ${CH}`}
          className="w-full h-auto select-none rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          role="img"
          aria-label={`${title}. ${curve.y_label} against ${curve.x_label}. Use the left and right arrow keys to read the values.`}
          tabIndex={0}
          onMouseMove={(e) => setHover(nearest(e.clientX))}
          onMouseLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const from = hover === null ? Math.floor(xs.length / 2) : hover;
            setHover(Math.max(0, Math.min(xs.length - 1, from + (e.key === "ArrowLeft" ? -1 : 1))));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={CP.left} x2={CW - CP.right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth="1" />
              <text x={CP.left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">
                {t}
              </text>
              <text x={x(t)} y={CH - 18} textAnchor="middle" fontSize="11" fill="#64748b">
                {t}
              </text>
            </g>
          ))}
          <text x={CP.left + plotW / 2} y={CH - 4} textAnchor="middle" fontSize="11" fill="#94a3b8">
            {curve.x_label}
          </text>
          {!single &&
            classes.map((c, i) => {
              const on = picked === c.name;
              return (
                <path
                  key={c.name}
                  d={path(c.y)}
                  fill="none"
                  stroke={many ? (on ? "#2563eb" : "#94a3b8") : CLASS_COLORS[i]}
                  strokeWidth={on ? 2.5 : 1.2}
                  opacity={picked ? (on ? 1 : 0.2) : many ? 0.5 : 0.75}
                />
              );
            })}
          <path
            d={path(curve.mean || [])}
            fill="none"
            stroke="#0f172a"
            strokeWidth="2.5"
            strokeLinejoin="round"
            opacity={picked && !single ? 0.25 : 1}
          />
          {mark && (
            <g>
              <line x1={x(mark.x)} x2={x(mark.x)} y1={CP.top} y2={CP.top + plotH} stroke="#16a34a" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx={x(mark.x)} cy={y(mark.y)} r="4" fill="#16a34a" stroke="#fff" strokeWidth="1.5" />
            </g>
          )}
          {hover !== null && typeof readFrom[hover] === "number" && (
            <g>
              <line x1={x(xs[hover])} x2={x(xs[hover])} y1={CP.top} y2={CP.top + plotH} stroke="#94a3b8" strokeWidth="1" />
              <circle cx={x(xs[hover])} cy={y(readFrom[hover])} r="3.5" fill="#0f172a" stroke="#fff" strokeWidth="1.5" />
            </g>
          )}
        </svg>
        {hover !== null && typeof readFrom[hover] === "number" && (
          <div
            className="absolute top-2 z-10 pointer-events-none bg-white border border-slate-200 shadow-md rounded-lg px-3 py-2 text-xs"
            style={xs[hover] > 0.5 ? { left: "12%" } : { right: "4%" }}
            role="status"
          >
            <div className="font-medium text-slate-800 mb-0.5">{readName}</div>
            <div className="text-slate-600">
              {curve.x_label} <span className="tabular-nums text-slate-800">{formatMetric(xs[hover])}</span>
            </div>
            <div className="text-slate-600">
              {curve.y_label} <span className="tabular-nums text-slate-800">{formatMetric(readFrom[hover])}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// The confusion matrix as a grid. Columns are the labelled class, rows what the model said.
// A box model has a last row and column "background". A classifier has none (background=false).
function ConfusionMatrix({ confusion, background = true }) {
  const [normal, setNormal] = useState(true);
  const [hover, setHover] = useState(null);
  const { names, matrix } = confusion;
  const unit = background ? "boxes" : "images";

  // Classes with no box at all (not in the validation images) are left out.
  const keep = names
    .map((_, i) => i)
    .filter((i) => matrix[i].some((v) => v > 0) || matrix.some((row) => row[i] > 0));
  const columnTotal = keep.map((c) => matrix.reduce((sum, row) => sum + row[c], 0));
  const biggest = Math.max(1, ...keep.flatMap((r) => keep.map((c) => matrix[r][c])));
  const share = (r, ci) => (columnTotal[ci] ? matrix[r][keep[ci]] / columnTotal[ci] : 0);
  const cell = keep.length > 24 ? 18 : keep.length > 12 ? 28 : 44;
  const showNumbers = cell >= 28;
  const last = background ? names.length - 1 : -1;

  const describe = (r, c) => {
    const count = matrix[r][c];
    if (r === last && c === last) return "";
    if (r === last) return `${formatNumber(count)} labelled "${names[c]}" boxes were missed by the model.`;
    if (c === last) return `${formatNumber(count)} "${names[r]}" boxes were drawn where nothing is labelled.`;
    if (r === c) return `${formatNumber(count)} "${names[c]}" ${unit} were ${background ? "found" : "classified"} correctly.`;
    return `${formatNumber(count)} "${names[c]}" ${unit} were called "${names[r]}".`;
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h4 className="text-sm font-semibold text-slate-800">Confusion matrix</h4>
        <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-sm" role="group" aria-label="Numbers in the matrix">
          {[
            [true, "Share of each class"],
            [false, background ? "Box counts" : "Image counts"],
          ].map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={normal === value}
              onClick={() => setNormal(value)}
              className={`px-3 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                normal === value ? "bg-blue-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Each column is what the label says. Each row is what the model said. The diagonal is correct.
        {background &&
          ' "background" as a row means a missed box. As a column it means a box where nothing is labelled.'}
      </p>
      <div className="overflow-auto max-h-[36rem]">
        <table className="border-separate" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="text-xs font-normal text-slate-400 text-right pr-2 align-bottom whitespace-nowrap">
                model said / label
              </th>
              {keep.map((c) => (
                <th key={c} scope="col" className="align-bottom font-normal" style={{ width: cell, minWidth: cell }}>
                  <span
                    className="block text-xs text-slate-600 whitespace-nowrap overflow-hidden text-ellipsis"
                    style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", maxHeight: "8rem" }}
                    title={names[c]}
                  >
                    {names[c]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keep.map((r) => (
              <tr key={r}>
                <th scope="row" className="text-xs font-normal text-slate-600 text-right pr-2 whitespace-nowrap max-w-[12rem] overflow-hidden text-ellipsis" title={names[r]}>
                  {names[r]}
                </th>
                {keep.map((c, ci) => {
                  const count = matrix[r][c];
                  const strength = normal ? share(r, ci) : count / biggest;
                  const corner = r === last && c === last;
                  const text = normal ? (count ? share(r, ci).toFixed(2) : "") : count ? formatNumber(count) : "";
                  return (
                    <td
                      key={c}
                      onMouseEnter={() => setHover([r, c])}
                      onMouseLeave={() => setHover(null)}
                      className="text-center tabular-nums rounded-sm"
                      style={{
                        width: cell,
                        height: cell,
                        fontSize: 11,
                        background: corner
                          ? "#f8fafc"
                          : `rgba(${r === c ? "22,163,74" : "220,38,38"},${count ? 0.08 + 0.82 * strength : 0})`,
                        outline: count || corner ? "none" : "1px solid #f1f5f9",
                        color: strength > 0.55 ? "#fff" : "#334155",
                      }}
                      title={describe(r, c)}
                    >
                      {showNumbers && !corner ? text : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-slate-600 mt-2 min-h-[1.25rem]" role="status">
        {hover ? describe(hover[0], hover[1]) : "Point at a cell to read it."}
      </p>
    </div>
  );
}

const PLOT_TITLES = [
  [/^val_batch(\d+)_labels/, (m) => `Validation images ${Number(m[1]) + 1}: the labels`],
  [/^val_batch(\d+)_pred/, (m) => `Validation images ${Number(m[1]) + 1}: what the model found`],
  [/^train_batch(\d+)/, (m) => `Training images, batch ${m[1]}`],
  [/^labels_correlogram/, () => "How the box sizes relate"],
  [/^labels/, () => "Labels in the training data"],
  [/^confusion_matrix_normalized/, () => "Confusion matrix (shares)"],
  [/^confusion_matrix/, () => "Confusion matrix (counts)"],
  [/^BoxPR_curve/, () => "Precision and recall curve"],
  [/^BoxF1_curve/, () => "F1 curve"],
  [/^BoxP_curve/, () => "Precision curve"],
  [/^BoxR_curve/, () => "Recall curve"],
  [/^results/, () => "All training numbers"],
];

function plotTitle(path) {
  const name = path.split("/").pop();
  for (const [pattern, make] of PLOT_TITLES) {
    const match = name.match(pattern);
    if (match) return make(match);
  }
  return name;
}

// Example images first, then the rest. The curves and the matrix are drawn above already
// when the Validate step ran, so their pictures go last.
function plotRank(path) {
  const name = path.split("/").pop();
  if (name.startsWith("val_batch")) return 0;
  if (name.startsWith("labels")) return 1;
  if (name.startsWith("train_batch")) return 2;
  return 3;
}

// A plot image of a run. It needs the login, so it is fetched only when it is near the screen.
function PlotImage({ runId, path, onOpen }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef(null);
  useEffect(() => {
    let alive = true;
    let made = null;
    const node = boxRef.current;
    if (!node) return undefined;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        watcher.disconnect();
        trainingAPI
          .downloadRunFile(runId, path)
          .then((response) => {
            if (!alive) return;
            made = URL.createObjectURL(response.data);
            setUrl(made);
          })
          .catch(() => alive && setFailed(true));
      },
      { rootMargin: "300px" },
    );
    watcher.observe(node);
    return () => {
      alive = false;
      watcher.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [runId, path]);

  const title = plotTitle(path);
  return (
    <figure ref={boxRef}>
      <button
        type="button"
        onClick={() => url && onOpen({ url, title })}
        className="block w-full aspect-[4/3] bg-slate-50 border border-slate-200 rounded-lg overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        aria-label={`Open ${title} in full size`}
      >
        {url ? (
          <img src={url} alt="" className="w-full h-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-xs text-slate-400">
            {failed ? "Could not load this image" : "Loading"}
          </span>
        )}
      </button>
      <figcaption className="text-xs text-slate-600 mt-1">{title}</figcaption>
    </figure>
  );
}

// drawn: the curves and the matrix are on the page already, so their pictures are left out.
function PlotGallery({ runId, plots, drawn = false }) {
  const [open, setOpen] = useState(null);
  // The Validate step writes "val". When it is there, the same plots of "train" are older copies.
  const hasVal = plots.some((p) => p.startsWith("val/"));
  const list = plots
    .filter((p) => !hasVal || p.startsWith("val/") || !/^train\/(val_batch|confusion|Box)/.test(p))
    .filter((p) => !/^train\/results\.png$/.test(p))
    .filter((p) => !drawn || !/\/(confusion_matrix|Box)[^/]*$/.test(p))
    .sort((a, b) => plotRank(a) - plotRank(b) || a.localeCompare(b, undefined, { numeric: true }));
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (list.length === 0) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-800 mb-1">Images</h4>
      <p className="text-xs text-slate-500 mb-3">
        Compare "the labels" with "what the model found" to see the mistakes. Click an image to enlarge it.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {list.map((path) => (
          <PlotImage key={path} runId={runId} path={path} onOpen={setOpen} />
        ))}
      </div>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={open.title}
          onClick={() => setOpen(null)}
        >
          <div className="flex items-center justify-between gap-4 w-full max-w-6xl mb-2 text-white">
            <span className="text-sm font-medium">{open.title}</span>
            <button
              type="button"
              autoFocus
              onClick={() => setOpen(null)}
              aria-label="Close"
              className="p-1 rounded hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={open.url}
            alt={open.title}
            className="max-w-full max-h-[85dvh] object-contain rounded-lg bg-white"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

// The Validate button of a finished run, or the state of a validation that is waiting or going.
function ValidateControl({ run, onRun, again }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = (run.steps || []).find((s) => s.key === "validate")?.status;

  if (status === "queued" || status === "running") {
    return (
      <p role="status" className="inline-flex items-center gap-2 text-sm text-blue-800">
        <Loader2 className="w-4 h-4 animate-spin" />
        {status === "queued"
          ? "Waiting for a free GPU. Validation starts by itself."
          : "Validating now. This takes a few minutes."}
      </p>
    );
  }
  if (!run.can_validate) return null;

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await trainingAPI.validateRun(run.id);
      onRun(response.data);
    } catch (e) {
      setError(apiErrorText(e, "Could not start the validation. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start sm:items-end gap-1">
      <button type="button" onClick={start} disabled={busy} className={again ? BUTTON_SECONDARY : BUTTON_PRIMARY}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
        {again ? "Validate again" : "Validate"}
      </button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

// The check of a run's best weights on the validation images: totals, every class,
// curves, confusion matrix and example images.
export default function RunValidation({ run, active, onRun }) {
  const [picked, setPicked] = useState(null);
  const validation = run.validation;
  const plots = run.plots || [];
  const validateStep = (run.steps || []).find((s) => s.key === "validate");
  const failed = validateStep?.status === "failed";

  if (!validation) {
    let text = "The validation numbers show here when the run has finished.";
    if (failed) text = "The validation failed. See the end of the log for the reason.";
    else if (validateStep?.status === "queued" || validateStep?.status === "running") text = "";
    else if (!active && !run.has_weights) text = "This run saved no weights, so there is nothing to validate.";
    else if (!active && run.can_validate) text = "This run has no validation numbers yet. Click Validate to check its best weights on the validation images.";
    else if (!active) text = "This run has no validation numbers.";
    return (
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="font-semibold text-slate-800 mb-1">Validation</h2>
            {text && <p className="text-sm text-slate-500">{text}</p>}
          </div>
          {!active && <ValidateControl run={run} onRun={onRun} again={false} />}
        </div>
        <PlotGallery runId={run.id} plots={plots} />
      </div>
    );
  }

  const overall = validation.overall || {};
  const classes = validation.classes || [];
  const curves = validation.curves || {};
  const hasCurves = CURVES.some((c) => curves[c.key]?.x?.length);
  const best = validation.best_f1;
  const speed = validation.speed_ms || {};
  const perImage = ["preprocess", "inference", "postprocess"].reduce(
    (sum, key) => sum + (typeof speed[key] === "number" ? speed[key] : 0),
    0,
  );
  const fromLog = validation.source === "log";
  const classify = validation.task === "classify";
  // The number a class is judged by: F1 for a classifier, mAP50-95 for a box model.
  const scoreKey = classify ? "f1" : "map5095";
  const weakest = classes.length > 1
    ? [...classes].filter((c) => !classify || c.images > 0).sort((a, b) => (a[scoreKey] ?? 0) - (b[scoreKey] ?? 0))[0]
    : null;

  return (
    <div className={`${CARD} p-5 space-y-7`}>
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-800">Validation</h2>
            <p className="text-sm text-slate-500 mt-1">
              {validation.weights || "best.pt"} checked on {formatNumber(validation.images)} validation images
              {classify ? "" : ` with ${formatNumber(validation.instances)} boxes`}
              {validation.created_at ? `, ${formatDateTime(validation.created_at)}` : ""}.
            </p>
          </div>
          {!active && <ValidateControl run={run} onRun={onRun} again={!fromLog} />}
        </div>
        {failed && (
          <p role="alert" className="text-sm text-red-800 mt-2 p-3 bg-red-50 border border-red-200 rounded-lg">
            The last validation failed. See the end of the log for the reason. The numbers below are older.
          </p>
        )}
        {fromLog && (
          <p className="text-sm text-slate-600 mt-2 p-3 bg-slate-50 border border-slate-200 rounded-lg">
            These numbers are read from the log of this run, and the curves and the confusion matrix
            below are the pictures the training saved. Click <strong>Validate</strong> to get the
            curves, the confusion matrix and the numbers per class that you can read and sort here.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        {classify ? (
          <>
            <Tile
              label="Top-1 accuracy"
              value={metric(overall.top1)}
              note={
                typeof overall.right === "number"
                  ? `${formatNumber(overall.right)} right, ${formatNumber(overall.wrong)} wrong`
                  : ""
              }
            />
            <Tile label="Top-5 accuracy" value={metric(overall.top5)} note="right class in the first 5" />
            <Tile label="Precision" value={metric(overall.precision)} note="mean of the classes" />
            <Tile label="Recall" value={metric(overall.recall)} note="mean of the classes" />
            <Tile label="F1" value={metric(overall.f1)} note="mean of the classes" />
          </>
        ) : (
          <>
            <Tile label="mAP50-95" value={metric(overall.map5095)} />
            <Tile label="mAP50" value={metric(overall.map50)} />
            <Tile label="mAP75" value={metric(overall.map75)} />
            <Tile label="Precision" value={metric(overall.precision)} />
            <Tile label="Recall" value={metric(overall.recall)} />
            <Tile label="F1" value={metric(overall.f1)} />
            <Tile
              label="Best confidence"
              value={best && typeof best.confidence === "number" ? best.confidence.toFixed(2) : "none"}
              note={best && typeof best.f1 === "number" ? `F1 ${formatMetric(best.f1)} there` : ""}
            />
          </>
        )}
        <Tile
          label="Speed per image"
          value={perImage ? `${perImage.toFixed(1)} ms` : "none"}
          note={typeof speed.inference === "number" ? `model ${speed.inference.toFixed(1)} ms` : ""}
        />
      </div>

      {classes.length > 0 && (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 mb-2">
            <h3 className="text-sm font-semibold text-slate-800">By class</h3>
            <p className="text-xs text-slate-500">
              {weakest
                ? `Weakest class: ${weakest.name} (${classify ? "F1 " : ""}${metric(weakest[scoreKey])}). `
                : ""}
              {hasCurves && classes.length > 1 ? "Click a class to mark it in the curves." : ""}
            </p>
          </div>
          <ClassTable
            classes={classes}
            overall={overall}
            totals={{ images: validation.images, instances: validation.instances }}
            picked={picked}
            onPick={setPicked}
            columns={classify ? COLUMNS_CLASSIFY : COLUMNS}
          />
        </div>
      )}

      {hasCurves && (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 mb-3">
            <h3 className="text-sm font-semibold text-slate-800">Curves</h3>
            <p className="text-xs text-slate-500">
              The thick dark line is the mean of all classes.
              {picked ? ` Marked: ${picked}.` : ""}
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-x-6 gap-y-5">
            {CURVES.filter((c) => curves[c.key]?.x?.length).map((c) => (
              <CurveChart
                key={c.key}
                title={c.title}
                hint={c.hint}
                curve={curves[c.key]}
                picked={picked}
                mark={
                  c.key === "f1" && best && typeof best.confidence === "number" && !picked
                    ? { x: best.confidence, y: best.f1 }
                    : null
                }
              />
            ))}
          </div>
        </div>
      )}

      {validation.confusion && <ConfusionMatrix confusion={validation.confusion} background={!classify} />}

      <PlotGallery runId={run.id} plots={plots} drawn={hasCurves && !!validation.confusion} />
    </div>
  );
}
