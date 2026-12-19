import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, ChevronRight, Eye, Flag, Loader2, Maximize2, Minimize2, Undo2, Wand2 } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { AnnotationCanvas } from "../../pages/Annotate";
import { formatDateTime } from "../training/status";
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, Dialog, ErrorNote, INPUT } from "../training/parts";
import { usePolling } from "../training/usePolling";
import { AITag, VerdictBadge } from "./parts";
import { BOX_COLOURS, BOX_STATE_WORDS, VERDICTS, canvasStyles, toCanvasBox, toolText } from "./verdicts";

const FILTERS = [
  { value: "", label: "All" },
  { value: "verified", label: "Verified" },
  { value: "flagged", label: "Flagged" },
  { value: "unsure,needs_human", label: "Recheck" },
];

// How long one image stays on screen while following the AI admin, in ms.
const PACES = [
  { value: 6000, label: "Slow" },
  { value: 2500, label: "Normal" },
];

const SMALL = "px-2.5 py-1.5 text-xs";

function countOf(counts, value) {
  if (!counts) return "";
  if (!value) return counts.total || 0;
  return value.split(",").reduce((sum, key) => sum + (counts[key] || 0), 0);
}

// Verify every image the AI admin called "verified", for a project or one batch.
function ApplyVerifiedDialog({ projects, project, onClose, onDone }) {
  const [projectId, setProjectId] = useState(project || (projects.length === 1 ? String(projects[0].id) : ""));
  const [batch, setBatch] = useState("");
  const [count, setCount] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = (setter) => (event) => {
    setter(event.target.value);
    setCount(null);
  };

  const run = async (dryRun) => {
    try {
      setBusy(true);
      setError("");
      const { data } = await aiAdminAPI.applyVerified({ project: projectId, batch: batch.trim() || undefined, dry_run: dryRun });
      if (dryRun) {
        setCount(data.images);
      } else {
        setResult(data);
        if (onDone) onDone();
      }
    } catch (e) {
      setError(apiErrorText(e, "The results could not be applied."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Apply all verified results"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={BUTTON_SECONDARY}>
            Close
          </button>
          {!result && count === null && (
            <button onClick={() => run(true)} disabled={busy || !projectId} className={BUTTON_PRIMARY}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Count
            </button>
          )}
          {!result && count !== null && (
            <button onClick={() => run(false)} disabled={busy || count === 0} className={BUTTON_PRIMARY}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Verify {count} image{count === 1 ? "" : "s"}
            </button>
          )}
        </>
      }
    >
      <div className="text-sm text-slate-600 space-y-3">
        <p>
          Every image the AI admin called verified in a test run gets verified, under the name AI Admin. Images
          that a person reviewed or changed since are left alone. You can take this back with "Revert AI changes".
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Project
            <select value={projectId} onChange={change(setProjectId)} className={`${INPUT} mt-1`}>
              <option value="">Choose a project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Batch id (empty = all batches)
            <input value={batch} onChange={change(setBatch)} inputMode="numeric" placeholder="all" className={`${INPUT} mt-1`} />
          </label>
        </div>
        {count !== null && !result && (
          <p className="text-slate-800">
            {count === 0 ? "There is no verified result to apply here." : `${count} image${count === 1 ? "" : "s"} will be verified.`}
          </p>
        )}
        {result && (
          <p className="text-slate-800">
            Done. {result.images} image{result.images === 1 ? "" : "s"} verified
            {result.skipped ? `, ${result.skipped} left alone because they changed` : ""}.
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  );
}

// One ticket of an annotator, with the two answers a data admin can give.
export function TicketCard({ ticket, onResolved, onOpen }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const resolve = async (annotatorRight) => {
    try {
      setBusy(true);
      setError("");
      await aiAdminAPI.resolveTicket(ticket.id, { annotator_right: annotatorRight, note });
      if (onResolved) onResolved();
    } catch (e) {
      setError(apiErrorText(e, "The ticket could not be closed."));
    } finally {
      setBusy(false);
    }
  };

  const open = ticket.status === "open";
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-sm bg-white">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-800">{ticket.raised_by}</span>
        <span className="text-xs text-slate-500">{formatDateTime(ticket.created_at)}</span>
        <span
          className={`ml-auto text-[11px] px-1.5 py-0.5 rounded ${
            open ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
          }`}
        >
          {open ? "open" : ticket.status === "annotator_right" ? "annotator was right" : "AI admin was right"}
        </span>
      </div>
      {onOpen && (
        <button onClick={onOpen} className="text-blue-700 hover:underline break-all text-left">
          {ticket.filename}
        </button>
      )}
      <p className="text-slate-600">
        {ticket.fix
          ? ticket.fix.kind === "delete"
            ? `About: the AI admin deleted a "${ticket.fix.from}" box.`
            : `About: the AI admin changed "${ticket.fix.from}" to "${ticket.fix.to}".`
          : ticket.box?.class_name
            ? `About: the "${ticket.box.class_name}" box.`
            : "About: the image."}
      </p>
      <p className="mt-1 text-slate-800 whitespace-pre-wrap break-words">"{ticket.reason}"</p>
      {!open && ticket.note && <p className="mt-1 text-slate-600">Answer: {ticket.note}</p>}
      {open && (
        <div className="mt-2 space-y-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="A note for the annotator (optional)"
            className={INPUT}
          />
          <div className="flex flex-wrap gap-2">
            <button onClick={() => resolve(true)} disabled={busy} className={`${BUTTON_PRIMARY} ${SMALL}`}>
              The annotator is right
            </button>
            <button onClick={() => resolve(false)} disabled={busy} className={`${BUTTON_SECONDARY} ${SMALL}`}>
              The AI admin is right
            </button>
          </div>
          <p className="text-xs text-slate-500">
            "The annotator is right" takes back what the AI admin did here: the fix of the box, or the flag.
          </p>
        </div>
      )}
      <ErrorNote className="mt-2">{error}</ErrorNote>
    </div>
  );
}

// The right pane: what the AI admin says about the image and the chosen box, and what you can do.
function InfoPanel({ detail, selectedBox, onSelectBox, act, busy, onChanged }) {
  const [flagText, setFlagText] = useState(null);
  const [showSteps, setShowSteps] = useState(false);
  const boxes = detail.box_states;
  const box = boxes.find((b) => b.id === selectedBox) || null;
  const fixable = boxes.filter((b) => b.fix && !b.ignored);
  const fixes = detail.fixes.filter((f) => !f.reverted);
  const applied = detail.applied && !detail.reverted;
  const openWrong = boxes.filter((b) => b.state === "wrong" && !b.ignored).length;

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4 text-sm">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <VerdictBadge verdict={detail.verdict} source={detail.source} />
          <AITag kind={detail.ai_tag} />
          {detail.ai_status && <AITag kind={detail.ai_status} />}
        </div>
        <p className="mt-2 text-slate-800">{detail.reason || "No reason given."}</p>
        <p className="mt-1 text-xs text-slate-500">
          {detail.mode === "live" ? "Live" : "Test run"}, {formatDateTime(detail.created_at)}
          {detail.annotator ? `. Annotated by ${detail.annotator}` : ""}
          {detail.applied_by && applied ? `. Accepted by ${detail.applied_by}` : ""}.
        </p>
        {!detail.current && (
          <p className="mt-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
            The boxes were changed after the AI admin checked this image, so its results per box do not fit any
            more. Use "Check again" for a new result.
          </p>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 p-3 space-y-2">
        <h3 className="font-semibold text-slate-800">This image</h3>
        {detail.can_decide ? (
          <>
            {fixable.length > 0 && (
              <button onClick={() => act({ action: "fix_all" })} disabled={busy} className={`${BUTTON_PRIMARY} w-full`}>
                <Wand2 className="w-4 h-4" />
                Apply {fixable.length} fix{fixable.length === 1 ? "" : "es"}
              </button>
            )}
            <button onClick={() => act({ action: "verify" })} disabled={busy || openWrong > 0} className={`${BUTTON_SECONDARY} w-full`}>
              <Check className="w-4 h-4" />
              Verify this image
            </button>
            {openWrong > 0 && (
              <p className="text-xs text-amber-700">
                {openWrong} box{openWrong === 1 ? " is" : "es are"} still marked wrong. Fix or ignore{" "}
                {openWrong === 1 ? "it" : "them"} first, or send the image to the annotator.
              </p>
            )}
            {flagText === null ? (
              <button onClick={() => setFlagText(detail.reason || "")} disabled={busy} className={`${BUTTON_SECONDARY} w-full`}>
                <Flag className="w-4 h-4" />
                Send to annotator
              </button>
            ) : (
              <div className="space-y-2">
                <textarea
                  value={flagText}
                  onChange={(e) => setFlagText(e.target.value)}
                  rows={3}
                  className={INPUT}
                  aria-label="What the annotator should fix"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => act({ action: "flag", reason: flagText }).then(() => setFlagText(null))}
                    disabled={busy}
                    className={`${BUTTON_PRIMARY} ${SMALL}`}
                  >
                    Flag and send
                  </button>
                  <button onClick={() => setFlagText(null)} className={`${BUTTON_SECONDARY} ${SMALL}`}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-slate-600">
            {applied
              ? "You accepted this result. The image was changed under the name AI Admin."
              : "A person already reviewed this image."}
          </p>
        )}
        {(applied || fixes.length > 0) && (
          <button onClick={() => act({ action: "revert" })} disabled={busy} className={`${BUTTON_DANGER} w-full`}>
            <Undo2 className="w-4 h-4" />
            Revert all AI changes on this image
          </button>
        )}
        <Link to={`/annotate/${detail.batch}/${detail.image}`} className="inline-block text-blue-700 hover:underline">
          Open in the annotation screen
        </Link>
      </div>

      {box && (
        <div className="rounded-lg border-2 p-3 space-y-2" style={{ borderColor: BOX_COLOURS[box.ignored ? "good" : box.state] || "#cbd5e1" }}>
          <h3 className="font-semibold text-slate-800">
            Box {box.number}: {box.class_name}
          </h3>
          <p className="font-medium" style={{ color: box.state === "unsure" ? "#a16207" : BOX_COLOURS[box.state] || "#475569" }}>
            {box.fixed ? `Fixed: was "${box.fixed.from}", now "${box.fixed.to}"` : box.verdict_text || "No result for this box"}
            {box.ignored ? " (ignored)" : ""}
          </p>
          {box.suggested_class && !box.fixed && <p className="text-slate-700">Suggested class: {box.suggested_class}</p>}
          {box.note && <p className="text-slate-600">{box.note}</p>}
          {box.verdict === "wrong_class" && !box.fix && !box.fixed && (
            <p className="text-xs text-slate-500">This batch has no class with that name, so there is no automatic fix.</p>
          )}
          {box.verdict === "bad_box" && (
            <p className="text-xs text-slate-500">A box in the wrong place has no automatic fix. Send the image to the annotator.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {box.fix && !box.ignored && detail.can_decide && (
              <button onClick={() => act({ action: "fix", box: box.id })} disabled={busy} className={`${BUTTON_PRIMARY} ${SMALL}`}>
                {box.fix === "delete" ? "Delete this box" : `Change class to ${box.suggested_class}`}
              </button>
            )}
            {box.state === "wrong" && (
              <button
                onClick={() => act({ action: box.ignored ? "unignore" : "ignore", box: box.id })}
                disabled={busy}
                className={`${BUTTON_SECONDARY} ${SMALL}`}
              >
                {box.ignored ? "Undo ignore" : "Ignore, the box is fine"}
              </button>
            )}
            {box.fixed && (
              <button onClick={() => act({ action: "revert_fix", fix: box.fixed.id })} disabled={busy} className={`${BUTTON_DANGER} ${SMALL}`}>
                Revert this fix
              </button>
            )}
          </div>
        </div>
      )}

      <div>
        <h3 className="font-semibold text-slate-800 mb-1">Boxes</h3>
        {boxes.length === 0 && <p className="text-slate-500">This image has no boxes.</p>}
        <ul className="space-y-1">
          {boxes.map((b) => (
            <li key={b.id}>
              <button
                onClick={() => onSelectBox(b.id === selectedBox ? null : b.id)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left border ${
                  b.id === selectedBox ? "border-slate-800 bg-slate-50" : "border-transparent hover:bg-slate-50"
                }`}
              >
                <span
                  className="w-3 h-3 rounded-sm flex-shrink-0 border border-black/20"
                  style={{ background: BOX_COLOURS[b.ignored ? "good" : b.state] || "#cbd5e1" }}
                />
                <span className="text-slate-800 truncate">
                  {b.number} {b.class_name}
                </span>
                <span className="ml-auto text-xs text-slate-500 whitespace-nowrap">
                  {b.fixed ? "fixed" : b.ignored ? "ignored" : BOX_STATE_WORDS[b.state] || ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {fixes.length > 0 && (
        <div>
          <h3 className="font-semibold text-slate-800 mb-1">Applied fixes</h3>
          <ul className="space-y-1">
            {fixes.map((fix) => (
              <li key={fix.id} className="flex items-center gap-2">
                <span className="text-slate-700 flex-1">
                  {fix.kind === "delete" ? `Deleted a "${fix.from}" box` : `"${fix.from}" changed to "${fix.to}"`}
                </span>
                <button onClick={() => act({ action: "revert_fix", fix: fix.id })} disabled={busy} className="text-red-700 hover:underline text-xs">
                  Revert
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {detail.missed.length > 0 && (
        <div>
          <h3 className="font-semibold text-slate-800 mb-1">Objects it thinks are missing</h3>
          <ul className="list-disc ml-4 text-slate-700">
            {detail.missed.map((m, i) => (
              <li key={i}>
                {m.class_name}
                {m.where ? `: ${m.where}` : ""}
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-1">It cannot draw these yet. Send the image to the annotator if it is right.</p>
        </div>
      )}

      {detail.tickets.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-slate-800">Tickets on this image</h3>
          {detail.tickets.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} onResolved={onChanged} />
          ))}
        </div>
      )}

      {((detail.trace || []).length > 0 || detail.checks?.judge?.summary) && (
        <div>
          <button onClick={() => setShowSteps(!showSteps)} className="inline-flex items-center gap-1 font-semibold text-slate-800">
            {showSteps ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            How it decided
          </button>
          {showSteps && (
            <div className="mt-1 text-slate-700 space-y-1">
              {detail.checks?.judge?.summary && <p>{detail.checks.judge.summary}</p>}
              <ol className="list-decimal ml-4 space-y-1">
                {(detail.trace || []).map((step, i) => (
                  <li key={i}>{toolText(step)}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// The results of the AI admin, in the layout of the review screen: the list of checked
// images on the left, the picture with its boxes in the middle, and what the AI admin says
// on the right. "openId" opens one decision from outside (a ticket).
export default function ReviewView({ projects, openId, onChanged }) {
  const [filters, setFilters] = useState({ project: "", verdict: "" });
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState(openId || null);
  const [detail, setDetail] = useState(null);
  const [selectedBox, setSelectedBox] = useState(null);
  const [follow, setFollow] = useState(!openId);
  const [pace, setPace] = useState(PACES[0].value);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const lastJump = useRef(0);
  const filterKey = `${filters.project}|${filters.verdict}`;

  // The newest results come in every few seconds and are put on top, so the list grows.
  const load = useCallback(async () => {
    try {
      const { data } = await aiAdminAPI.decisions({ project: filters.project || undefined, verdict: filters.verdict || undefined, page: 1 });
      setRows((old) => {
        const fresh = new Map(data.results.map((r) => [r.id, r]));
        const kept = old.filter((r) => !fresh.has(r.id) && r.id < (data.results[data.results.length - 1]?.id ?? Infinity));
        return [...data.results, ...kept];
      });
      setCounts(data.counts || null);
      setHasMore((old) => (page === 1 ? data.has_more : old));
      setLoaded(true);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The results could not be loaded."));
    }
  }, [filters, page]);
  usePolling(load, 3000, true, filterKey);

  useEffect(() => {
    setRows([]);
    setPage(1);
    setLoaded(false);
  }, [filterKey]);

  const loadOlder = async () => {
    try {
      const next = page + 1;
      const { data } = await aiAdminAPI.decisions({ project: filters.project || undefined, verdict: filters.verdict || undefined, page: next });
      setRows((old) => {
        const have = new Set(old.map((r) => r.id));
        return [...old, ...data.results.filter((r) => !have.has(r.id))];
      });
      setPage(next);
      setHasMore(data.has_more);
    } catch (e) {
      setError(apiErrorText(e, "Older results could not be loaded."));
    }
  };

  // Following: jump to the newest image, but leave each one on screen long enough to read.
  const newest = rows[0]?.id;
  useEffect(() => {
    if (!newest) return;
    if (selected === null) {
      setSelected(newest);
      lastJump.current = Date.now();
    } else if (follow && newest !== selected && Date.now() - lastJump.current >= pace) {
      setSelected(newest);
      lastJump.current = Date.now();
    }
  }, [newest, follow, pace, selected, rows]);

  useEffect(() => {
    if (openId) {
      setSelected(openId);
      setFollow(false);
    }
  }, [openId]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return undefined;
    }
    let alive = true;
    setSelectedBox(null);
    aiAdminAPI
      .decision(selected)
      .then(({ data }) => alive && setDetail(data))
      .catch((e) => {
        if (!alive) return;
        // The result is gone, for example after "Check again". Go back to the newest one.
        setDetail(null);
        setSelected(null);
        setError(apiErrorText(e, "This result could not be loaded."));
      });
    return () => {
      alive = false;
    };
  }, [selected]);

  const reloadDetail = async () => {
    if (!selected) return;
    const { data } = await aiAdminAPI.decision(selected);
    setDetail(data);
    load();
    if (onChanged) onChanged();
  };

  const act = async (body) => {
    try {
      setBusy(true);
      setError("");
      const { data } = await aiAdminAPI.act(selected, body);
      setDetail(data);
      if (!data.box_states.some((b) => b.id === selectedBox)) setSelectedBox(null);
      load();
      if (onChanged) onChanged();
    } catch (e) {
      setError(apiErrorText(e, "That did not work."));
    } finally {
      setBusy(false);
    }
  };

  const choose = (id) => {
    setFollow(false);
    setSelected(id);
  };

  const canvas = useMemo(() => {
    if (!detail || detail.id !== selected) return null;
    const styles = canvasStyles(detail.box_states, detail.fixes);
    return {
      image: { id: detail.image, image_url: detail.image_url, filename: detail.filename },
      annotations: detail.box_states.map(toCanvasBox),
      ...styles,
    };
  }, [detail, selected]);

  const index = rows.findIndex((r) => r.id === selected);
  const step = (by) => {
    const next = rows[index + by];
    if (next) choose(next.id);
  };

  return (
    <div className={full ? "fixed inset-0 z-40 bg-slate-100 p-3 flex flex-col" : "flex flex-col h-[calc(100dvh-3rem)] min-h-[34rem]"}>
      <ErrorNote className="mb-2">{error}</ErrorNote>
      <div className="flex-1 min-h-0 grid grid-cols-[16rem_minmax(0,1fr)_20rem] gap-3">
        {/* Left: the checked images, newest first */}
        <div className="flex flex-col min-h-0 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-2 border-b border-slate-200 space-y-2">
            <div className="grid grid-cols-2 gap-1">
              {FILTERS.map((f) => {
                const on = filters.verdict === f.value;
                const look = f.value ? VERDICTS[f.value.split(",")[0]] : null;
                return (
                  <button
                    key={f.value}
                    onClick={() => setFilters({ ...filters, verdict: f.value })}
                    aria-pressed={on}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border ${
                      on ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {look && <span className={`w-2 h-2 rounded-full ${look.dot}`} />}
                    {f.label}
                    <span className={`ml-auto ${on ? "text-slate-300" : "text-slate-500"}`}>{countOf(counts, f.value)}</span>
                  </button>
                );
              })}
            </div>
            {projects.length > 1 && (
              <select
                value={filters.project}
                onChange={(e) => setFilters({ ...filters, project: e.target.value })}
                className={`${INPUT} py-1.5`}
                aria-label="Project"
              >
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-1">
              <button
                onClick={() => setFollow(!follow)}
                aria-pressed={follow}
                title="Jump to the newest image as the AI admin works"
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border ${
                  follow ? "bg-violet-600 text-white border-violet-600" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {follow ? "Following" : "Follow"}
              </button>
              {follow &&
                PACES.map((p) => (
                  <button
                    key={p.value}
                    onClick={() => setPace(p.value)}
                    aria-pressed={pace === p.value}
                    className={`px-2 py-1.5 rounded-lg text-xs border ${
                      pace === p.value ? "bg-slate-200 border-slate-300 text-slate-900" : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
            </div>
            <button onClick={() => setApplying(true)} className={`${BUTTON_SECONDARY} ${SMALL} w-full`}>
              <Check className="w-3.5 h-3.5" />
              Apply all verified
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loaded && rows.length === 0 && (
              <p className="p-4 text-sm text-slate-500">
                {counts?.total ? "No image has this result." : "Nothing checked yet. Turn the judge on and set a project to Test run."}
              </p>
            )}
            {rows.map((row) => {
              const look = VERDICTS[row.verdict] || VERDICTS.failed;
              return (
                <button
                  key={row.id}
                  onClick={() => choose(row.id)}
                  className={`w-full text-left px-3 py-2 border-b border-slate-100 flex items-start gap-2 ${
                    row.id === selected ? "bg-blue-50" : "hover:bg-slate-50"
                  }`}
                >
                  <span className={`mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${look.dot}`} title={look.label} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-slate-800 truncate">{row.filename}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {look.label}
                      {row.applied && !row.reverted ? ", applied" : ""}
                      {row.ai_status ? `, ${row.ai_status}` : ""}
                    </span>
                  </span>
                </button>
              );
            })}
            {hasMore && (
              <button onClick={loadOlder} className="w-full py-2 text-sm text-blue-700 hover:underline">
                Load older
              </button>
            )}
          </div>
        </div>

        {/* Middle: the picture, on the same canvas the annotators use */}
        <div className="flex flex-col min-h-0 rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-900 text-slate-200 text-sm">
            <button onClick={() => step(-1)} disabled={index <= 0} className="px-2 py-1 rounded hover:bg-white/10 disabled:opacity-30">
              Newer
            </button>
            <button onClick={() => step(1)} disabled={index < 0 || index >= rows.length - 1} className="px-2 py-1 rounded hover:bg-white/10 disabled:opacity-30">
              Older
            </button>
            <span className="truncate flex-1 text-center">{detail?.filename || ""}</span>
            <span className="hidden xl:flex items-center gap-3 text-xs text-slate-400">
              {Object.keys(BOX_COLOURS).map((key) => (
                <span key={key} className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: BOX_COLOURS[key] }} />
                  {BOX_STATE_WORDS[key]}
                </span>
              ))}
            </span>
            <button onClick={() => setFull(!full)} className="px-2 py-1 rounded hover:bg-white/10" title={full ? "Leave full screen" : "Full screen"}>
              {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex-1 min-h-0 relative">
            {canvas ? (
              <AnnotationCanvas
                key={canvas.image.id}
                image={canvas.image}
                annotations={canvas.annotations}
                showLabels
                selectedId={selectedBox}
                onSelect={setSelectedBox}
                onBoxCreated={() => {}}
                onBoxUpdated={() => {}}
                readOnly
                boxStyles={canvas.boxStyles}
                ghosts={canvas.ghosts}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">
                {selected ? <Loader2 className="w-6 h-6 animate-spin" /> : "Choose an image on the left"}
              </div>
            )}
          </div>
        </div>

        {/* Right: what the AI admin says, and what you can do about it */}
        <div className="min-h-0 bg-white rounded-xl border border-slate-200 overflow-hidden">
          {detail && detail.id === selected ? (
            <InfoPanel
              key={detail.id}
              detail={detail}
              selectedBox={selectedBox}
              onSelectBox={setSelectedBox}
              act={act}
              busy={busy}
              onChanged={reloadDetail}
            />
          ) : (
            <p className="p-4 text-sm text-slate-500">Click an image, then click a box to see what the AI admin thinks of it.</p>
          )}
        </div>
      </div>
      {applying && (
        <ApplyVerifiedDialog
          projects={projects}
          project={filters.project}
          onClose={() => setApplying(false)}
          onDone={() => {
            load();
            reloadDetail();
          }}
        />
      )}
    </div>
  );
}
