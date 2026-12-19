import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Undo2 } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_SECONDARY, CARD, Dialog, ErrorNote, INPUT, Spinner } from "../training/parts";
import { formatDateTime } from "../training/status";
import { usePolling } from "../training/usePolling";
import FrameView from "./FrameView";
import { VerdictBadge } from "./parts";
import { SOURCE_LABELS, VERDICTS, toolText } from "./verdicts";

const VERDICT_FILTERS = [
  { value: "", label: "All", help: "Every image it checked" },
  { value: "verified", label: "Verified", help: "It found nothing wrong" },
  { value: "flagged", label: "Flagged", help: "It found a mistake" },
  { value: "unsure", label: "Recheck", help: "It is not sure" },
  { value: "needs_human", label: "Needs a human", help: "Flagged twice, still wrong" },
];

// One decision with everything behind it: the checks, and each step of the judge model.
export function DecisionDialog({ id, onClose, onReverted }) {
  const [decision, setDecision] = useState(null);
  const [error, setError] = useState("");
  const [reverting, setReverting] = useState(false);
  const [revertNote, setRevertNote] = useState("");

  // Put this one image back to how it was before the AI admin decided.
  const revert = async () => {
    try {
      setReverting(true);
      setError("");
      const { data } = await aiAdminAPI.undo({ decision: id });
      setRevertNote(
        data.undone
          ? "Reverted. The image is back to how it was."
          : "Not reverted: a person changed this image after the AI admin did. It is left as it is.",
      );
      const fresh = await aiAdminAPI.decision(id);
      setDecision(fresh.data);
      if (onReverted) onReverted();
    } catch (e) {
      setError(apiErrorText(e, "The revert failed."));
    } finally {
      setReverting(false);
    }
  };

  useEffect(() => {
    let alive = true;
    aiAdminAPI
      .decision(id)
      .then(({ data }) => alive && setDecision(data))
      .catch((e) => alive && setError(apiErrorText(e, "The decision could not be loaded.")));
    return () => {
      alive = false;
    };
  }, [id]);

  const boxVerdicts = {};
  (decision?.checks?.judge?.boxes || []).forEach((b) => {
    boxVerdicts[b.box_id] = b.verdict;
  });
  (decision?.checks?.rules || []).forEach((issue) => {
    if (issue.box) boxVerdicts[issue.box] = "bad_box";
  });
  const doubts = decision?.checks?.tracks || [];
  const audit = decision?.checks?.audit;

  return (
    <Dialog title={decision ? decision.filename : "Decision"} onClose={onClose} full>
      <ErrorNote>{error}</ErrorNote>
      {!decision && !error && <Spinner />}
      {decision && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-5">
          <div>
            <FrameView
              imageId={decision.image}
              imageUrl={decision.image_url}
              boxes={decision.boxes}
              boxVerdicts={decision.boxes_changed ? {} : boxVerdicts}
              regions={doubts.filter((d) => !d.box && d.region).map((d) => d.region)}
              className="rounded-lg overflow-hidden"
              tall
            />
            {decision.boxes_changed && (
              <p className="mt-2 text-xs text-amber-700">
                The boxes were changed after this decision. The picture shows the boxes of now.
              </p>
            )}
            <Link
              to={`/annotate/${decision.batch}/${decision.image}`}
              className="inline-block mt-2 text-sm text-blue-700 hover:underline"
            >
              Open in the review screen
            </Link>
          </div>
          <div className="text-sm space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={decision.verdict} source={decision.source} />
              <span className="text-xs text-slate-500">
                {decision.mode === "live"
                  ? decision.reverted
                    ? "live, reverted"
                    : decision.applied
                      ? "live, applied"
                      : "live, not applied"
                  : "test run, the image was not changed"}
              </span>
            </div>
            {decision.reason && <p className="text-slate-800">{decision.reason}</p>}
            {decision.mode === "live" && decision.applied && !decision.reverted && (
              <div>
                <button onClick={revert} disabled={reverting} className={BUTTON_SECONDARY}>
                  {reverting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
                  Revert this change
                </button>
                <p className="mt-1 text-xs text-slate-500">
                  The image goes back to how it was before the AI admin decided. The AI admin does not check
                  it again unless its boxes change.
                </p>
              </div>
            )}
            {revertNote && <p className="text-slate-700">{revertNote}</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-600">
              <dt>Decided by</dt>
              <dd>{SOURCE_LABELS[decision.source]}</dd>
              <dt>When</dt>
              <dd>{formatDateTime(decision.created_at)}</dd>
              <dt>Batch</dt>
              <dd className="truncate">{decision.batch_name}</dd>
              {decision.key_frame_name && (
                <>
                  <dt>Copied from</dt>
                  <dd className="break-all">{decision.key_frame_name}</dd>
                </>
              )}
              {decision.round > 0 && (
                <>
                  <dt>Flagged before</dt>
                  <dd>{decision.round} time{decision.round === 1 ? "" : "s"}</dd>
                </>
              )}
              {decision.seconds > 0 && (
                <>
                  <dt>Judge time</dt>
                  <dd>{decision.seconds} s</dd>
                </>
              )}
            </dl>
            {decision.audit && (
              <p
                className={`px-3 py-2 rounded-lg border ${
                  decision.audit_agrees === false
                    ? "bg-red-50 border-red-200 text-red-800"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                Audit: the judge also checked this copied frame.{" "}
                {decision.audit_agrees === false
                  ? `It disagrees: ${audit?.reason || audit?.verdict || ""}`
                  : decision.audit_agrees
                    ? "It agrees with the copy."
                    : "It gave no clear verdict."}
              </p>
            )}
            {(decision.checks?.rules || []).length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-800">Rule checks</h4>
                <ul className="list-disc ml-4 text-slate-700">
                  {decision.checks.rules.map((issue, i) => (
                    <li key={i}>{issue.text}</li>
                  ))}
                </ul>
              </div>
            )}
            {doubts.length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-800">Doubts from the neighbouring frames</h4>
                <ul className="list-disc ml-4 text-slate-700">
                  {doubts.map((issue, i) => (
                    <li key={i}>{issue.text}</li>
                  ))}
                </ul>
              </div>
            )}
            {(decision.trace || []).length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-800">Steps of the judge model</h4>
                <ol className="list-decimal ml-4 space-y-1 text-slate-700">
                  {decision.trace.map((step, i) => (
                    <li key={i}>
                      {toolText(step)}
                      {step.text && (
                        <div className="text-xs text-slate-500 whitespace-pre-wrap break-words">{step.text}</div>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {decision.checks?.judge?.summary && (
              <p className="text-slate-600">
                <span className="font-semibold text-slate-800">The judge says: </span>
                {decision.checks.judge.summary}
              </p>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// The feed of decisions, newest first, with filters.
export default function Decisions({ projects, onOpen }) {
  const [filters, setFilters] = useState({ project: "", batch: "", verdict: "", mode: "" });
  const [rows, setRows] = useState(null);
  const [counts, setCounts] = useState(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBusy(true);
      const params = { page };
      Object.entries(filters).forEach(([key, value]) => {
        if (value) params[key] = value;
      });
      const { data } = await aiAdminAPI.decisions(params);
      setRows(data.results);
      setCounts(data.counts || null);
      setHasMore(data.has_more);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The decisions could not be loaded."));
    } finally {
      setBusy(false);
    }
  }, [filters, page]);
  // The first page is the running feed: it refreshes by itself.
  usePolling(load, 3000, page === 1, JSON.stringify(filters) + page);

  const change = (key) => (event) => {
    setFilters((f) => ({ ...f, [key]: event.target.value }));
    setPage(1);
  };

  return (
    <div>
      {/* The four answers the AI admin can give, as big buttons with their counts. */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 mb-3">
        {VERDICT_FILTERS.map((v) => {
          const on = filters.verdict === v.value;
          const look = v.value ? VERDICTS[v.value] : null;
          return (
            <button
              key={v.value}
              onClick={() => change("verdict")({ target: { value: v.value } })}
              aria-pressed={on}
              title={v.help}
              className={`text-left rounded-xl border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                on ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-800"
              }`}
            >
              <div className="flex items-center gap-1.5 text-sm font-medium">
                {look && <span className={`w-2 h-2 rounded-full ${look.dot}`} />}
                {v.label}
              </div>
              <div className="text-xl font-bold leading-tight">
                {counts ? (v.value ? counts[v.value] || 0 : counts.total || 0) : "–"}
              </div>
              <div className={`text-xs ${on ? "text-slate-300" : "text-slate-500"}`}>{v.help}</div>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        {projects.length > 1 && (
          <label className="text-sm text-slate-600">
            Project
            <select value={filters.project} onChange={change("project")} className={`${INPUT} mt-1 min-w-[10rem]`}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {more && (
          <>
            <label className="text-sm text-slate-600">
              Batch id
              <input
                value={filters.batch}
                onChange={change("batch")}
                inputMode="numeric"
                placeholder="any"
                className={`${INPUT} mt-1 w-24`}
              />
            </label>
            <label className="text-sm text-slate-600">
              From
              <select value={filters.mode} onChange={change("mode")} className={`${INPUT} mt-1`}>
                <option value="">Test runs and live</option>
                <option value="shadow">Test runs only</option>
                <option value="live">Live only</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-600 pb-2">
              <input
                type="checkbox"
                checked={filters.verdict === "similar"}
                onChange={(e) => change("verdict")({ target: { value: e.target.checked ? "similar" : "" } })}
              />
              Only verdicts copied from a similar frame
            </label>
          </>
        )}
        <button onClick={() => setMore(!more)} className="text-sm text-blue-700 hover:underline pb-2">
          {more ? "Fewer filters" : "More filters"}
        </button>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400 mb-2.5" />}
        <span className="text-sm text-slate-500 pb-2 ml-auto">Click a row to see why the AI admin decided that.</span>
      </div>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-slate-500`}>
          {counts && counts.total
            ? "No image has this result."
            : "Nothing checked yet. Turn the judge on and set a project to Test run."}
        </div>
      ) : (
        <div className={`${CARD} divide-y divide-slate-100`}>
          {rows.map((row) => (
            <button
              key={row.id}
              onClick={() => onOpen(row.id)}
              className="w-full text-left px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50"
            >
              <VerdictBadge verdict={row.verdict} source={row.source} />
              <span className="text-sm font-medium text-slate-800 break-all">{row.filename}</span>
              <span className="text-xs text-slate-500">{row.batch_name}</span>
              {row.mode === "shadow" && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">test run</span>
              )}
              {row.reverted && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">reverted</span>
              )}
              {row.audit_agrees === false && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-100 text-red-700">audit disagrees</span>
              )}
              <span className="text-sm text-slate-600 flex-1 min-w-[12rem] line-clamp-1">{row.reason}</span>
              <span className="text-xs text-slate-400 whitespace-nowrap">{formatDateTime(row.created_at)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-end gap-2 mt-3">
        <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className={BUTTON_SECONDARY}>
          Newer
        </button>
        <span className="text-sm text-slate-500">Page {page}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={!hasMore} className={BUTTON_SECONDARY}>
          Older
        </button>
      </div>
    </div>
  );
}
