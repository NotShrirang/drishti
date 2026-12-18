import { useState } from "react";
import { Loader2 } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, Dialog, ErrorNote, INPUT } from "../training/parts";

// Put images back to how they were before the AI admin verified or flagged them.
// Choose a project, and if wanted one batch and a time range. It first counts, then reverts.
// "project" opens the dialog with that project chosen.
export default function RevertDialog({ projects, project, onClose, onDone }) {
  const [projectId, setProjectId] = useState(project ? String(project.id) : projects.length === 1 ? String(projects[0].id) : "");
  const [batch, setBatch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [count, setCount] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Any changed field makes the old count wrong, so it is asked again.
  const change = (setter) => (event) => {
    setter(event.target.value);
    setCount(null);
  };

  const run = async (dryRun) => {
    try {
      setBusy(true);
      setError("");
      const { data } = await aiAdminAPI.undo({
        project: projectId,
        batch: batch.trim() || undefined,
        from: from ? new Date(from).toISOString() : undefined,
        to: to ? new Date(to).toISOString() : undefined,
        dry_run: dryRun,
      });
      if (dryRun) {
        setCount(data.would_undo);
      } else {
        setResult(data);
        if (onDone) onDone();
      }
    } catch (e) {
      setError(apiErrorText(e, "The revert failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Revert AI changes"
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
            <button onClick={() => run(false)} disabled={busy || count === 0} className={BUTTON_DANGER}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Revert {count} image{count === 1 ? "" : "s"}
            </button>
          )}
        </>
      }
    >
      <div className="text-sm text-slate-600 space-y-3">
        <p>
          Every image the AI admin verified or flagged goes back to how it was before. Images that a person
          changed since are left alone. The AI admin does not check these images again unless their boxes
          change. It keeps working on other images, so set the project to Off or Shadow first if it should
          stop.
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
            <input
              value={batch}
              onChange={change(setBatch)}
              inputMode="numeric"
              placeholder="all"
              className={`${INPUT} mt-1`}
            />
          </label>
          <label>
            From (empty = the start)
            <input type="datetime-local" value={from} onChange={change(setFrom)} className={`${INPUT} mt-1`} />
          </label>
          <label>
            To (empty = now)
            <input type="datetime-local" value={to} onChange={change(setTo)} className={`${INPUT} mt-1`} />
          </label>
        </div>
        {count !== null && !result && (
          <p className="text-slate-800">
            {count === 0
              ? "The AI admin changed no image here. Shadow decisions change nothing, so there is nothing to revert for them."
              : `The AI admin changed ${count} image${count === 1 ? "" : "s"} here.`}
          </p>
        )}
        {result && (
          <p className="text-slate-800">
            Done. {result.undone} image{result.undone === 1 ? "" : "s"} put back
            {result.skipped ? `, ${result.skipped} skipped because a person changed them since` : ""}.
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  );
}
