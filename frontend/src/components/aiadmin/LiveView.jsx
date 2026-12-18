import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Eye, EyeOff, Loader2, Pause, Play, Search, ZoomIn } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { AuthImage } from "../../hooks/useAuthImage";
import { useNow, usePolling } from "../training/usePolling";
import FrameView, { ZoomView } from "./FrameView";
import { VerdictBadge } from "./parts";
import { SOURCE_LABELS, toolText, verdictOf } from "./verdicts";

// How long each step stays on screen, in ms, so a person can follow it.
const PAUSE = { open: 250, check: 400, tool_start: 500, tool_done: 800, verdict: 700 };

// The AI admin checks several frames per second. Nobody can read that. So the view has a
// pace. "Slow" and "Normal" show one frame fully, at a speed a person can read, and then
// jump to the newest frame (the frames in between are skipped in the view, not in the
// work). "Live" shows every step as fast as it happens.
const PACES = [
  { key: "slow", label: "Slow", factor: 3, verdict: 4500, help: "One frame at a time, slow enough to read every step" },
  { key: "normal", label: "Normal", factor: 1.5, verdict: 2200, help: "One frame at a time, a bit faster" },
  { key: "live", label: "Live", factor: 1, verdict: 700, help: "Every step of every frame, as fast as the AI admin works" },
];

const emptySlot = () => ({
  image: null,
  batch: null,
  facts: null,
  imageUrl: null,
  steps: [],
  verdict: null,
  tool: null,
  focusBox: null,
  zoomBox: null,
  neighbour: null,
  regions: [],
  boxVerdicts: {},
  updated: 0,
});

// Applies one step of the AI admin to the state of its work place.
function applyEvent(slot, event) {
  const data = event.data || {};
  if (event.kind === "open") {
    return {
      ...emptySlot(),
      image: event.image,
      batch: event.batch,
      facts: data,
      imageUrl: data.image_url || null,
      updated: Date.now(),
    };
  }
  if (!slot || slot.image !== event.image) return slot;
  const next = { ...slot, updated: Date.now() };
  if (event.kind === "check") {
    const doubts = data.doubts || [];
    next.steps = [...slot.steps, { kind: "check", doubts }];
    next.regions = doubts.filter((d) => !d.box && d.region).map((d) => d.region);
    return next;
  }
  if (event.kind === "tool") {
    const boxes = slot.facts?.boxes || [];
    const box = data.args?.box ? boxes[Number(data.args.box) - 1] : null;
    if (data.stage === "start") {
      next.tool = { name: data.name, args: data.args || {} };
      next.focusBox = box ? box.id : null;
      next.zoomBox = data.name === "zoom_box" ? box : null;
      next.neighbour = null;
      return next;
    }
    next.tool = null;
    next.steps = [...slot.steps, { kind: "tool", ...data }];
    if (data.name === "view_neighbor_frame" && data.image_id) {
      next.neighbour = {
        image: data.image_id,
        direction: data.direction,
        filename: data.filename,
        boxes: data.boxes || [],
      };
    }
    return next;
  }
  if (event.kind === "verdict") {
    const boxVerdicts = {};
    (data.judge?.boxes || []).forEach((b) => {
      boxVerdicts[b.box_id] = b.verdict;
    });
    (data.rules || []).forEach((issue) => {
      if (issue.box) boxVerdicts[issue.box] = "bad_box";
    });
    next.verdict = data;
    next.boxVerdicts = boxVerdicts;
    next.tool = null;
    next.focusBox = null;
    next.zoomBox = null;
    next.neighbour = null;
    return next;
  }
  return slot;
}

function pauseOf(event, backlog, pace) {
  const key = event.kind === "tool" ? `tool_${event.data?.stage === "start" ? "start" : "done"}` : event.kind;
  const base = PAUSE[key] || 200;
  if (pace.key !== "live") {
    // A readable pace. The verdict stays longest: it is what the person wants to see.
    const time = event.kind === "verdict" ? pace.verdict : base * pace.factor;
    // The fast lane (rules and similar frames) has no steps worth a long look.
    return event.slot === 0 ? time / 3 : time;
  }
  // Live: when falling behind, speed up, so the view never lags far behind the real work.
  if (backlog > 40) return 0;
  if (backlog > 12) return base / 4;
  return event.slot === 0 ? base / 3 : base;
}

