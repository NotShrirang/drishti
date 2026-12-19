import { useState } from "react";
import { Loader2 } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, Dialog, ErrorNote, INPUT } from "../training/parts";

// Make the AI admin check the images of a project, or of one batch, again.
// It first counts, then starts. Its old results for these images are removed.
export default function RecheckDialog({ projects, onClose, onDone }) {
  const [projectId, setProjectId] = useState(projects.length === 1 ? String(projects[0].id) : "");
  const [batch, setBatch] = useState("");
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
      const { data } = await aiAdminAPI.recheck({
        project: projectId,
        batch: batch.trim() || undefined,
        dry_run: dryRun,
      });
      if (dryRun) {
        setCount(data.images);
      } else {
        setResult(data);
        if (onDone) onDone();
      }
    } catch (e) {
      setError(apiErrorText(e, "The images could not be queued again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Check images again"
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
              Check {count} image{count === 1 ? "" : "s"} again
            </button>
          )}
        </>
      }
    >
      <div className="text-sm text-slate-600 space-y-3">
        <p>
          The AI admin forgets its results for these images and checks them again from the start. Its old
          results are removed from the list. If it verified or flagged images while live, those images are
          put back first. Images that a person reviewed are left alone.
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
        </div>
        {count !== null && !result && (
          <p className="text-slate-800">
            {count === 0
              ? "The AI admin has no result here that can be checked again."
              : `${count} image${count === 1 ? "" : "s"} will be checked again.`}
          </p>
        )}
        {result && (
          <p className="text-slate-800">
            Done. {result.images} image{result.images === 1 ? "" : "s"} wait to be checked again
            {result.skipped ? `. ${result.skipped} left alone because a person changed them` : ""}.{" "}
            {result.mode === "off"
              ? 'The AI admin is Off here. Set the batch to "Test run" or "Live" to start.'
              : "The AI admin starts by itself when the judge model is on."}
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  );
}
