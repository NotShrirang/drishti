import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useAuthStore } from "../stores/authStore";
import { dashboardAPI, imagesAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";

const REFRESH_MS = 60000;
const CARD = "bg-white rounded-xl border border-slate-200";
const LINK = "font-medium text-blue-700 hover:text-blue-900 hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

// One colour per place an image can be in. The bars and the legend share them.
const STAGES = [
  { key: "unassigned", label: "Not assigned", color: "#cbd5e1" },
  { key: "assigned", label: "Assigned, not started", color: "#64748b" },
  { key: "in_progress", label: "Opened, not finished", color: "#f59e0b" },
  { key: "review", label: "Waiting for review", color: "#2563eb" },
  { key: "verified", label: "Verified", color: "#10b981" },
  { key: "skipped", label: "Skipped", color: "#a7f3d0" },
];
const BLUES = ["#dbeafe", "#93c5fd", "#3b82f6", "#1d4ed8"];
const GREENS = ["#d1fae5", "#6ee7b7", "#10b981", "#047857"];

const num = (n) => Math.round(n ?? 0).toLocaleString();
const plural = (n, one, many) => `${num(n)} ${Math.round(n) === 1 ? one : many}`;
const names = (list) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`);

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
  if (hours < 48) return plural(hours, "hour", "hours");
  return `${Math.round(hours / 24)} days`;
}

// "3 days", "under a day": how long the images left last at this person's usual speed.
// The server works it out per task, because classifying is far faster than drawing boxes.
function workLeft(left, days) {
  if (days === null || days === undefined) return "";
  if (left === 0) return "none";
  if (days < 0.75) return "under a day";
  if (days < 1.5) return "1 day";
  return `${Math.round(days)} days`;
}

const TASK_NAMES = { detection: "boxes", classification: "classify" };

// "boxes 180 a day, classify 2,400 a day" from {detection: 180, classification: 2400}.
function taskText(byTask, format) {
  return Object.entries(byTask || {})
    .filter(([, n]) => n > 0)
    .map(([task, n]) => `${TASK_NAMES[task] || task} ${format(n)}`)
    .join(", ");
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
function cellStyle(n, max, scale) {
  if (!n) return { background: "#f1f5f9", color: "transparent" };
  const step = Math.min(3, Math.floor((n / Math.max(max, 1)) * 4 - 0.001));
  return { background: scale[step], color: step >= 2 ? "#fff" : "#0f172a" };
}

function HourCells({ hours, range, max, nowHour, label, scale = BLUES, verb = "finished" }) {
  return range.map((h) => {
    const n = hours[h] || 0;
    const future = h > nowHour;
    return (
      <td key={h} className="p-0.5">
        <div
          title={`${label} ${verb} ${plural(n, "image", "images")} from ${hourLabel(h)}`}
          className={`h-8 min-w-[2.25rem] rounded text-xs leading-8 text-center tabular-nums ${
            future ? "border border-dashed border-slate-200" : h === nowHour ? "ring-1 ring-inset ring-slate-300" : ""
          }`}
          style={future ? undefined : cellStyle(n, max, scale)}
        >
          {n > 0 ? n : ""}
        </div>
      </td>
    );
  });
}

// Today against what this person has usually done by this time of day.
// today and usual are parts of a normal day's work, counted per task, so a day of
// classifying and a day of drawing boxes compare fairly.
function Pace({ today, usual, title }) {
  if (!usual) return <span className="text-xs text-slate-400">No usual pace yet</span>;
  const part = today / usual;
  const low = part < 0.6;
  const text = part >= 1 ? `+${Math.round((part - 1) * 100)}%` : `-${Math.round((1 - part) * 100)}%`;
  return (
    <div className="flex items-center gap-2" title={title}>
      <div className="relative h-2 w-24 rounded-full bg-slate-100">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(part / 1.5, 1) * 100}%`, background: low ? "#f59e0b" : "#2563eb" }} />
        <div className="absolute -inset-y-0.5 w-px bg-slate-700" style={{ left: `${(1 / 1.5) * 100}%` }} />
      </div>
      <span className={`text-xs tabular-nums w-10 ${low ? "text-amber-700 font-semibold" : "text-slate-600"}`}>{text}</span>
    </div>
  );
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
      <div className="flex items-end gap-1.5 h-36">
        {days.map((day, i) => {
          const date = new Date(`${day}T00:00:00`);
          const title = `${date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}: ${num(annotated[i])} annotated${
            verified ? `, ${num(verified[i])} verified` : ""
          }`;
          return (
            <div key={day} title={title} className="flex-1 h-full flex items-end justify-center gap-px">
              <div className="w-1/2 max-w-[18px] rounded-t bg-blue-600" style={{ height: `${(annotated[i] / max) * 100}%`, minHeight: annotated[i] ? 2 : 0 }} />
              {verified && (
                <div className="w-1/2 max-w-[18px] rounded-t bg-emerald-500" style={{ height: `${(verified[i] / max) * 100}%`, minHeight: verified[i] ? 2 : 0 }} />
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

// What the lead should decide today, most urgent first. Every item says what is wrong,
// gives the numbers, and links to the place to fix it.
function attentionItems(data, now) {
  const items = [];
  const people = data.annotators || [];
  const batches = (data.projects || []).flatMap((p) => p.batches);
  const today = data.annotated_per_day[data.annotated_per_day.length - 1];
  const verifiedToday = data.verified_per_day[data.verified_per_day.length - 1];
  const unassigned = batches.reduce((sum, b) => sum + b.unassigned, 0);
  const mostUnassigned = [...batches].sort((a, b) => b.unassigned - a.unassigned)[0];
  const assignLink = unassigned
    ? { to: `/batches/${mostUnassigned.id}?assignment=unassigned`, label: `Assign from ${mostUnassigned.name}` }
    : { to: "/projects", label: "Add a batch" };

  (data.failed_batches || []).forEach((b) =>
    items.push({ level: "bad", title: `The import of "${b.name}" failed`, text: "Its images are not available to the team.", to: `/batches/${b.id}`, label: "Open the batch" }),
  );
  (data.training || [])
    .filter((r) => r.status === "failed")
    .forEach((r) =>
      items.push({ level: "bad", title: `Training run ${r.number} failed`, text: `Job "${r.job}". It was not started again.`, to: `/training/runs/${r.id}`, label: "See why" }),
    );

  // People with too little work, soonest first.
  // days_left counts each task at its own speed (classifying is far faster than boxes).
  people
    .filter((a) => a.days_left !== null && a.days_left !== undefined && Object.keys(a.per_day_by_task || {}).length > 0 && a.days_left < 2)
    .sort((a, b) => a.days_left - b.days_left)
    .forEach((a) => {
      const left = a.not_started + a.in_progress;
      const when = left === 0 ? "has no images left" : a.days_left < 1 ? "runs out of images today" : "runs out of images tomorrow";
      items.push({
        level: "warn",
        title: `${a.name} ${when}`,
        text: `${plural(left, "image", "images")} left, at the usual ${taskText(a.per_day_by_task, (n) => `${num(n)} a day`)}.${unassigned ? "" : " No image is unassigned, so move some from another person or add a batch."}`,
        ...assignLink,
      });
    });

  // Review against annotation.
  const waiting = batches.filter((b) => b.review > 0);
  if (waiting.length) {
    const total = waiting.reduce((sum, b) => sum + b.review, 0);
    const oldest = [...waiting].filter((b) => b.review_oldest).sort((a, b) => new Date(a.review_oldest) - new Date(b.review_oldest))[0];
    const target = oldest || waiting[0];
    const age = oldest ? now - new Date(oldest.review_oldest).getTime() : 0;
    const pace = data.verified_usual_day || 0;
    const behind = age > 24 * 3600000 || today > verifiedToday * 1.5 || (pace > 0 && total > pace);
    const parts = [`${num(today)} annotated and ${num(verifiedToday)} verified today.`];
    if (oldest) parts.push(`The oldest image has waited ${waited(oldest.review_oldest, now)}.`);
    if (pace > 0) parts.push(`At the usual ${num(pace)} a day, the queue takes about ${workLeft(total, pace)} to clear.`);
    items.push({
      level: behind ? "warn" : "info",
      title: behind ? `Review is falling behind: ${plural(total, "image waits", "images wait")}` : `${plural(total, "image waits", "images wait")} for review`,
      text: parts.join(" "),
      to: `/batches/${target.id}?status=annotated`,
      label: `Review ${target.name}`,
    });
  }

  // People far below their own usual pace.
  const idle = people.filter((a) => a.today === 0 && a.usual_by_now >= 40 && a.not_started + a.in_progress > 0);
  if (idle.length) {
    items.push({
      level: "warn",
      title: `${names(idle.map((a) => a.name))} ${idle.length === 1 ? "has" : "have"} not finished an image today`,
      text: idle.map((a) => `${a.name} has usually done ${num(a.usual_by_now)} by now.`).join(" ") + " Work done offline shows up when the app syncs.",
      to: "/users",
      label: "Open users",
    });
  }
  // Compared as a part of a normal day, per task, so a switch from classifying to boxes
  // does not look like a slow day.
  const slow = people.filter((a) => a.today > 0 && a.usual_by_now >= 40 && a.usual_part > 0 && a.today_part < a.usual_part * 0.6);
  if (slow.length) {
    items.push({
      level: "warn",
      title: `${names(slow.map((a) => a.name))} ${slow.length === 1 ? "is" : "are"} well below the usual pace`,
      text: slow
        .map((a) => `${a.name}: ${Math.round(a.today_part * 100)}% of a normal day so far, usually ${Math.round(a.usual_part * 100)}% by now.`)
        .join(" "),
      to: "/analytics",
      label: "Open analytics",
    });
  }

  const flagged = people.filter((a) => a.flagged > 0).sort((a, b) => b.flagged - a.flagged);
  if (data.flagged > 0) {
    items.push({
      level: "warn",
      title: `${plural(data.flagged, "flagged image is", "flagged images are")} not fixed yet`,
      text: flagged.length ? `With ${flagged.map((a) => `${a.name} (${a.flagged})`).join(", ")}.` : "They are not assigned to anyone.",
      to: "/analytics",
      label: "Open analytics",
    });
  }

  const opened = people.filter((a) => a.in_progress > 0).sort((a, b) => b.in_progress - a.in_progress);
  const openedTotal = opened.reduce((sum, a) => sum + a.in_progress, 0);
  if (openedTotal > Math.max(200, today)) {
    items.push({
      level: "info",
      title: `${num(openedTotal)} images were opened and not finished`,
      text: `Most are with ${opened.slice(0, 3).map((a) => `${a.name} (${num(a.in_progress)})`).join(", ")}. An image counts as done only when the annotator finishes it.`,
      to: `/batches/${[...batches].sort((a, b) => b.in_progress - a.in_progress)[0].id}?status=being_annotated`,
      label: "See these images",
    });
  }
  if (unassigned > 0) {
    items.push({ level: "info", title: `${plural(unassigned, "image is", "images are")} not assigned to anyone`, text: `Most are in ${mostUnassigned.name}.`, ...assignLink });
  }
  (data.busy_batches || []).forEach((b) =>
    items.push({ level: "info", title: `"${b.name}" is being imported`, text: `Step: ${b.status.replace(/_/g, " ")}.`, to: `/batches/${b.id}`, label: "Open the batch" }),
  );
  return items;
}

const LEVEL_COLOR = { bad: "#dc2626", warn: "#f59e0b", info: "#94a3b8" };

function Attention({ items }) {
  return (
    <section className={CARD} aria-labelledby="attention-title">
      <h2 id="attention-title" className="px-5 pt-4 pb-2 font-semibold text-slate-800">
        Needs a decision
      </h2>
      {items.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-slate-600">Nothing needs you right now. Everyone has work and the review queue is under control.</p>
      ) : (
        <ul className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-1">
          {items.map((item, i) => (
            <li key={i} className="px-5 py-3 text-sm border-l-4 border-t border-t-slate-100" style={{ borderLeftColor: LEVEL_COLOR[item.level] }}>
              <p className="font-semibold text-slate-900">{item.title}</p>
              <p className="mt-0.5 text-slate-600">{item.text}</p>
              <Link to={item.to} className={`${LINK} inline-block mt-1`}>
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
  const reviewers = data.reviewers || [];
  const range = hourRange([...people, ...reviewers].map((p) => p.hours), nowHour);
  const max = Math.max(1, ...people.flatMap((p) => Object.values(p.hours)));
  const reviewMax = Math.max(1, ...reviewers.flatMap((p) => Object.values(p.hours)));
  const totals = {};
  people.forEach((p) => Object.entries(p.hours).forEach(([h, n]) => (totals[h] = (totals[h] || 0) + n)));
  const TH = "font-medium px-3 py-1 whitespace-nowrap";

  return (
    <section className={CARD} aria-labelledby="shift-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-3">
        <h2 id="shift-title" className="font-semibold text-slate-800">
          Today, hour by hour
        </h2>
        <p className="text-xs text-slate-500">A cell is the number of images finished in that hour. Darker means more.</p>
      </div>
      {people.length === 0 && reviewers.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-slate-600">
          Nobody has images assigned. <Link to="/projects" className={LINK}>Open a batch</Link> to assign some.
        </p>
      ) : (
        <div className="overflow-x-auto pb-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500">
                <th scope="col" className="text-left font-medium pl-5 pr-3 py-1">Annotator</th>
                {range.map((h) => (
                  <th key={h} scope="col" className="font-medium px-0.5 py-1 whitespace-nowrap">
                    {hourLabel(h).replace(" ", "")}
                  </th>
                ))}
                <th scope="col" className={`${TH} text-right`}>Today</th>
                <th scope="col" className={`${TH} text-left`} title="Today against what this person has usually done by this time of day. The line marks the usual amount.">
                  Against usual
                </th>
                <th scope="col" className={`${TH} text-right`} title="Assigned images that are not done yet">Left</th>
                <th scope="col" className={`${TH} text-left`} title="How long the images left last at this person's usual speed">Enough for</th>
                <th scope="col" className="text-left font-medium pl-3 pr-5 py-1 whitespace-nowrap">Last image</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const left = p.not_started + p.in_progress;
                const short = p.days_left !== null && p.days_left !== undefined && left > 0 && p.days_left < 2;
                const speeds = taskText(p.per_day_by_task, (n) => `${num(n)} a day`);
                const leftText = taskText(p.left_by_task, (n) => num(n));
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
                    <td className="px-3">
                      <Pace
                        today={p.today_part}
                        usual={p.usual_part}
                        title={`Usually ${Math.round(p.usual_part * 100)}% of a normal day done by this time. Normal day: ${speeds || "not known yet"}`}
                      />
                    </td>
                    <td className="text-right px-3 tabular-nums text-slate-700" title={`${num(p.not_started)} not started, ${num(p.in_progress)} opened and not finished${leftText ? `. ${leftText}` : ""}`}>
                      {num(left)}
                    </td>
                    <td
                      className={`px-3 whitespace-nowrap ${short ? "text-amber-700 font-semibold" : "text-slate-600"}`}
                      title={speeds ? `Each task at its own speed. Normal day: ${speeds}` : "No speed yet for the work left"}
                    >
                      {workLeft(left, p.days_left)}
                    </td>
                    <td className="pl-3 pr-5 text-slate-500 whitespace-nowrap">{p.last ? ago(p.last, now) : "None today"}</td>
                  </tr>
                );
              })}
              {people.length > 0 && (
                <tr className="text-slate-700">
                  <th scope="row" className="text-left font-medium pl-5 pr-3 pt-1">All annotators</th>
                  {range.map((h) => (
                    <td key={h} className="px-0.5 pt-1 text-center text-xs font-semibold tabular-nums">
                      {totals[h] ? num(totals[h]) : ""}
                    </td>
                  ))}
                  <td className="text-right px-3 pt-1 font-semibold tabular-nums text-slate-900">{num(people.reduce((s, p) => s + p.today, 0))}</td>
                  <td colSpan={4} />
                </tr>
              )}
              {reviewers.length > 0 && (
                <tr>
                  <td colSpan={range.length + 6} className="pl-5 pt-4 pb-1 text-xs font-medium text-slate-500">
                    Reviewers (images verified)
                  </td>
                </tr>
              )}
              {reviewers.map((p) => (
                <tr key={`r${p.id}`}>
                  <th scope="row" className="text-left font-medium text-slate-800 pl-5 pr-3 whitespace-nowrap">{p.name}</th>
                  <HourCells hours={p.hours} range={range} max={reviewMax} nowHour={nowHour} label={p.name} scale={GREENS} verb="verified" />
                  <td className="text-right px-3 font-semibold tabular-nums text-slate-900">{num(p.today)}</td>
                  <td colSpan={3} />
                  <td className="pl-3 pr-5 text-slate-500 whitespace-nowrap">{ago(p.last, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
            {pace > 0 && open > 0 && ` The team did about ${num(pace)} a day last week, so that is about ${plural(Math.ceil(open / pace), "working day", "working days")}.`}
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
    // Wide screens: the hour grid and the open work on the left, the decisions and the
    // history on the right. Narrow screens: one column, with the decisions first.
    <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_26rem] gap-5 items-start">
      <div className="contents 2xl:flex 2xl:flex-col 2xl:gap-5 2xl:min-w-0">
        <div className="order-2 min-w-0"><Shift data={data} now={now} /></div>
        <div className="order-3 min-w-0"><OpenWork data={data} /></div>
      </div>
      <div className="contents 2xl:flex 2xl:flex-col 2xl:gap-5 2xl:min-w-0">
        <div className="order-1 min-w-0"><Attention items={attentionItems(data, now)} /></div>
        <div className="order-4 min-w-0"><History data={data} title="Last 14 days, work of the team" /></div>
      </div>
    </div>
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
  const runs = (data?.training || []).filter((r) => r.status !== "failed");

  let summary = "";
  if (data && team) {
    const people = data.annotators || [];
    const working = people.filter((a) => a.today > 0).length;
    const usual = people.reduce((sum, a) => sum + (a.usual_by_now || 0), 0);
    summary =
      today + verifiedToday === 0
        ? "No image was annotated or verified yet today."
        : `${num(today)} annotated and ${num(verifiedToday)} verified so far today${
            usual > 0 ? `. By this time the team has usually annotated about ${num(usual)}` : ""
          }. ${working} of ${plural(people.length, "annotator", "annotators")} finished images today, ${data.active_now} in the last 15 minutes.`;
  } else if (data) {
    summary = today === 0 ? "You have not finished an image yet today." : `You finished ${plural(today, "image", "images")} and drew ${plural(data.boxes_today, "box", "boxes")} today.`;
  }

  return (
    <div className="p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">
            {new Date(now).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          </h1>
          <p className="text-slate-600 mt-1 max-w-[90ch]">{summary || (user?.first_name ? `Hello ${user.first_name}.` : "")}</p>
          {runs.map((r) => (
            <p key={r.id} className="text-sm text-slate-600 mt-1">
              <Link to={`/training/runs/${r.id}`} className={LINK}>
                Training run {r.number} of {r.job}
              </Link>{" "}
              {r.status === "queued" ? "waits for a GPU." : `is at epoch ${r.epoch} of ${r.epochs}.`}
            </p>
          ))}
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