function StepList({ slot }) {
  if (!slot || !slot.image) {
    return <p className="text-sm text-slate-500">Nothing is being checked right now.</p>;
  }
  return (
    <ol className="space-y-2 text-sm">
      <li className="flex gap-2">
        <Eye className="w-4 h-4 mt-0.5 text-slate-400 flex-shrink-0" />
        <span className="text-slate-700">
          Opened <span className="font-medium break-all">{slot.facts?.filename}</span>,{" "}
          {slot.facts?.boxes?.length || 0} box{slot.facts?.boxes?.length === 1 ? "" : "es"}
        </span>
      </li>
      {slot.steps.map((step, i) =>
        step.kind === "check" ? (
          <li key={i} className="flex gap-2">
            <Search className="w-4 h-4 mt-0.5 text-amber-500 flex-shrink-0" />
            <div>
              <div className="text-slate-700">The neighbouring frames raise a doubt:</div>
              <ul className="list-disc ml-4 text-slate-600">
                {step.doubts.map((d, j) => (
                  <li key={j}>{d.text}</li>
                ))}
              </ul>
            </div>
          </li>
        ) : (
          <li key={i} className="flex gap-2">
            <ZoomIn className="w-4 h-4 mt-0.5 text-blue-500 flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-slate-700">{toolText(step)}</div>
              {step.text && (
                <div className="text-xs text-slate-500 whitespace-pre-wrap break-words line-clamp-4">
                  {step.text}
                </div>
              )}
            </div>
          </li>
        ),
      )}
      {slot.tool && (
        <li className="flex gap-2 text-blue-700">
          <Loader2 className="w-4 h-4 mt-0.5 animate-spin flex-shrink-0" />
          <span>{toolText(slot.tool)}…</span>
        </li>
      )}
      {!slot.tool && !slot.verdict && (
        <li className="flex gap-2 text-slate-500">
          <Loader2 className="w-4 h-4 mt-0.5 animate-spin flex-shrink-0" />
          <span>Looking at the frame…</span>
        </li>
      )}
      {slot.verdict && (
        <li className="pt-2 border-t border-slate-200">
          <VerdictBadge verdict={slot.verdict.verdict} source={slot.verdict.source} />
          {slot.verdict.mode === "shadow" && slot.verdict.decision && (
            <span className="ml-2 text-xs text-slate-500">shadow mode, the image is not changed</span>
          )}
          {slot.verdict.reason && <p className="mt-1 text-slate-700">{slot.verdict.reason}</p>}
          {slot.verdict.source && (
            <p className="mt-1 text-xs text-slate-500">Decided by: {SOURCE_LABELS[slot.verdict.source]}</p>
          )}
        </li>
      )}
    </ol>
  );
}

