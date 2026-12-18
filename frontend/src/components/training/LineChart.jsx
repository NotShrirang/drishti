import { useRef, useState } from "react";
import { formatMetric } from "./status";

const W = 640;
const H = 260;
const PAD = { left: 46, right: 12, top: 12, bottom: 28 };

function niceMax(value) {
  if (!(value > 0)) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const unit = value / power;
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10;
  return nice * power;
}

// A line chart of training numbers per epoch, drawn with plain SVG.
// series: [{ key, label, color, dashed, faded, quiet, of }]. rows: [{ epoch, [key]: number }].
// A quiet series is only drawn: it has no legend entry and no line in the hover box.
// "of" names the series it belongs to, so it hides together with it (the raw line under a smoothed one).
// legend: false hides the legend (the Compare tab has one list of runs for all its charts).
// fit: the y axis covers only the range of the data, instead of starting at zero.
export default function LineChart({
  title,
  rows,
  series,
  bestEpoch,
  fixedMax,
  fit = false,
  legend = true,
  emptyText = "The first epoch has not finished yet.",
}) {
  const [hidden, setHidden] = useState([]);
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);

  const present = series.filter((s) => rows.some((r) => typeof r[s.key] === "number"));
  const shown = present.filter((s) => !hidden.includes(s.key) && !hidden.includes(s.of));
  const named = present.filter((s) => !s.quiet);
  const read = shown.filter((s) => !s.quiet);

  if (rows.length === 0 || present.length === 0) {
    return (
      <div>
        <h3 className="text-sm font-semibold text-slate-800 mb-2">{title}</h3>
        <div className="h-40 flex items-center justify-center text-sm text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg">
          {emptyText}
        </div>
      </div>
    );
  }

  const epochs = rows.map((r) => r.epoch);
  const minEpoch = Math.min(...epochs);
  const maxEpoch = Math.max(...epochs);
  let top = 0;
  let low = Infinity;
  shown.forEach((s) =>
    rows.forEach((r) => {
      if (typeof r[s.key] !== "number") return;
      if (r[s.key] > top) top = r[s.key];
      if (r[s.key] < low) low = r[s.key];
    }),
  );
  const fitted = fit && low < top;
  const margin = fitted ? (top - low) * 0.08 : 0;
  const yMin = fitted ? Math.max(low >= 0 ? 0 : -Infinity, low - margin) : 0;
  const yMax = fitted
    ? Math.min(fixedMax || Infinity, top + margin)
    : fixedMax || niceMax(top * 1.02);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (epoch) =>
    PAD.left + (maxEpoch === minEpoch ? plotW / 2 : ((epoch - minEpoch) / (maxEpoch - minEpoch)) * plotW);
  const y = (value) =>
    PAD.top + plotH - ((Math.max(yMin, Math.min(value, yMax)) - yMin) / (yMax - yMin)) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));
  const tickCount = Math.min(6, maxEpoch - minEpoch + 1);
  const xTicks = [];
  for (let i = 0; i < tickCount; i += 1) {
    const epoch =
      tickCount === 1 ? minEpoch : Math.round(minEpoch + (i * (maxEpoch - minEpoch)) / (tickCount - 1));
    if (!xTicks.includes(epoch)) xTicks.push(epoch);
  }

  const pathOf = (key) => {
    let d = "";
    let pen = false;
    rows.forEach((r) => {
      if (typeof r[key] !== "number") {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(r.epoch).toFixed(1)},${y(r[key]).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const nearest = (clientX) => {
    const box = svgRef.current.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * W;
    let best = rows[0];
    rows.forEach((r) => {
      if (Math.abs(x(r.epoch) - px) < Math.abs(x(best.epoch) - px)) best = r;
    });
    return best.epoch;
  };

  const hoverRow = hover === null ? null : rows.find((r) => r.epoch === hover);
  const moveBy = (step) => {
    const index = hoverRow ? rows.indexOf(hoverRow) : rows.length - 1;
    const next = Math.max(0, Math.min(rows.length - 1, index + step));
    setHover(rows[next].epoch);
  };
  const tipLeft = hoverRow ? (x(hoverRow.epoch) / W) * 100 : 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        <div className={legend ? "flex flex-wrap gap-x-3 gap-y-1" : "hidden"}>
          {named.map((s) => {
            const off = hidden.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={!off}
                onClick={() =>
                  setHidden((old) => (off ? old.filter((k) => k !== s.key) : [...old, s.key]))
                }
                className={`inline-flex items-center gap-1.5 text-xs rounded px-1 py-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  off ? "text-slate-400 line-through" : "text-slate-700"
                }`}
              >
                <svg width="16" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="16"
                    y2="4"
                    stroke={off ? "#cbd5e1" : s.color}
                    strokeWidth="2"
                    strokeDasharray={s.dashed ? "4 3" : undefined}
                  />
                </svg>
                {s.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto select-none rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          role="img"
          aria-label={`${title} per epoch. Use the left and right arrow keys to read the values.`}
          tabIndex={0}
          onMouseMove={(e) => setHover(nearest(e.clientX))}
          onMouseLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              moveBy(-1);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              moveBy(1);
            }
          }}
        >
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#e2e8f0" strokeWidth="1" />
              <text x={PAD.left - 6} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#64748b">
                {formatMetric(tick).replace(/\.?0+$/, "") || "0"}
              </text>
            </g>
          ))}
          {xTicks.map((epoch) => (
            <text key={epoch} x={x(epoch)} y={H - 8} textAnchor="middle" fontSize="11" fill="#64748b">
              {epoch}
            </text>
          ))}
          {typeof bestEpoch === "number" && bestEpoch >= minEpoch && bestEpoch <= maxEpoch && (
            <g>
              <line x1={x(bestEpoch)} x2={x(bestEpoch)} y1={PAD.top} y2={PAD.top + plotH} stroke="#16a34a" strokeWidth="1" strokeDasharray="3 3" />
              <text
                x={x(bestEpoch) + (x(bestEpoch) > W - 70 ? -4 : 4)}
                y={PAD.top + 10}
                textAnchor={x(bestEpoch) > W - 70 ? "end" : "start"}
                fontSize="11"
                fill="#15803d"
              >
                best
              </text>
            </g>
          )}
          {shown.map((s) => (
            <path
              key={s.key}
              d={pathOf(s.key)}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeDasharray={s.dashed ? "5 4" : undefined}
              opacity={s.quiet ? 0.3 : s.faded ? 0.15 : 1}
            />
          ))}
          {/* A line with one point has no length, so it gets a dot. */}
          {shown.map((s) => {
            const points = rows.filter((r) => typeof r[s.key] === "number");
            return points.length === 1 ? (
              <circle
                key={s.key}
                cx={x(points[0].epoch)}
                cy={y(points[0][s.key])}
                r="3"
                fill={s.color}
                opacity={s.quiet ? 0.3 : s.faded ? 0.15 : 1}
              />
            ) : null;
          })}
          {hoverRow && (
            <g>
              <line x1={x(hoverRow.epoch)} x2={x(hoverRow.epoch)} y1={PAD.top} y2={PAD.top + plotH} stroke="#94a3b8" strokeWidth="1" />
              {read.map((s) =>
                typeof hoverRow[s.key] === "number" ? (
                  <circle key={s.key} cx={x(hoverRow.epoch)} cy={y(hoverRow[s.key])} r="3.5" fill={s.color} stroke="#fff" strokeWidth="1.5" />
                ) : null,
              )}
            </g>
          )}
        </svg>
        {hoverRow && (
          <div
            className="absolute top-2 z-10 pointer-events-none bg-white border border-slate-200 shadow-md rounded-lg px-3 py-2 text-xs min-w-[10rem]"
            style={
              tipLeft > 55
                ? { right: `${100 - tipLeft + 2}%` }
                : { left: `${tipLeft + 2}%` }
            }
            role="status"
          >
            <div className="font-medium text-slate-800 mb-1">
              Epoch {hoverRow.epoch}
              {hoverRow.epoch === bestEpoch ? " (best)" : ""}
            </div>
            {read
              .filter((s) => typeof hoverRow[s.key] === "number")
              .map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <span className="w-2 h-2 rounded-full" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="tabular-nums text-slate-800">{formatMetric(hoverRow[s.key])}</span>
                </div>
              ))}
          </div>
        )}
      </div>
      <p className="text-xs text-slate-400 text-center -mt-1">Epoch</p>
    </div>
  );
}
