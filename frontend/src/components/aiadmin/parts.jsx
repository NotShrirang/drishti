import { Bot } from "lucide-react";
import { decisionLabel, verdictOf } from "./verdicts";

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
