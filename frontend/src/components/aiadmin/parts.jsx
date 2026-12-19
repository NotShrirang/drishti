import { Bot, Sparkles } from "lucide-react";
import { decisionLabel, verdictOf } from "./verdicts";

const AI_TAG_WORDS = {
  flagged: "Flagged by AI Admin",
  verified: "Verified by AI Admin",
  fixed: "Fixed by AI Admin",
  disputed: "Disputed",
};

// The shiny blue tag on an image the AI admin flagged, verified or fixed.
//   kind: "flagged" | "verified" | "fixed" | "disputed"
export function AITag({ kind, title = "", className = "" }) {
  if (!AI_TAG_WORDS[kind]) return null;
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold text-white whitespace-nowrap bg-gradient-to-r from-sky-400 via-blue-500 to-cyan-400 ring-1 ring-sky-200/80 shadow-[0_0_10px_rgba(56,189,248,0.75)] ${className}`}
    >
      <Sparkles className="w-3 h-3" />
      {AI_TAG_WORDS[kind]}
    </span>
  );
}

// The marker on an image the AI admin is on right now. "slots" are its work place numbers.
export function AIMarker({ slots, className = "" }) {
  if (!slots || !slots.length) return null;
  const numbers = slots.filter((n) => n > 0).join(", ");
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-semibold shadow animate-pulse ${className}`}
      title="The AI admin is checking this image right now"
    >
      <Bot className="w-3 h-3" />
      AI{numbers ? ` ${numbers}` : ""}
    </span>
  );
}

// A small coloured label for a decision, for example "Verified by similarity".
export function VerdictBadge({ verdict, source, className = "" }) {
  const style = verdictOf(verdict, source);
  const Icon = style.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${style.chip} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {decisionLabel(verdict, source)}
    </span>
  );
}
