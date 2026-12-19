import { useState } from "react";
import { Loader2 } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, Dialog, ErrorNote, INPUT } from "./parts";
import { fitnessOf, formatMetric, isClassify } from "./status";

// Puts the weights of a finished run on the Models page. A box model can then be used by
// batches for inference. A classifier is listed there, but is not offered for finding boxes.
export default function AddModelDialog({ run, onClose, onAdded }) {
  const fitness = fitnessOf(run);
  const score =
    run.validation?.overall?.[isClassify(run) ? "top1" : "map5095"] ?? run.best?.[fitness.key];
  const classes = (run.snapshot?.classes || []).map((c) => c.name);
  const [name, setName] = useState(run.job_name || "");
  const [version, setVersion] = useState(`run${run.number}`);
  const [description, setDescription] = useState(
    `Trained in "${run.job_name}", run ${run.number}.` +
      (typeof score === "number" ? ` ${isClassify(run) ? "Top-1 accuracy" : "mAP50-95"} ${formatMetric(score)}.` : ""),
  );
  const [weights, setWeights] = useState("best");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim() || !version.trim()) {
      setError("Give the model a name and a version.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await trainingAPI.registerRunModel(run.id, {
        name: name.trim(),
        version: version.trim(),
        description: description.trim(),
        weights,
      });
      onAdded(response.data);
    } catch (err) {
      setError(apiErrorText(err, "Could not add the model. Try again."));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Add this model to Models"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" form="add-model-form" disabled={busy} className={BUTTON_PRIMARY}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Add to Models
          </button>
        </>
      }
    >
      <form id="add-model-form" onSubmit={save} className="space-y-4">
        <p className="text-sm text-slate-600">
          {isClassify(run)
            ? "The weights are copied to the Models page, where you can download them. A classifier is not offered when you create a batch, because it does not find boxes."
            : "The weights are copied to the Models page. After that you can pick the model when you create a batch or add data."}{" "}
          The copy stays when this run is deleted.
        </p>
        <div>
          <label htmlFor="add-model-name" className="block text-sm font-medium text-slate-700 mb-1">
            Name
          </label>
          <input
            id="add-model-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            maxLength={255}
            autoFocus
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="add-model-version" className="block text-sm font-medium text-slate-700 mb-1">
            Version
          </label>
          <input
            id="add-model-version"
            value={version}
            onChange={(e) => {
              setVersion(e.target.value);
              setError("");
            }}
            maxLength={50}
            className={INPUT}
          />
          <p className="text-xs text-slate-500 mt-1">A name can have each version only once.</p>
        </div>
        <fieldset>
          <legend className="block text-sm font-medium text-slate-700 mb-1">Weights</legend>
          <div className="space-y-1">
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="add-model-weights"
                checked={weights === "best"}
                onChange={() => setWeights("best")}
                className="mt-1 accent-blue-600"
              />
              <span>
                Best epoch (best.pt)
                {typeof run.best?.epoch === "number" ? `, epoch ${run.best.epoch}` : ""}
              </span>
            </label>
            <label className={`flex items-start gap-2 text-sm ${run.can_resume ? "text-slate-700" : "text-slate-400"}`}>
              <input
                type="radio"
                name="add-model-weights"
                checked={weights === "last"}
                onChange={() => setWeights("last")}
                disabled={!run.can_resume}
                className="mt-1 accent-blue-600"
              />
              <span>Last epoch (last.pt)</span>
            </label>
          </div>
        </fieldset>
        <div>
          <label htmlFor="add-model-description" className="block text-sm font-medium text-slate-700 mb-1">
            Description
          </label>
          <textarea
            id="add-model-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className={INPUT}
          />
        </div>
        {classes.length > 0 && (
          <p className="text-xs text-slate-500">
            {classes.length} {classes.length === 1 ? "class" : "classes"}: {classes.slice(0, 12).join(", ")}
            {classes.length > 12 ? ` and ${classes.length - 12} more` : ""}.
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </form>
    </Dialog>
  );
}
