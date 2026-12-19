import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Pause } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_SECONDARY, ConfirmDialog, ErrorNote, INPUT } from "../training/parts";
import { MODES } from "./verdicts";

const MODE_COLOUR = { off: "bg-slate-600", shadow: "bg-blue-600", live: "bg-green-600" };

// One project: its name, what the AI admin does there, and the three-way switch.
function ProjectRow({ project, onChanged }) {
  const [rules, setRules] = useState(project.rules || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [goLive, setGoLive] = useState(false);
  const [open, setOpen] = useState(false);

  const save = async (body) => {
    try {
      setBusy(true);
      setError("");
      await aiAdminAPI.updateProject(project.id, body);
      await onChanged();
    } catch (e) {
      setError(apiErrorText(e, "The change could not be saved."));
    } finally {
      setBusy(false);
      setGoLive(false);
    }
  };

  const pick = (mode) => {
    if (mode === project.mode) return;
    if (mode === "live") setGoLive(true);
    else save({ mode });
  };

  const mode = MODES.find((m) => m.value === project.mode) || MODES[0];

  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex-1 min-w-[10rem]">
          <div className="font-medium text-slate-800">{project.name}</div>
          <div className="text-sm text-slate-500">
            {mode.does}
            {project.mode !== "off" && project.waiting !== null ? ` ${project.waiting} images wait.` : ""}
          </div>
        </div>
        <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden" role="group" aria-label={`What the AI admin does in ${project.name}`}>
          {MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => pick(m.value)}
              disabled={busy}
              title={m.does}
              className={`px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                project.mode === m.value
                  ? `${MODE_COLOUR[m.value]} text-white`
                  : "bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
          aria-expanded={open}
        >
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          Labelling rules
        </button>
      </div>
      {project.paused && (
        <div className="mt-2 flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          <Pause className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1">{project.paused}</span>
          <button onClick={() => save({ resume: true })} disabled={busy} className={BUTTON_SECONDARY}>
            Resume
          </button>
        </div>
      )}
      {open && (
        <div className="mt-2">
          <label className="block text-sm text-slate-600">
            Tell the AI admin how this project is labelled. Plain text. You can leave it empty.
            <textarea
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              rows={3}
              placeholder={'For example: "Label every crack, also thin ones. Ignore road markings."'}
              className={`${INPUT} mt-1`}
            />
          </label>
          <button
            onClick={() => save({ rules })}
            disabled={busy || rules === (project.rules || "")}
            className={`${BUTTON_SECONDARY} mt-2`}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Save rules
          </button>
        </div>
      )}
      <ErrorNote className="mt-2">{error}</ErrorNote>
      {goLive && (
        <ConfirmDialog
          title={`Go live on ${project.name}?`}
          confirmLabel="Go live"
          onConfirm={() => save({ mode: "live" })}
          onClose={() => setGoLive(false)}
          busy={busy}
          danger={false}
        >
          The AI admin will verify and flag the annotated images of this project by itself. Annotators get its
          flags like flags from a person. Do a test run first and look at the results. You can revert its
          changes later with "Revert AI changes".
        </ConfirmDialog>
      )}
    </div>
  );
}

// Every detection project with its switch: off, test run or live.
export default function ProjectSettings({ projects, onChanged }) {
  if (!projects.length) {
    return <p className="text-sm text-slate-500">There is no detection project yet.</p>;
  }
  return (
    <div className="divide-y divide-slate-100">
      {projects.map((project) => (
        <ProjectRow key={project.id} project={project} onChanged={onChanged} />
      ))}
    </div>
  );
}
