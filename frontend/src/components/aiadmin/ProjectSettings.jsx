import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Pause } from "lucide-react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_SECONDARY, ConfirmDialog, ErrorNote, INPUT } from "../training/parts";
import { MODES } from "./verdicts";

const MODE_COLOUR = { off: "bg-slate-600", shadow: "bg-blue-600", live: "bg-green-600" };
// The judge reads this many characters of the rules. The server saves no more.
const RULES_MAX = 3000;

// The three-way switch: Off, Test run, Live. "value" can be "mixed": then no button is lit.
function ModeSwitch({ value, onPick, busy, label, small }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden flex-shrink-0" role="group" aria-label={label}>
      {MODES.map((m) => (
        <button
          key={m.value}
          onClick={() => onPick(m.value)}
          disabled={busy}
          title={m.does}
          className={`${small ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"} font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
            value === m.value ? `${MODE_COLOUR[m.value]} text-white` : "bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

// The text box for labelling rules, with its save button.
function RulesBox({ saved, hint, placeholder, onSave, busy }) {
  const [rules, setRules] = useState(saved || "");
  return (
    <div className="mt-2">
      <label className="block text-sm text-slate-600">
        {hint}
        <textarea
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          rows={6}
          maxLength={RULES_MAX}
          placeholder={placeholder}
          className={`${INPUT} mt-1 font-mono text-xs`}
        />
      </label>
      <div className="flex items-center gap-3 mt-2">
        <button onClick={() => onSave(rules)} disabled={busy || rules === (saved || "")} className={BUTTON_SECONDARY}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Save rules
        </button>
        <span className="text-xs text-slate-500">
          {rules.length} of {RULES_MAX} characters
        </span>
      </div>
    </div>
  );
}

// Saving with a busy flag and an error text. "send" does the request.
function useSave(onChanged) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (send) => {
    try {
      setBusy(true);
      setError("");
      await send();
      await onChanged();
    } catch (e) {
      setError(apiErrorText(e, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, save };
}

function GoLiveDialog({ name, whole, busy, onConfirm, onClose }) {
  return (
    <ConfirmDialog title={`Go live on ${name}?`} confirmLabel="Go live" onConfirm={onConfirm} onClose={onClose} busy={busy} danger={false}>
      The AI admin will verify and flag the annotated images of {whole ? "every batch of this project" : "this batch"} by
      itself. Annotators get its flags like flags from a person. Do a test run first and look at the results. You
      can revert its changes later with "Revert AI changes".
    </ConfirmDialog>
  );
}

// One batch: its switch and its own labelling rules.
function BatchRow({ batch, projectHasRules, onChanged }) {
  const { busy, error, save } = useSave(onChanged);
  const [goLive, setGoLive] = useState(false);
  const [open, setOpen] = useState(false);
  const send = (body) => save(() => aiAdminAPI.updateBatch(batch.id, body));

  const pick = (mode) => {
    if (mode === batch.mode) return;
    if (mode === "live") setGoLive(true);
    else send({ mode });
  };

  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex-1 min-w-[9rem]">
          <div className="text-sm text-slate-800 break-words">{batch.name}</div>
          <div className="text-xs text-slate-500">
            {batch.images} images
            {batch.mode !== "off" && batch.waiting !== null ? `, ${batch.waiting} wait` : ""}
            {batch.rules ? ", own rules" : ""}
          </div>
        </div>
        <ModeSwitch value={batch.mode} onPick={pick} busy={busy} small label={`What the AI admin does in batch ${batch.name}`} />
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          aria-expanded={open}
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Rules
        </button>
      </div>
      {open && (
        <RulesBox
          saved={batch.rules}
          busy={busy}
          onSave={(rules) => send({ rules })}
          hint={
            projectHasRules
              ? "The labelling rules of this batch. Leave it empty to use the rules of the project."
              : "The labelling rules of this batch: its classes and how they are labelled. Plain text."
          }
          placeholder={'For example: "pothole: a hole with a clear edge and depth. Not: a flat dark stain."'}
        />
      )}
      <ErrorNote className="mt-2">{error}</ErrorNote>
      {goLive && (
        <GoLiveDialog
          name={batch.name}
          busy={busy}
          onConfirm={async () => {
            await send({ mode: "live" });
            setGoLive(false);
          }}
          onClose={() => setGoLive(false)}
        />
      )}
    </li>
  );
}

// One project: a switch for all its batches at once, and the list of its batches.
function ProjectRow({ project, onChanged }) {
  const { busy, error, save } = useSave(onChanged);
  const [goLive, setGoLive] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const batches = project.batches || [];
  const on = batches.filter((b) => b.mode !== "off");
  // The list starts open when something is on, so you see where the AI admin works.
  const [open, setOpen] = useState(on.length > 0);
  const send = (body) => save(() => aiAdminAPI.updateProject(project.id, body));

  const pick = (mode) => {
    if (mode === project.mode) return;
    if (mode === "live") setGoLive(true);
    else send({ mode });
  };

  let does = "The AI admin does not look at this project.";
  if (!batches.length) does = "This project has no batch yet.";
  else if (on.length) {
    does = `On in ${on.length} of ${batches.length} batch${batches.length === 1 ? "" : "es"}.`;
    if (project.waiting !== null) does += ` ${project.waiting} images wait.`;
  }

  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex-1 min-w-[10rem]">
          <div className="font-medium text-slate-800">{project.name}</div>
          <div className="text-sm text-slate-500">{does}</div>
        </div>
        {batches.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">All batches</span>
            <ModeSwitch value={project.mode} onPick={pick} busy={busy} label={`What the AI admin does in all batches of ${project.name}`} />
          </div>
        )}
      </div>
      {project.paused && (
        <div className="mt-2 flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          <Pause className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1">{project.paused}</span>
          <button onClick={() => send({ resume: true })} disabled={busy} className={BUTTON_SECONDARY}>
            Resume
          </button>
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {batches.length > 0 && (
          <button
            onClick={() => setOpen(!open)}
            className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
            aria-expanded={open}
          >
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            {batches.length} batch{batches.length === 1 ? "" : "es"}
          </button>
        )}
        <button
          onClick={() => setRulesOpen(!rulesOpen)}
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
          aria-expanded={rulesOpen}
        >
          {rulesOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          Rules for batches without own rules
        </button>
      </div>
      {rulesOpen && (
        <RulesBox
          saved={project.rules}
          busy={busy}
          onSave={(rules) => send({ rules })}
          hint="Used for every batch of this project that has no rules of its own. You can leave it empty."
          placeholder={'For example: "Label every crack, also thin ones. Ignore road markings."'}
        />
      )}
      {open && (
        <ul className="mt-2 pl-3 border-l-2 border-slate-200 divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
          {batches.map((batch) => (
            <BatchRow key={batch.id} batch={batch} projectHasRules={Boolean(project.rules)} onChanged={onChanged} />
          ))}
        </ul>
      )}
      <ErrorNote className="mt-2">{error}</ErrorNote>
      {goLive && (
        <GoLiveDialog
          name={project.name}
          whole
          busy={busy}
          onConfirm={async () => {
            await send({ mode: "live" });
            setGoLive(false);
          }}
          onClose={() => setGoLive(false)}
        />
      )}
    </div>
  );
}

// Every detection project with its batches. The AI admin is switched on per batch.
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
