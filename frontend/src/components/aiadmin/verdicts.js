import { AlertTriangle, CheckCircle2, Copy, Flag, HelpCircle, UserRound } from "lucide-react";

// How each kind of decision looks. "similar" is a verdict copied from a frame that looks the same.
export const VERDICTS = {
  verified: { label: "Verified", icon: CheckCircle2, chip: "bg-green-100 text-green-800 border-green-200", dot: "bg-green-500" },
  flagged: { label: "Flagged", icon: Flag, chip: "bg-red-100 text-red-800 border-red-200", dot: "bg-red-500" },
  unsure: { label: "Recheck", icon: HelpCircle, chip: "bg-amber-100 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  needs_human: { label: "Needs a human", icon: UserRound, chip: "bg-purple-100 text-purple-800 border-purple-200", dot: "bg-purple-500" },
  similar: { label: "Similar", icon: Copy, chip: "bg-sky-100 text-sky-800 border-sky-200", dot: "bg-sky-500" },
  failed: { label: "Not checked", icon: AlertTriangle, chip: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400" },
  changed: { label: "Changed", icon: AlertTriangle, chip: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400" },
};

// The look of a decision. A "verified" that was copied from a similar frame has its own look.
export const verdictOf = (verdict, source) =>
  source === "similarity" && verdict === "verified" ? VERDICTS.similar : VERDICTS[verdict] || VERDICTS.failed;

// The words for a decision: "Verified by similarity", "Flagged by AI", ...
export function decisionLabel(verdict, source) {
  if (source === "similarity") {
    return verdict === "verified" ? "Verified by similarity" : "Flagged by similarity";
  }
  return (
    {
      verified: "Verified by AI",
      flagged: "Flagged by AI",
      unsure: "Recheck asked by AI",
      needs_human: "Needs a human",
      failed: "Not checked (the judge did not answer)",
      changed: "Skipped (the image changed)",
    }[verdict] || verdict
  );
}

// What the AI admin does in a project. The server calls a test run "shadow".
export const MODES = [
  { value: "off", label: "Off", does: "The AI admin does not look at this project." },
  { value: "shadow", label: "Test run", does: "It checks images and shows you its results. It changes nothing." },
  { value: "live", label: "Live", does: "It verifies and flags images by itself." },
];

export const SOURCE_LABELS = {
  rules: "Rule checks",
  tracks: "Track checks",
  judge: "Judge model",
  similarity: "Similar frame",
};

// A sentence for one step of the judge model.
export function toolText(step) {
  const args = step.args || {};
  switch (step.name) {
    case "view_neighbor_frame":
      return `Looks at the ${args.direction || "neighbouring"} frame`;
    case "zoom_box":
      return `Zooms into box ${args.box ?? "?"}`;
    case "box_history":
      return `Reads the history of box ${args.box ?? "?"}`;
    case "detector_boxes":
      return "Asks the detector what it finds";
    case "submit_verdict":
      return "Gave a verdict that was not complete";
    case "error":
      return "The judge model did not answer";
    default:
      return step.name;
  }
}
