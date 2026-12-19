import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Bot, ChevronDown, ChevronRight, HelpCircle, Loader2, RefreshCw, SlidersHorizontal, Undo2, X } from "lucide-react";
import { aiAdminAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import Compare from "../components/aiadmin/Compare";
import ProjectSettings from "../components/aiadmin/ProjectSettings";
import { StatsPanel, TicketList } from "../components/aiadmin/ReviewExtras";
import ReviewView from "../components/aiadmin/ReviewView";
import RecheckDialog from "../components/aiadmin/RecheckDialog";
import RevertDialog from "../components/aiadmin/RevertDialog";
import { BUTTON_SECONDARY, Dialog, ErrorNote, Spinner } from "../components/training/parts";
import { usePolling } from "../components/training/usePolling";

// Two views: the images it checked, and the tickets annotators raised against it.
const TABS = [
  { key: "review", label: "Review" },
  { key: "tickets", label: "Tickets" },
];

const JUDGE_STATUS = {
  off: { label: "Off", chip: "bg-slate-100 text-slate-700 border-slate-200" },
  waiting: { label: "Waiting for a GPU", chip: "bg-amber-100 text-amber-800 border-amber-200" },
  starting: { label: "Starting", chip: "bg-blue-100 text-blue-800 border-blue-200" },
  ready: { label: "On", chip: "bg-green-100 text-green-800 border-green-200" },
  stopping: { label: "Stopping", chip: "bg-slate-100 text-slate-700 border-slate-200" },
  failed: { label: "Failed", chip: "bg-red-100 text-red-800 border-red-200" },
};

const HOW_TO_KEY = "aiAdminHowTo";

// One sentence that says what is going on right now, and what to do next if nothing is.
function summary(status) {
  const { judge, worker, projects, queue, last_day: day, per_minute: perMinute } = status;
  const on = projects.filter((p) => p.mode !== "off");
  const checked = `${day.checked} image${day.checked === 1 ? "" : "s"} checked in the last 24 hours.`;
  if (!worker.alive) return { tone: "bad", text: "The AI admin is not running on the server. Nothing is checked." };
  if (judge.status === "failed") {
    return { tone: "bad", text: "The judge model did not start. Turn it off and on again. The reason is below." };
  }
  if (judge.status === "off" || judge.status === "stopping") {
    return { tone: "idle", text: "The AI admin is off. Turn the judge model on to start." };
  }
  if (judge.status !== "ready") {
    return { tone: "busy", text: "The judge model is starting. This takes a few minutes." };
  }
  if (!on.length) {
    return { tone: "idle", text: 'The judge model is on, but no batch is switched on. Set a batch to "Test run".' };
  }
  // The AI admin is switched on per batch, so a project can be on in only some of them.
  const names = on
    .map((p) => {
      const batches = (p.batches || []).filter((b) => b.mode !== "off");
      const some = batches.length < (p.batches || []).length ? `${batches.length} of ${p.batches.length} batches` : "";
      const mode = p.mode === "mixed" ? "" : p.mode === "live" ? "live" : "test run";
      return `${p.name} (${[some, mode].filter(Boolean).join(", ") || "test run and live"})`;
    })
    .join(", ");
  if (queue > 0) {
    return {
      tone: "busy",
      text: `Checking ${names}. ${queue} images wait, about ${perMinute} per minute. ${checked}`,
    };
  }
  return { tone: "good", text: `All caught up on ${names}. No image waits. ${checked}` };
}

const TONE = { good: "bg-green-500", busy: "bg-blue-500 animate-pulse", idle: "bg-slate-400", bad: "bg-red-500" };

// The on/off switch of the judge model, small enough for the top bar.
// Which GPU it uses is in the tooltip.
function JudgeSwitch({ judge, gpus, onToggle, busy }) {
  const state = JUDGE_STATUS[judge.status] || JUDGE_STATUS.off;
  const gpu = gpus.find((g) => g.index === judge.gpu_index);
  const hasGpu = judge.gpu_index !== null && judge.gpu_index !== undefined;
  const tip =
    "The model that looks at the images. It needs a GPU while it is on." +
    (hasGpu
      ? ` It uses GPU ${judge.gpu_index} (${judge.gpu_mode === "full" ? "the whole card" : "a 12 GB share"}${
          gpu ? `, ${Math.round(gpu.memory_used / 1024)} of ${Math.round(gpu.memory_total / 1024)} GB` : ""
        }).`
      : "");
  return (
    <div
      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5"
      title={tip}
    >
      <button
        onClick={() => onToggle(!judge.wanted)}
        disabled={busy}
        role="switch"
        aria-checked={judge.wanted}
        aria-label="Judge model"
        className={`relative inline-flex h-6 w-10 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 ${
          judge.wanted ? "bg-green-600" : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            judge.wanted ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </button>
      <span className="text-sm font-medium text-slate-800">Judge model</span>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${state.chip}`}>
        {(judge.status === "starting" || judge.status === "stopping") && <Loader2 className="w-3 h-3 animate-spin" />}
        {state.label}
      </span>
    </div>
  );
}

// The three steps to use this page. These are a real order, so they are numbered.
function HowTo({ onClose }) {
  const steps = [
    {
      title: "Turn the judge model on",
      text: "Use the switch at the top. The first start takes a few minutes.",
    },
    {
      title: 'Set a batch to "Test run"',
      text: 'Click "Projects and batches" at the top, open a project and switch on the batches you want. The AI admin checks their annotated images that nobody reviewed yet. In a test run it changes nothing. Under "Rules" you tell it how that batch is labelled.',
    },
    {
      title: "Review the results and apply them",
      text: 'Click an image, then a box. Green boxes are correct, red are wrong, yellow are not sure. Apply a fix, verify the image, or send it to the annotator. When you trust it, set the project to "Live" and it verifies and flags by itself.',
    },
  ];
  return (
    <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
      <div className="flex items-start gap-3">
        <h2 className="font-semibold text-slate-800 flex-1">How to use this page</h2>
        <button onClick={onClose} className="text-slate-500 hover:text-slate-800" aria-label="Hide the help">
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white text-sm font-semibold inline-flex items-center justify-center">
              {i + 1}
            </span>
            <div>
              <div className="text-sm font-medium text-slate-800">{step.title}</div>
              <div className="text-sm text-slate-600">{step.text}</div>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-slate-600">
        Everything you apply can be taken back, per box, per image, or with "Revert AI changes" for a whole
        batch. The AI admin never changes a box by itself. A box fix always needs your click.
      </p>
    </div>
  );
}

export default function AIAdmin() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "tickets" ? "tickets" : "review";
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openDecision, setOpenDecision] = useState(null);
  const [reverting, setReverting] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [settings, setSettings] = useState(false);
  const [openFold, setOpenFold] = useState("");
  const [howTo, setHowTo] = useState(() => localStorage.getItem(HOW_TO_KEY) !== "hidden");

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

  const showHowTo = (show) => {
    setHowTo(show);
    localStorage.setItem(HOW_TO_KEY, show ? "shown" : "hidden");
  };

  if (!status) {
    return (
      <div className="p-6">
        <ErrorNote className="mb-4">{error}</ErrorNote>
        {!error && <Spinner />}
      </div>
    );
  }

  const now = summary(status);

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <Bot className="w-8 h-8 text-violet-600 flex-shrink-0" />
        <h1 className="text-2xl font-bold text-slate-800 flex-1 min-w-[10rem]">AI Verification</h1>
        <JudgeSwitch judge={status.judge} gpus={status.gpus} onToggle={toggle} busy={busy} />
        <button
          onClick={() => setSettings(true)}
          className={BUTTON_SECONDARY}
          title="Choose which batches the AI admin checks, and set their labelling rules"
        >
          <SlidersHorizontal className="w-4 h-4" />
          Projects and batches
        </button>
        {!howTo && (
          <button onClick={() => showHowTo(true)} className={BUTTON_SECONDARY}>
            <HelpCircle className="w-4 h-4" />
            How to use
          </button>
        )}
        <button
          onClick={() => setRechecking(true)}
          className={BUTTON_SECONDARY}
          title="Make the AI admin check the images of a project or a batch again"
        >
          <RefreshCw className="w-4 h-4" />
          Check again
        </button>
        <button
          onClick={() => setReverting(true)}
          className={BUTTON_SECONDARY}
          title="Put images back to how they were before the AI admin changed them"
        >
          <Undo2 className="w-4 h-4" />
          Revert AI changes
        </button>
      </div>

      {/* What is going on right now, in one sentence. */}
      <p className="flex items-start gap-2 text-slate-700 mb-4" role="status">
        <span className={`mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${TONE[now.tone]}`} />
        <span>{now.text}</span>
      </p>

      {/* What the judge model says about itself, for example why it waits or why it failed. */}
      {status.judge.message && (
        <p className="mb-4 text-sm text-slate-700 whitespace-pre-wrap break-words max-h-32 overflow-auto rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
          {status.judge.message}
        </p>
      )}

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

      {howTo && <HowTo onClose={() => showHowTo(false)} />}

      <div className="flex gap-1 border-b border-slate-200 mb-4" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setParams(t.key === "review" ? {} : { tab: t.key })}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              tab === t.key
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
            {t.key === "tickets" && status.tickets_open > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px]">
                {status.tickets_open}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "review" && (
        <>
          <ReviewView projects={status.projects} openId={openDecision} onChanged={load} />
          {[
            ["numbers", "Numbers", "What the AI admin did, and what it found per annotator."],
            ["compare", "Does it agree with your reviewers?", "Numbers to help you decide when a project can go live."],
          ].map(([key, title, text]) => (
            <div key={key} className="mt-4 border-t border-slate-200 pt-4">
              <button
                onClick={() => setOpenFold(openFold === key ? "" : key)}
                className="inline-flex items-center gap-1 font-medium text-slate-800 hover:text-blue-700"
                aria-expanded={openFold === key}
              >
                {openFold === key ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                {title}
              </button>
              <p className="text-sm text-slate-500 ml-5">{text}</p>
              {openFold === key && (
                <div className="mt-3 ml-5">
                  {key === "numbers" ? <StatsPanel /> : <Compare projects={status.projects} />}
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {tab === "tickets" && (
        <TicketList
          onOpen={(id) => {
            setOpenDecision(id);
            setParams({});
          }}
          onChanged={load}
        />
      )}

      {settings && (
        <Dialog title="Projects and batches" onClose={() => setSettings(false)} wide>
          <ProjectSettings projects={status.projects} onChanged={load} />
        </Dialog>
      )}
      {rechecking && <RecheckDialog projects={status.projects} onClose={() => setRechecking(false)} onDone={load} />}
      {reverting && <RevertDialog projects={status.projects} onClose={() => setReverting(false)} onDone={load} />}
    </div>
  );
}
