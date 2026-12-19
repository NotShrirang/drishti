import { useState } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, Loader2, MessageSquareWarning } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { AITag } from "./parts";
import { BOX_COLOURS } from "./verdicts";

// The tags for the top bar of the annotation screen.
export function AIOverlayTags({ data }) {
  if (!data) return null;
  return (
    <>
      <AITag kind={data.tag} title={data.reason || ""} />
      <AITag kind={data.ai_status} />
    </>
  );
}

const DARK_INPUT =
  "w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-600 text-slate-100 text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-400";

// A small panel over the picture: what the AI admin says about the image and the chosen
// box. An annotator can raise a ticket here when they think the AI admin is wrong.
//   unsaved: the page has box edits that are not saved yet. The AI actions wait for the save.
//   onBoxesChanged: an accepted or reverted fix changed the boxes on the server.
export function AIOverlayPanel({ data, imageId, selectedId, visible, onToggle, onChanged, unsaved, onBoxesChanged }) {
  const [open, setOpen] = useState(true);
  const [target, setTarget] = useState(null); // what a new ticket is about: { box } or { fix }
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!data || (!data.decision && !data.tickets.length)) return null;
  const box = data.boxes.find((b) => b.id === selectedId) || null;
  const openTickets = data.tickets.filter((t) => t.status === "open");
  const decide = data.can_decide && data.decision;
  const fixable = data.boxes.filter((b) => b.fix && !b.ignored && !b.fixed);
  const missed = data.missed || [];
  const button = "px-2 py-1 rounded font-medium disabled:opacity-50";

  // Accept, ignore or take back a result. The same actions as on the AI Verification page.
  const act = async (body, boxesChange) => {
    try {
      setBusy(true);
      setError("");
      await aiAdminAPI.act(data.decision, body);
      if (boxesChange && onBoxesChanged) await onBoxesChanged();
      if (onChanged) onChanged();
    } catch (e) {
      setError(apiErrorText(e, "That did not work."));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    try {
      setBusy(true);
      setError("");
      await aiAdminAPI.raiseTicket({ image: imageId, ...target, reason });
      setTarget(null);
      setReason("");
      if (onChanged) onChanged();
    } catch (e) {
      setError(apiErrorText(e, "The ticket could not be sent."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute top-3 right-3 z-10 w-72 max-h-[70%] flex flex-col rounded-lg bg-slate-900/95 border border-sky-400/40 text-slate-200 text-xs shadow-xl">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="font-semibold text-sky-300 flex-1">AI Admin</span>
        <button onClick={onToggle} className="p-1 rounded hover:bg-white/10" title={visible ? "Hide the AI colours" : "Show the AI colours"}>
          {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
        <button onClick={() => setOpen(!open)} className="p-1 rounded hover:bg-white/10" title={open ? "Fold" : "Unfold"}>
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>
      {open && (
        <div className="px-3 pb-3 space-y-2 overflow-y-auto">
          {data.reason && <p className="text-slate-300">{data.reason}</p>}
          {data.decision && !data.current && (
            <p className="text-amber-300">The boxes changed after the AI admin checked this image, so its colours are not shown.</p>
          )}
          {data.current && (
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-slate-400">
              {[
                ["good", "correct"],
                ["wrong", "wrong"],
                ["unsure", "not sure"],
              ].map(([key, word]) => (
                <span key={key} className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: BOX_COLOURS[key] }} />
                  {word}
                </span>
              ))}
            </p>
          )}
          {box && (
            <div className="rounded border p-2 space-y-1" style={{ borderColor: BOX_COLOURS[box.state] || "#475569" }}>
              <p className="font-semibold text-slate-100">
                Box {box.number}: {box.class_name}
              </p>
              <p style={{ color: BOX_COLOURS[box.state] || "#cbd5e1" }}>
                {box.fixed ? `Fixed: was "${box.fixed.from}", now "${box.fixed.to}"` : box.verdict_text || "No result for this box"}
              </p>
              {box.suggested_class && !box.fixed && <p>Suggested class: {box.suggested_class}</p>}
              {box.note && <p className="text-slate-400">{box.note}</p>}
              {box.ignored && <p className="text-slate-400">You ignored this result.</p>}
              {decide && data.current && box.state === "wrong" && !box.fixed && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {box.fix && !box.ignored && (
                    <button
                      onClick={() => act({ action: "fix", box: box.id }, true)}
                      disabled={busy || unsaved}
                      className={`${button} bg-sky-500 text-white`}
                    >
                      {box.fix === "delete" ? "Delete this box" : `Change class to ${box.suggested_class}`}
                    </button>
                  )}
                  <button
                    onClick={() => act({ action: box.ignored ? "unignore" : "ignore", box: box.id })}
                    disabled={busy}
                    className={`${button} bg-white/10 hover:bg-white/20`}
                  >
                    {box.ignored ? "Undo ignore" : "Ignore, the box is fine"}
                  </button>
                </div>
              )}
              {data.can_ticket && (box.state === "wrong" || box.fixed) && (
                <button
                  onClick={() => setTarget(box.fixed ? { fix: box.fixed.id } : { box: box.id })}
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                >
                  <MessageSquareWarning className="w-3.5 h-3.5" />
                  The AI admin is wrong, raise a ticket
                </button>
              )}
            </div>
          )}
          {!box && data.current && data.boxes.length > 0 && <p className="text-slate-500">Click a box to see what the AI admin says about it.</p>}
          {missed.length > 0 && (
            <div>
              <p className="font-semibold text-slate-100">It thinks these are missing</p>
              <ul className="list-disc pl-4 mt-1 text-slate-300">
                {missed.map((m, i) => (
                  <li key={i}>
                    {m.class_name}
                    {m.where ? `: ${m.where}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {decide && data.current && (fixable.length > 0 || data.fixes.length > 0 || data.applied) && (
            <div className="flex flex-wrap gap-1.5">
              {fixable.length > 0 && (
                <button onClick={() => act({ action: "fix_all" }, true)} disabled={busy || unsaved} className={`${button} bg-sky-500 text-white`}>
                  {busy && <Loader2 className="inline w-3 h-3 animate-spin mr-1" />}
                  Apply {fixable.length} fix{fixable.length === 1 ? "" : "es"}
                </button>
              )}
              {(data.fixes.length > 0 || data.applied) && (
                <button onClick={() => act({ action: "revert" }, true)} disabled={busy || unsaved} className={`${button} bg-white/10 hover:bg-white/20`}>
                  Revert AI changes here
                </button>
              )}
            </div>
          )}
          {decide && unsaved && <p className="text-amber-300">Save your changes first. Then you can apply or take back fixes.</p>}
          {decide && <p className="text-slate-500">Verify or flag the image with the normal buttons at the top.</p>}
          {data.fixes.length > 0 && (
            <div>
              <p className="font-semibold text-slate-100">Fixed by AI Admin</p>
              <ul className="space-y-1 mt-1">
                {data.fixes.map((fix) => (
                  <li key={fix.id}>
                    {fix.kind === "delete" ? `Deleted a "${fix.from}" box.` : `Changed "${fix.from}" to "${fix.to}".`}
                    {fix.note ? ` ${fix.note}` : ""}
                    {decide && (
                      <button
                        onClick={() => act({ action: "revert_fix", fix: fix.id }, true)}
                        disabled={busy || unsaved}
                        className="ml-1 text-sky-300 hover:underline disabled:opacity-50"
                      >
                        Take back
                      </button>
                    )}
                    {data.can_ticket && (
                      <button onClick={() => setTarget({ fix: fix.id })} className="ml-1 text-sky-300 hover:underline">
                        Raise a ticket
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {target && (
            <div className="space-y-1.5">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder="Why is the AI admin wrong here?"
                className={DARK_INPUT}
              />
              <div className="flex gap-2">
                <button
                  onClick={send}
                  disabled={busy || !reason.trim()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500 text-white font-medium disabled:opacity-50"
                >
                  {busy && <Loader2 className="w-3 h-3 animate-spin" />}
                  Send ticket
                </button>
                <button onClick={() => setTarget(null)} className="px-2 py-1 rounded hover:bg-white/10">
                  Cancel
                </button>
              </div>
            </div>
          )}
          {error && <p className="text-red-300">{error}</p>}
          {data.tickets.map((ticket) => (
            <p key={ticket.id} className="rounded bg-white/5 px-2 py-1">
              <span className="font-semibold text-slate-100">
                Ticket{ticket.raised_by ? ` by ${ticket.raised_by}` : ""}:{" "}
                {ticket.status === "open" ? "open" : ticket.status === "annotator_right" ? "the annotator was right" : "the AI admin was right"}
              </span>
              <br />"{ticket.reason}"{ticket.note ? ` Answer: ${ticket.note}` : ""}
            </p>
          ))}
          {openTickets.length > 0 && data.can_ticket && <p className="text-slate-500">A data admin will look at your ticket.</p>}
        </div>
      )}
    </div>
  );
}
