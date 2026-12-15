import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useAuthStore } from "../stores/authStore";
import { dashboardAPI, imagesAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";

const REFRESH_MS = 60000;
const WORK_HOURS = 8;
const CARD = "bg-white rounded-xl border border-slate-200";
const LINK = "font-medium text-blue-700 hover:text-blue-900 hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

// One colour per place an image can be in. The bars and the legend share them.
const STAGES = [
  { key: "unassigned", label: "Not assigned", color: "#cbd5e1" },
  { key: "assigned", label: "Assigned, not started", color: "#64748b" },
  { key: "in_progress", label: "In progress", color: "#f59e0b" },
  { key: "review", label: "Waiting for review", color: "#2563eb" },
  { key: "verified", label: "Verified", color: "#10b981" },
  { key: "skipped", label: "Skipped", color: "#a7f3d0" },
];

const num = (n) => (n ?? 0).toLocaleString();
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

function ago(iso, now) {
  if (!iso) return "";
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function waited(iso, now) {
  const hours = (now - new Date(iso).getTime()) / 3600000;
  if (hours < 1) return "less than an hour";
  if (hours < 48) return `${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"}`;
  return `${Math.round(hours / 24)} days`;
}

const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? " am" : " pm"}`;

// The hours to show: the working day, made wider when someone worked early or late.
function hourRange(hourMaps, nowHour) {
  let first = 9;
  let last = Math.max(17, nowHour);
  hourMaps.forEach((hours) =>
    Object.keys(hours).forEach((h) => {
      first = Math.min(first, Number(h));
      last = Math.max(last, Number(h));
    }),
  );
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

// A darker cell means more images in that hour. The steps are relative to the best hour.
function cellStyle(n, max) {
  if (!n) return { background: "#f1f5f9", color: "transparent" };
  const part = n / Math.max(max, 1);
  if (part > 0.75) return { background: "#1d4ed8", color: "#fff" };
  if (part > 0.5) return { background: "#3b82f6", color: "#fff" };
  if (part > 0.25) return { background: "#93c5fd", color: "#1e3a8a" };
  return { background: "#dbeafe", color: "#1e3a8a" };
}

function HourCells({ hours, range, max, nowHour, label }) {
  return range.map((h) => {
    const n = hours[h] || 0;
    const future = h > nowHour;
    return (
      <td key={h} className="p-0.5">
        <div
          title={`${label}, ${hourLabel(h)}: ${plural(n, "image", "images")}`}
          className={`h-7 min-w-[2rem] rounded text-[11px] leading-7 text-center tabular-nums ${
            future ? "border border-dashed border-slate-200" : ""
          }`}
          style={future ? undefined : cellStyle(n, max)}
        >
          {n > 0 ? n : ""}
        </div>
      </td>
    );
  });
}

function StageBar({ row, className = "h-3" }) {
  const total = Math.max(row.total, 1);
  const text = STAGES.filter((s) => row[s.key] > 0)
    .map((s) => `${s.label}: ${num(row[s.key])}`)
    .join(", ");
  return (
    <div className={`flex w-full overflow-hidden rounded-full bg-slate-100 ${className}`} role="img" aria-label={text} title={text}>
      {STAGES.map((s) =>
        row[s.key] > 0 ? (
          <div key={s.key} style={{ width: `${(row[s.key] / total) * 100}%`, background: s.color, minWidth: 2 }} />
        ) : null,
      )}
    </div>
  );
}

function DayBars({ days, annotated, verified }) {
  const max = Math.max(1, ...annotated, ...(verified || []));
  return (
    <div>
      <div className="flex items-end gap-1.5 h-32">
        {days.map((day, i) => {
          const date = new Date(`${day}T00:00:00`);
          const title = `${date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}: ${num(annotated[i])} annotated${
            verified ? `, ${num(verified[i])} verified` : ""
          }`;
          return (
            <div key={day} title={title} className="flex-1 h-full flex items-end justify-center gap-px">
              <div className="w-1/2 max-w-[14px] rounded-t bg-blue-600" style={{ height: `${(annotated[i] / max) * 100}%`, minHeight: annotated[i] ? 2 : 0 }} />
              {verified && (
                <div className="w-1/2 max-w-[14px] rounded-t bg-emerald-500" style={{ height: `${(verified[i] / max) * 100}%`, minHeight: verified[i] ? 2 : 0 }} />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 mt-1 border-t border-slate-200 pt-1">
        {days.map((day, i) => {
          const date = new Date(`${day}T00:00:00`);
          const isToday = i === days.length - 1;
          return (
            <div key={day} className={`flex-1 text-center text-[11px] ${isToday ? "font-semibold text-slate-800" : "text-slate-500"}`}>
              {isToday ? "Today" : date.toLocaleDateString(undefined, { weekday: "narrow" })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// What the lead should act on, most urgent first. Built from the same numbers as the page.
function attentionItems(data, now) {
  const items = [];
  const projects = data.projects || [];
  const batches = projects.flatMap((p) => p.batches);
  const mostUnassigned = [...batches].sort((a, b) => b.unassigned - a.unassigned)[0];
  const assignLink = mostUnassigned?.unassigned
    ? { to: `/batches/${mostUnassigned.id}?assignment=unassigned`, label: `Assign from ${mostUnassigned.name}` }
    : { to: "/projects", label: "Open projects" };

  (data.failed_batches || []).forEach((b) =>
    items.push({ level: "bad", text: `The import of batch "${b.name}" failed.`, to: `/batches/${b.id}`, label: "Open the batch" }),
  );
  (data.training || [])
    .filter((r) => r.status === "failed")
    .forEach((r) =>
      items.push({ level: "bad", text: `Training run ${r.number} of "${r.job}" failed.`, to: `/training/runs/${r.id}`, label: "See why" }),
    );

  (data.annotators || []).forEach((a) => {
    const left = a.not_started + a.in_progress;
    const pace = a.per_day || a.today;
    if (!pace) return;
    if (left === 0) {
      items.push({ level: "warn", text: `${a.name} has no images left to annotate.`, ...assignLink });
    } else if (left < pace / 2) {
      const hours = Math.max(1, Math.round(left / (pace / WORK_HOURS)));
      items.push({
        level: "warn",
        text: `${a.name} has ${plural(left, "image", "images")} left. That is about ${plural(hours, "hour", "hours")} of work.`,
        ...assignLink,
      });
    }
  });

  const waiting = batches.filter((b) => b.review > 0);
  if (waiting.length) {
    const total = waiting.reduce((sum, b) => sum + b.review, 0);
    const oldest = [...waiting].filter((b) => b.review_oldest).sort((a, b) => new Date(a.review_oldest) - new Date(b.review_oldest))[0];
    const old = oldest && now - new Date(oldest.review_oldest).getTime() > 24 * 3600000;
    const target = oldest || waiting[0];
    items.push({
      level: old ? "warn" : "info",
      text: `${plural(total, "image waits", "images wait")} for review in ${plural(waiting.length, "batch", "batches")}.${
        oldest ? ` The oldest has waited ${waited(oldest.review_oldest, now)}.` : ""
      }`,
      to: `/batches/${target.id}?status=annotated`,
      label: `Review ${target.name}`,
    });
  }
  if (data.flagged > 0) {
    items.push({ level: "warn", text: `${plural(data.flagged, "flagged image is", "flagged images are")} not fixed yet.`, to: "/analytics", label: "See who has them" });
  }
  const unassigned = batches.reduce((sum, b) => sum + b.unassigned, 0);
  if (unassigned > 0) {
    items.push({ level: "info", text: `${plural(unassigned, "image is", "images are")} not assigned to anyone.`, ...assignLink });
  }
  (data.busy_batches || []).forEach((b) =>
    items.push({ level: "info", text: `Batch "${b.name}" is being imported (${b.status.replace(/_/g, " ")}).`, to: `/batches/${b.id}`, label: "Open the batch" }),
  );
  (data.training || [])
    .filter((r) => r.status !== "failed")
    .forEach((r) =>
      items.push({
        level: "info",
        text:
          r.status === "queued"
            ? `Training run ${r.number} of "${r.job}" waits for a GPU.`
            : `Training run ${r.number} of "${r.job}" is at epoch ${r.epoch} of ${r.epochs}.`,
        to: `/training/runs/${r.id}`,
        label: "Open the run",
      }),
    );
  return items;
}

const LEVEL_COLOR = { bad: "#dc2626", warn: "#f59e0b", info: "#94a3b8" };

function Attention({ items }) {
  return (
    <section className={`${CARD} mb-5`} aria-labelledby="attention-title">
      <h2 id="attention-title" className="px-5 pt-4 pb-2 font-semibold text-slate-800">
        Needs attention
      </h2>
      {items.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-slate-600">Nothing needs you right now.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: LEVEL_COLOR[item.level] }} aria-hidden="true" />
              <span className="flex-1 min-w-[14rem] text-slate-800">{item.text}</span>
              <Link to={item.to} className={LINK}>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Shift({ data, now }) {
  const nowHour = new Date(now).getHours();
  const people = data.annotators || [];
  const range = hourRange(people.map((p) => p.hours), nowHour);
  const max = Math.max(1, ...people.flatMap((p) => Object.values(p.hours)));
  const totals = {};
  people.forEach((p) => Object.entries(p.hours).forEach(([h, n]) => (totals[h] = (totals[h] || 0) + n)));
  const totalMax = Math.max(1, ...Object.values(totals));

  return (
    <section className={`${CARD} mb-5`} aria-labelledby="shift-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-3">
        <h2 id="shift-title" className="font-semibold text-slate-800">
          Today, hour by hour
        </h2>
        <p className="text-xs text-slate-500">Each cell is the number of images a person finished in that hour.</p>
      </div>
      {people.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-slate-600">
          Nobody has images assigned. <Link to="/projects" className={LINK}>Open a batch</Link> to assign some.
        </p>
      ) : (
        <div className="overflow-x-auto pb-3">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500">
                <th scope="col" className="text-left font-medium pl-5 pr-3 py-1">Annotator</th>
                {range.map((h) => (
                  <th key={h} scope="col" className="font-medium px-0.5 py-1 whitespace-nowrap">
                    {hourLabel(h).replace(" ", "")}
                  </th>
                ))}
                <th scope="col" className="text-right font-medium px-3 py-1">Today</th>
                <th scope="col" className="text-right font-medium px-3 py-1" title="The average of the days this person worked in the last week">Usual day</th>
                <th scope="col" className="text-right font-medium px-3 py-1" title="Assigned images that are not done yet">Left</th>
                <th scope="col" className="text-left font-medium pl-3 pr-5 py-1">Last image</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const left = p.not_started + p.in_progress;
                return (
                  <tr key={p.id}>
                    <th scope="row" className="text-left font-medium text-slate-800 pl-5 pr-3 whitespace-nowrap">
                      {p.name}
                      {p.flagged > 0 && (
                        <span className="ml-2 text-xs font-normal text-amber-700" title="Flagged images this person still has to fix">
                          {p.flagged} flagged
                        </span>
                      )}
                    </th>
                    <HourCells hours={p.hours} range={range} max={max} nowHour={nowHour} label={p.name} />
                    <td className="text-right px-3 font-semibold tabular-nums text-slate-900">{num(p.today)}</td>
                    <td className="text-right px-3 tabular-nums text-slate-500">{p.per_day ? num(p.per_day) : ""}</td>
                    <td className={`text-right px-3 tabular-nums ${left === 0 ? "text-amber-700 font-medium" : "text-slate-700"}`}>{num(left)}</td>
                    <td className="pl-3 pr-5 text-slate-500 whitespace-nowrap">{p.last ? ago(p.last, now) : "None today"}</td>
                  </tr>
                );
              })}
              <tr className="text-slate-600">
                <th scope="row" className="text-left font-medium pl-5 pr-3 pt-2">Team</th>
                {range.map((h) => (
                  <td key={h} className="px-0.5 pt-2 align-bottom">
                    <div className="h-8 flex items-end justify-center" title={`Team, ${hourLabel(h)}: ${plural(totals[h] || 0, "image", "images")}`}>
                      <div className="w-4 rounded-t bg-slate-400" style={{ height: `${((totals[h] || 0) / totalMax) * 100}%` }} />
                    </div>
                  </td>
                ))}
                <td className="text-right px-3 pt-2 font-semibold tabular-nums text-slate-900">{num(people.reduce((s, p) => s + p.today, 0))}</td>
                <td colSpan={3} />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {(data.reviewers || []).length > 0 && (
        <p className="px-5 py-3 border-t border-slate-100 text-sm text-slate-600">
          Review:{" "}
          {data.reviewers
            .map((r) => `${r.name} verified ${num(r.today)} today (last ${ago(r.last, now)})`)
            .join(", ")}
          .
        </p>
      )}
    </section>
  );
}

function OpenWork({ data }) {
  const projects = data.projects || [];
  const open = projects.reduce((s, p) => s + p.unassigned + p.assigned + p.in_progress, 0);
  const workedDays = (data.annotated_per_day || []).slice(-8, -1).filter((n) => n > 0);
  const pace = workedDays.length ? Math.round(workedDays.reduce((a, b) => a + b, 0) / workedDays.length) : 0;
  const used = STAGES.filter((s) => projects.some((p) => p[s.key] > 0));

  return (
    <section className={`${CARD} p-5`} aria-labelledby="work-title">
      <h2 id="work-title" className="font-semibold text-slate-800">
        Open work
      </h2>
      {projects.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">
          Every image is verified. <Link to="/projects" className={LINK}>Add a batch</Link> to give the team new work.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-600">
            {plural(open, "image is", "images are")} still to annotate.
            {pace > 0 && open > 0 && ` At the pace of the last week (about ${num(pace)} a day), that takes about ${plural(Math.ceil(open / pace), "working day", "working days")}.`}
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-slate-600">
            {used.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-5">
            {projects.map((p) => (
              <div key={p.id ?? "none"}>
                <div className="flex items-baseline justify-between gap-3 mb-1.5">
                  {p.id ? (
                    <Link to={`/projects/${p.id}`} className={`${LINK} !text-slate-900`}>
                      {p.name}
                    </Link>
                  ) : (
                    <span className="font-medium text-slate-900">{p.name}</span>
                  )}
                  <span className="text-xs text-slate-500 tabular-nums">
                    {num(p.verified + p.skipped)} of {num(p.total)} done
                  </span>
                </div>
                <StageBar row={p} />
                <ul className="mt-2 space-y-1.5">
                  {p.batches.slice(0, 5).map((b) => (
                    <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[11rem_minmax(0,1fr)_14rem] items-center gap-x-3 gap-y-1 text-sm">
                      <Link to={`/batches/${b.id}`} className={`${LINK} !font-normal truncate`} title={b.name}>
                        {b.name}
                      </Link>
                      <StageBar row={b} className="h-1.5 hidden sm:flex" />
                      <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap text-right">
                        {[
                          b.unassigned + b.assigned + b.in_progress > 0 && `${num(b.unassigned + b.assigned + b.in_progress)} to annotate`,
                          b.review > 0 && `${num(b.review)} to review`,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </li>
                  ))}
                  {p.batches.length > 5 && (
                    <li className="text-xs text-slate-500">and {plural(p.batches.length - 5, "more batch", "more batches")} with open work</li>
                  )}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
      {data.done?.images > 0 && (
        <p className="mt-5 pt-3 border-t border-slate-100 text-sm text-slate-500">
          {plural(data.done.batches, "other batch is", "other batches are")} finished ({num(data.done.images)} images).
        </p>
      )}
    </section>
  );
}

function History({ data, title }) {
  const total = (data.annotated_per_day || []).reduce((a, b) => a + b, 0);
  return (
    <section className={`${CARD} p-5`} aria-labelledby="history-title">
      <h2 id="history-title" className="font-semibold text-slate-800">
        {title}
      </h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-1 mb-4 text-xs text-slate-600">
        <li className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
          Annotated ({num(total)})
        </li>
        {data.verified_per_day && (
          <li className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
            Verified ({num(data.verified_per_day.reduce((a, b) => a + b, 0))})
          </li>
        )}
      </ul>
      {total === 0 && !data.verified_per_day?.some(Boolean) ? (
        <p className="text-sm text-slate-600">No image was finished in the last 14 days.</p>
      ) : (
        <DayBars days={data.days} annotated={data.annotated_per_day} verified={data.verified_per_day} />
      )}
    </section>
  );
}

function TeamView({ data, now }) {
  return (
    <>
      <Attention items={attentionItems(data, now)} />
      <Shift data={data} now={now} />
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-5 items-start">
        <OpenWork data={data} />
        <History data={data} title="Last 14 days" />
      </div>
    </>
  );
}

function MyView({ data, work, now }) {
  const nowHour = new Date(now).getHours();
  const hours = data.hours_today || {};
  const range = hourRange([hours], nowHour);
  const max = Math.max(1, ...Object.values(hours));
  const open = (work?.batches || []).filter((b) => b.pending > 0);
  return (
    <>
      {data.flagged > 0 && (
        <div role="alert" className="mb-5 p-3 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2 text-amber-900 text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            A reviewer flagged {plural(data.flagged, "image", "images")} of yours.{" "}
            <Link to="/my-work" className={LINK}>Fix them in My Work</Link>
          </span>
        </div>
      )}
      <section className={`${CARD} p-5 mb-5`} aria-labelledby="mine-title">
        <h2 id="mine-title" className="font-semibold text-slate-800 mb-3">
          Continue your work
        </h2>
        {open.length === 0 ? (
          <p className="text-sm text-slate-600">You have no images left. Ask your lead for more.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {open.map((b) => (
              <li key={b.batch.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                <span className="flex-1 min-w-[10rem] font-medium text-slate-800">{b.batch.name}</span>
                <span className="text-sm text-slate-600 tabular-nums">
                  {num(b.pending)} left of {num(b.total)}
                </span>
                <Link
                  to={`/annotate/${b.batch.id}`}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
                >
                  Continue
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <section className={`${CARD} p-5`} aria-labelledby="myday-title">
          <h2 id="myday-title" className="font-semibold text-slate-800">
            Your day, hour by hour
          </h2>
          <p className="text-sm text-slate-600 mt-1 mb-3">
            {data.streak > 1 ? `You worked ${data.streak} days in a row. ` : ""}
            {data.best_day > 0 ? `Your best day in the last 3 months: ${num(data.best_day)} images.` : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr className="text-xs text-slate-500">
                  {range.map((h) => (
                    <th key={h} scope="col" className="font-medium px-0.5 py-1 whitespace-nowrap">
                      {hourLabel(h).replace(" ", "")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <HourCells hours={hours} range={range} max={max} nowHour={nowHour} label="You" />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <History data={data} title="Your last 14 days" />
      </div>
    </>
  );
}

export default function Dashboard() {
  const { user } = useAuthStore();
  const [data, setData] = useState(null);
  const [work, setWork] = useState(null);
  const [error, setError] = useState("");
  const [loadedAt, setLoadedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await dashboardAPI.get();
      setData(response.data);
      setLoadedAt(Date.now());
      setError("");
      if (response.data.scope === "me") {
        // The batch list is a bonus. The page still works when it does not load.
        imagesAPI.getMyWork().then((r) => setWork(r.data)).catch(() => {});
      }
    } catch (e) {
      setError(apiErrorText(e, "Could not load the dashboard. Check your connection."));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    // Fresh numbers every minute, but only while someone looks at the page.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const now = loadedAt || Date.now();
  const today = data ? data.annotated_per_day[data.annotated_per_day.length - 1] : 0;
  const verifiedToday = data?.verified_per_day ? data.verified_per_day[data.verified_per_day.length - 1] : null;
  const team = data?.scope === "team";

  let summary = "";
  if (data && team) {
    const working = (data.annotators || []).filter((a) => a.today > 0).length;
    summary =
      today + verifiedToday === 0
        ? "No image was annotated or verified yet today."
        : `${num(today)} annotated and ${num(verifiedToday)} verified so far today. ${plural(working, "annotator has", "annotators have")} finished images today, ${
            data.active_now
          } in the last 15 minutes.`;
  } else if (data) {
    summary = today === 0 ? "You have not finished an image yet today." : `You finished ${plural(today, "image", "images")} and drew ${plural(data.boxes_today, "box", "boxes")} today.`;
  }

  return (
    <div className="p-6 max-w-[1400px]">
      <header className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">
            {new Date(now).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          </h1>
          <p className="text-slate-600 mt-1 max-w-[70ch]">{summary || (user?.first_name ? `Hello ${user.first_name}.` : "")}</p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
          {loadedAt ? `Updated ${new Date(loadedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Loading"}
        </button>
      </header>

      {error && (
        <div role="alert" className="mb-5 p-3 bg-red-50 border border-red-300 rounded-lg flex items-start gap-2 text-red-800 text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!data && !error && (
        <div className="h-64 flex items-center justify-center">
          <div className="w-8 h-8 border-[3px] border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
        </div>
      )}

      {data && (team ? <TeamView data={data} now={now} /> : <MyView data={data} work={work} now={now} />)}
    </div>
  );
}
