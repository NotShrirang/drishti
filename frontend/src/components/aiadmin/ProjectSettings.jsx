import { useState } from "react";
import { Loader2, Pause, Undo2 } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_SECONDARY, CARD, ConfirmDialog, ErrorNote, INPUT } from "../training/parts";
import RevertDialog from "./RevertDialog";

const MODES = [
  { value: "off", label: "Off", help: "The AI admin does not look at this project." },
  { value: "shadow", label: "Shadow", help: "It decides, but changes no image. Use this to compare it with people." },
  { value: "live", label: "Live", help: "It verifies and flags images by itself." },
];

function ProjectCard({ project, projects, onChanged }) {
  const [rules, setRules] = useState(project.rules || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [goLive, setGoLive] = useState(false);
  const [undoing, setUndoing] = useState(false);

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

  return (
    <div className={`${CARD} p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold text-slate-800 flex-1 min-w-[8rem]">{project.name}</h3>
        {project.waiting !== null && (
          <span className="text-sm text-slate-500">
            {project.waiting} waiting
            {project.total ? `, ${project.total} decided` : ""}
            {project.needs_human ? `, ${project.needs_human} need a human` : ""}
          </span>
        )}
        <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden" role="group">
          {MODES.map((mode) => (
            <button
              key={mode.value}
              onClick={() => pick(mode.value)}
              disabled={busy}
              title={mode.help}
              className={`px-3 py-1.5 text-sm font-medium transition-colors ${
                project.mode === mode.value
                  ? mode.value === "live"
                    ? "bg-green-600 text-white"
                    : mode.value === "shadow"
                      ? "bg-blue-600 text-white"
                      : "bg-slate-600 text-white"
                  : "bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setUndoing(true)}
          className={BUTTON_SECONDARY}
          title="Put images back to how they were before the AI admin changed them"
        >
          <Undo2 className="w-4 h-4" />
          Revert AI changes
        </button>
      </div>
      {project.paused && (
        <div className="mt-3 flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          <Pause className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1">{project.paused}</span>
          <button onClick={() => save({ resume: true })} disabled={busy} className={BUTTON_SECONDARY}>
            Resume
          </button>
        </div>
      )}
      <label className="block mt-3 text-sm text-slate-600">
        Labelling rules for the AI admin (plain text, optional)
        <textarea
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          rows={3}
          placeholder={'For example: "Label every vehicle, also parked ones. A van is a car. Ignore objects smaller than 20 pixels."'}
          className={`${INPUT} mt-1`}
        />
      </label>
      <div className="flex items-center gap-3 mt-2">
        <button
          onClick={() => save({ rules })}
          disabled={busy || rules === (project.rules || "")}
          className={BUTTON_SECONDARY}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Save rules
        </button>
        <ErrorNote>{error}</ErrorNote>
      </div>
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
          flags like flags from a person. Check the Compare tab first: in shadow mode it shows how often the AI
          admin agrees with your reviewers. You can revert its changes later.
        </ConfirmDialog>
      )}
      {undoing && (
        <RevertDialog projects={projects} project={project} onClose={() => setUndoing(false)} onDone={onChanged} />
      )}
    </div>
  );
}

// The per-project switch (off, shadow, live), the labelling rules, and revert.
export default function ProjectSettings({ projects, onChanged }) {
  if (!projects.length) {
    return <div className={`${CARD} p-8 text-center text-slate-500`}>There is no detection project yet.</div>;
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        The AI admin checks detection projects only for now. Start a project in Shadow, look at the Compare
        tab, and go Live when the numbers are good enough.
      </p>
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} projects={projects} onChanged={onChanged} />
      ))}
    </div>
  );
}
