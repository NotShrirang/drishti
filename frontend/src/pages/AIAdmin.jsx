import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Bot, Loader2, Power, Undo2 } from "lucide-react";
import { aiAdminAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import Compare from "../components/aiadmin/Compare";
import Decisions, { DecisionDialog } from "../components/aiadmin/Decisions";
import LiveView from "../components/aiadmin/LiveView";
import ProjectSettings from "../components/aiadmin/ProjectSettings";
import RevertDialog from "../components/aiadmin/RevertDialog";
import { BUTTON_SECONDARY, CARD, ErrorNote, Spinner } from "../components/training/parts";
import { usePolling } from "../components/training/usePolling";

const TABS = [
  { key: "live", label: "Live" },
  { key: "decisions", label: "Decisions" },
  { key: "projects", label: "Projects" },
  { key: "compare", label: "Compare with people" },
];

const JUDGE_STATUS = {
  off: { label: "Off", chip: "bg-slate-100 text-slate-700 border-slate-200" },
  waiting: { label: "Waiting for a GPU", chip: "bg-amber-100 text-amber-800 border-amber-200" },
  starting: { label: "Loading", chip: "bg-blue-100 text-blue-800 border-blue-200" },
  ready: { label: "Ready", chip: "bg-green-100 text-green-800 border-green-200" },
  stopping: { label: "Stopping", chip: "bg-slate-100 text-slate-700 border-slate-200" },
  failed: { label: "Failed", chip: "bg-red-100 text-red-800 border-red-200" },
};

function Counter({ label, value, help }) {
  return (
    <div className={`${CARD} px-4 py-3`} title={help}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-bold text-slate-800">{value}</div>
    </div>
  );
}

// The on/off switch of the judge model, with its state and its GPU.
function JudgeSwitch({ judge, gpus, onToggle, busy }) {
  const status = JUDGE_STATUS[judge.status] || JUDGE_STATUS.off;
  const gpu = gpus.find((g) => g.index === judge.gpu_index);
  return (
    <div className={`${CARD} p-4 flex flex-wrap items-center gap-4`}>
      <button
        onClick={() => onToggle(!judge.wanted)}
        disabled={busy}
        role="switch"
        aria-checked={judge.wanted}
        className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 ${
          judge.wanted ? "bg-green-600" : "bg-slate-300"
        }`}
        title={judge.wanted ? "Turn the judge model off" : "Turn the judge model on"}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            judge.wanted ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Power className="w-4 h-4 text-slate-500" />
          <span className="font-semibold text-slate-800">Judge model (Qwen3-VL 4B)</span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${status.chip}`}>
            {(judge.status === "starting" || judge.status === "stopping") && (
              <Loader2 className="w-3 h-3 animate-spin" />
            )}
            {status.label}
          </span>
          {judge.gpu_index !== null && judge.gpu_index !== undefined && (
            <span className="text-xs text-slate-500">
              GPU {judge.gpu_index}, {judge.gpu_mode === "full" ? "the whole card" : "a 12 GB share"}
              {gpu ? ` (${gpu.memory_used} of ${gpu.memory_total} MB in use)` : ""}
            </span>
          )}
        </div>
        {judge.message && (
          <p className="mt-1 text-sm text-slate-600 whitespace-pre-wrap break-words max-h-32 overflow-auto">
            {judge.message}
          </p>
        )}
        {!judge.wanted && !judge.message && (
          <p className="mt-1 text-sm text-slate-500">
            While it is off, no image is checked and its GPU memory is free for training.
          </p>
        )}
      </div>
    </div>
  );
}

export default function AIAdmin() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "live";
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openDecision, setOpenDecision] = useState(null);
  const [reverting, setReverting] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await aiAdminAPI.status();
      setStatus(data);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The AI admin status could not be loaded."));
    }
  }, []);
  usePolling(load, 3000);

  const toggle = async (on) => {
    try {
      setBusy(true);
      const { data } = await aiAdminAPI.setJudge(on);
      setStatus(data);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The switch could not be changed."));
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return (
      <div className="p-6">
        <ErrorNote className="mb-4">{error}</ErrorNote>
        {!error && <Spinner />}
      </div>
    );
  }

  const day = status.last_day;
  const flagRate = day.flag_rate === null ? "–" : `${(day.flag_rate * 100).toFixed(1)}%`;

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 mb-5">
        <Bot className="w-8 h-8 text-violet-600" />
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-slate-800">AI Verification</h1>
          <p className="text-slate-500 mt-0.5">
            The AI admin checks annotated images by itself. It only judges: it never deletes an image or
            changes a box.
          </p>
        </div>
        <button
          onClick={() => setReverting(true)}
          className={`${BUTTON_SECONDARY} flex-shrink-0`}
          title="Put images back to how they were before the AI admin changed them"
        >
          <Undo2 className="w-4 h-4" />
          Revert AI changes
        </button>
      </div>

      <ErrorNote className="mb-4">{error}</ErrorNote>
      {status.alerts.map((alert, i) => (
        <div
          key={i}
          className={`mb-3 flex items-start gap-2 px-4 py-3 rounded-lg border text-sm ${
            alert.level === "error"
              ? "bg-red-50 border-red-200 text-red-800"
              : "bg-amber-50 border-amber-200 text-amber-800"
          }`}
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{alert.text}</span>
        </div>
      ))}

      <JudgeSwitch judge={status.judge} gpus={status.gpus} onToggle={toggle} busy={busy} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 my-4">
        <Counter label="Checked, last 24 h" value={day.checked} help="Images that got a decision" />
        <Counter
          label="Skipped as similar"
          value={day.similar}
          help="Frames that took the verdict of a frame that looks the same"
        />
        <Counter label="Flag rate, last 24 h" value={flagRate} help="Flagged, recheck asked or left for a human" />
        <Counter label="Frames per minute" value={status.per_minute} help="Over the last 10 minutes" />
        <Counter label="Waiting" value={status.queue} help="Annotated images that wait for the AI admin" />
      </div>

      <div className="flex gap-1 border-b border-slate-200 mb-5 overflow-x-auto" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setParams(t.key === "live" ? {} : { tab: t.key })}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              tab === t.key
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "live" && (
        <LiveView
          workerAlive={status.worker.alive}
          judgeStatus={status.judge.status}
          onOpenDecision={setOpenDecision}
        />
      )}
      {tab === "decisions" && <Decisions projects={status.projects} onOpen={setOpenDecision} />}
      {tab === "projects" && <ProjectSettings projects={status.projects} onChanged={load} />}
      {tab === "compare" && <Compare projects={status.projects} />}

      {openDecision && <DecisionDialog id={openDecision} onClose={() => setOpenDecision(null)} onReverted={load} />}
      {reverting && <RevertDialog projects={status.projects} onClose={() => setReverting(false)} onDone={load} />}
    </div>
  );
}