// Watch the AI admin work: the frame it is on, each step it takes, and where it is in the video.
export default function LiveView({ workerAlive, judgeStatus, onOpenDecision }) {
  const [slots, setSlots] = useState({});
  const [follow, setFollow] = useState(true);
  const [followSlot, setFollowSlot] = useState(null);
  const [pinned, setPinned] = useState(null); // a frame chosen by hand: { image, image_url, decision }
  const [details, setDetails] = useState({}); // loaded decisions: { decision id: detail }
  const [strip, setStrip] = useState([]);
  const [recent, setRecent] = useState({});
  const [paceKey, setPaceKey] = useState("slow");
  const [paused, setPaused] = useState(false);
  const [skipped, setSkipped] = useState(0); // frames the view jumped over to stay readable
  const paceRef = useRef(PACES[0]);
  const pausedRef = useRef(false);
  useEffect(() => {
    paceRef.current = PACES.find((p) => p.key === paceKey) || PACES[0];
    pausedRef.current = paused;
  }, [paceKey, paused]);
  const lastId = useRef(0);
  const queues = useRef({});
  const nextAt = useRef({});
  const firstLoad = useRef(true);
  const lastStripFetch = useRef(0);

  const noteVerdict = useCallback((event) => {
    if (event.kind !== "verdict" || !event.image) return;
    setRecent((prev) => ({
      ...prev,
      [event.image]: { verdict: event.data.verdict, source: event.data.source, decision: event.data.decision },
    }));
  }, []);

  const load = useCallback(async () => {
    try {
      const { data } = await aiAdminAPI.live(lastId.current || undefined);
      if (!data.events.length) return;
      lastId.current = data.last;
      if (firstLoad.current) {
        // History: show where things stand, without playing every old step.
        firstLoad.current = false;
        setSlots((prev) => {
          const next = { ...prev };
          data.events.forEach((e) => {
            next[e.slot] = applyEvent(next[e.slot], e);
          });
          return next;
        });
        data.events.forEach(noteVerdict);
        return;
      }
      data.events.forEach((e) => {
        (queues.current[e.slot] = queues.current[e.slot] || []).push(e);
      });
    } catch {
      // The next poll tries again.
    }
  }, [noteVerdict]);
  usePolling(load, 1000);

  // Play the waiting steps, each work place at its own pace.
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const ready = [];
      const passed = []; // verdicts of frames the view skipped: they still colour the filmstrip
      let jumped = 0;
      const pace = paceRef.current;
      Object.entries(queues.current).forEach(([slot, queue]) => {
        while (queue.length && (nextAt.current[slot] || 0) <= now) {
          if (pausedRef.current) break;
          if (pace.key !== "live" && queue[0].kind === "open") {
            // A frame is done and the next one starts. If the AI admin is already further,
            // jump to its newest frame, so the view stays readable and stays current.
            const newest = queue.map((e) => e.kind).lastIndexOf("open");
            if (newest > 0) {
              const dropped = queue.splice(0, newest);
              dropped.forEach((e) => e.kind === "verdict" && passed.push(e));
              jumped += dropped.filter((e) => e.kind === "open").length;
            }
          }
          const event = queue.shift();
          ready.push(event);
          const pause = pauseOf(event, queue.length, pace);
          nextAt.current[slot] = now + pause;
          if (pause > 0) break;
        }
      });
      if (jumped) setSkipped((n) => n + jumped);
      passed.forEach(noteVerdict);
      if (!ready.length) return;
      setSlots((prev) => {
        const next = { ...prev };
        ready.forEach((e) => {
          next[e.slot] = applyEvent(next[e.slot], e);
        });
        return next;
      });
      ready.forEach(noteVerdict);
    }, 100);
    return () => clearInterval(timer);
  }, [noteVerdict]);

  // The work places that did something in the last 20 seconds.
  const now = useNow(2000);
  const active = useMemo(
    () =>
      Object.entries(slots)
        .filter(([, s]) => s && s.image && now - s.updated < 20000)
        .map(([n]) => Number(n))
        .sort((a, b) => a - b),
    [slots, now],
  );

  // Follow a work place that is busy. A judge slot is more interesting than the fast lane.
  const followed = useMemo(() => {
    if (followSlot !== null && slots[followSlot]?.image) return followSlot;
    const judging = active.filter((n) => n > 0);
    if (judging.length) return judging[0];
    if (active.length) return active[0];
    const any = Object.keys(slots).map(Number).filter((n) => slots[n]?.image);
    return any.length ? any[any.length - 1] : null;
  }, [followSlot, slots, active]);

  const shownSlot = followed !== null ? slots[followed] : null;
  const shownImage = follow ? shownSlot?.image : pinned?.image;

  // A frame chosen by hand: load its decision, if it has one.
  const pinnedDecision = !follow && pinned?.decision ? pinned.decision : null;
  const pinnedDetail = pinnedDecision ? details[pinnedDecision] || null : null;
  useEffect(() => {
    if (!pinnedDecision) return undefined;
    let alive = true;
    aiAdminAPI
      .decision(pinnedDecision)
      .then(({ data }) => alive && setDetails((prev) => ({ ...prev, [pinnedDecision]: data })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pinnedDecision]);

  // The filmstrip: the frames around the shown one. Loaded again when the view leaves its middle.
  useEffect(() => {
    if (!shownImage) return;
    const index = strip.findIndex((f) => f.image === shownImage);
    const nearEdge = index < 3 || index > strip.length - 4;
    if (index >= 0 && !nearEdge) return;
    const wait = Math.max(0, 1200 - (Date.now() - lastStripFetch.current));
    const timer = setTimeout(() => {
      lastStripFetch.current = Date.now();
      aiAdminAPI
        .frames(shownImage, 10)
        .then(({ data }) => data.frames.length && setStrip(data.frames))
        .catch(() => {});
    }, wait);
    return () => clearTimeout(timer);
  }, [shownImage, strip]);

  const markers = useMemo(() => {
    const out = {};
    active.forEach((n) => {
      const image = slots[n]?.image;
      if (image) (out[image] = out[image] || []).push(n);
    });
    return out;
  }, [active, slots]);

  const idle = !active.length;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] gap-4">
      <style>{`@keyframes aiSlideIn { from { transform: translateX(24px); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
      <div className="min-w-0">
        {/* Who is where: one chip per work place, like the editors of a shared document. */}
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <button
            onClick={() => {
              setFollow(!follow);
              if (follow && shownSlot?.image) setPinned({ image: shownSlot.image, image_url: shownSlot.imageUrl });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
              follow
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
            title={follow ? "Your view moves with the AI admin" : "You browse by yourself"}
          >
            {follow ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {follow ? "Following" : "Follow"}
          </button>
          <button
            onClick={() => setPaused(!paused)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
              paused
                ? "bg-amber-500 text-white border-amber-500"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
            title={
              paused
                ? "The view stands still. The AI admin keeps working."
                : "Freeze the view to read it. The AI admin keeps working."
            }
          >
            {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            {paused ? "Continue" : "Pause view"}
          </button>
          <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden" role="group" aria-label="Pace of the view">
            {PACES.map((p) => (
              <button
                key={p.key}
                onClick={() => setPaceKey(p.key)}
                title={p.help}
                className={`px-2.5 py-1.5 text-sm font-medium transition-colors ${
                  paceKey === p.key ? "bg-slate-700 text-white" : "bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {active.map((n) => (
            <button
              key={n}
              onClick={() => {
                setFollowSlot(n);
                setFollow(true);
              }}
              className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-xs border transition-colors ${
                follow && followed === n
                  ? "bg-violet-600 text-white border-violet-600"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
              title={slots[n]?.facts?.filename}
            >
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-semibold">
                {n === 0 ? <Bot className="w-3 h-3" /> : n}
              </span>
              {n === 0 ? "Fast lane" : `AI ${n}`}
              {slots[n]?.verdict ? (
                <span className={`w-2 h-2 rounded-full ${verdictOf(slots[n].verdict.verdict).dot}`} />
              ) : (
                <Loader2 className="w-3 h-3 animate-spin" />
              )}
            </button>
          ))}
          {idle && (
            <span className="text-sm text-slate-500">
              {!workerAlive
                ? "The worker is not running."
                : judgeStatus !== "ready"
                  ? "The judge model is not on, so nothing is checked."
                  : "Nothing waits to be checked."}
            </span>
          )}
        </div>
        {paceKey !== "live" && !idle && (
          <p className="text-xs text-slate-500 mb-2">
            The AI admin works faster than a person can read, on several frames at the same time. This view
            shows one frame at a time and then jumps to the newest one
            {skipped ? ` (${skipped} frames not shown so far)` : ""}. Every decision is in the Decisions tab.
          </p>
        )}

        {/* The review screen: the frame with its boxes, and what the AI admin looks at. */}
        <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-900">
          {follow ? (
            <FrameView
              imageId={shownSlot?.image}
              imageUrl={shownSlot?.imageUrl}
              boxes={shownSlot?.facts?.boxes || []}
              focusBox={shownSlot?.focusBox}
              boxVerdicts={shownSlot?.boxVerdicts || {}}
              regions={shownSlot?.regions || []}
              className="min-h-[16rem]"
            />
          ) : (
            <FrameView
              imageId={pinned?.image}
              imageUrl={pinnedDetail?.image_url || pinned?.image_url}
              boxes={pinnedDetail?.boxes || []}
              className="min-h-[16rem]"
            />
          )}
          {follow && shownSlot?.image && (
            <div className="absolute top-2 left-2 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-violet-600 text-white text-xs font-medium shadow">
                <Bot className="w-3.5 h-3.5" />
                {followed === 0 ? "AI admin" : `AI admin ${followed}`}
              </span>
              <span className="px-2 py-1 rounded bg-black/60 text-white text-xs max-w-[50vw] truncate">
                {shownSlot.facts?.filename}
              </span>
            </div>
          )}
          {follow && shownSlot?.zoomBox && (
            <div
              className="absolute bottom-3 right-3 w-56 rounded-lg overflow-hidden border-2 border-blue-400 shadow-xl bg-black"
              style={{ animation: "aiSlideIn .25s ease-out" }}
            >
              <ZoomView
                imageId={shownSlot.image}
                imageUrl={shownSlot.imageUrl}
                box={shownSlot.zoomBox}
                className="w-full aspect-square"
              />
              <div className="px-2 py-1 text-[11px] text-white bg-blue-600">
                Zoom: {shownSlot.zoomBox.class_name}
              </div>
            </div>
          )}
          {follow && shownSlot?.neighbour && (
            <div
              key={shownSlot.neighbour.image}
              className="absolute bottom-3 right-3 w-72 rounded-lg overflow-hidden border-2 border-blue-400 shadow-xl bg-black"
              style={{ animation: "aiSlideIn .25s ease-out" }}
            >
              <FrameView
                imageId={shownSlot.neighbour.image}
                boxes={shownSlot.neighbour.boxes}
                small
              />
              <div className="px-2 py-1 text-[11px] text-white bg-blue-600 truncate">
                The {shownSlot.neighbour.direction} frame
              </div>
            </div>
          )}
          {follow && shownSlot?.verdict && (
            <div className="absolute bottom-3 left-3 max-w-[60%]" style={{ animation: "aiSlideIn .25s ease-out" }}>
              <VerdictBadge
                verdict={shownSlot.verdict.verdict}
                source={shownSlot.verdict.source}
                className="shadow text-sm px-3 py-1"
              />
            </div>
          )}
        </div>

        {/* Filmstrip: the frames around, with a marker on the frame each work place is on. */}
        <div className="mt-3 flex gap-2 overflow-x-auto pb-2">
          {strip.map((frame) => {
            const here = markers[frame.image] || [];
            const known = recent[frame.image] || (frame.verdict ? frame : null);
            const shown = frame.image === shownImage;
            return (
              <button
                key={frame.image}
                onClick={() => {
                  setFollow(false);
                  setPinned({
                    image: frame.image,
                    image_url: frame.image_url,
                    decision: recent[frame.image]?.decision || frame.decision,
                  });
                }}
                className={`relative flex-shrink-0 w-28 rounded-lg overflow-hidden border-2 transition-all ${
                  here.length ? "border-violet-500 ring-2 ring-violet-300" : shown ? "border-blue-500" : "border-transparent"
                }`}
                title={frame.filename}
              >
                <AuthImage
                  imageId={frame.image}
                  directUrl={frame.image_url}
                  alt={frame.filename}
                  className="w-28 h-16 object-cover"
                  loading="lazy"
                />
                {here.length > 0 && (
                  <span className="absolute top-0.5 left-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-semibold shadow">
                    <Bot className="w-3 h-3" />
                    {here.filter((n) => n > 0).join(", ") || "AI"}
                  </span>
                )}
                {known && (
                  <span
                    className={`absolute bottom-0.5 right-0.5 w-3 h-3 rounded-full border border-white ${
                      verdictOf(known.verdict, known.source).dot
                    }`}
                  />
                )}
                <span className="absolute bottom-0 left-0 px-1 text-[10px] text-white bg-black/60">
                  {frame.position}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* What it does, step by step. */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 self-start">
        <h3 className="font-semibold text-slate-800 mb-3">
          {follow ? "What the AI admin does" : "This frame"}
        </h3>
        {follow ? (
          <StepList slot={shownSlot} />
        ) : pinnedDetail ? (
          <div className="text-sm space-y-2">
            <div className="font-medium text-slate-800 break-all">{pinnedDetail.filename}</div>
            <VerdictBadge verdict={pinnedDetail.verdict} source={pinnedDetail.source} />
            {pinnedDetail.reason && <p className="text-slate-700">{pinnedDetail.reason}</p>}
            <button
              onClick={() => onOpenDecision && onOpenDecision(pinnedDetail.id)}
              className="text-blue-700 hover:underline text-sm"
            >
              Open the full trace
            </button>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            {pinned?.decision ? "Loading…" : "The AI admin has not decided this frame yet."}
          </p>
        )}
      </div>
    </div>
  );
}
