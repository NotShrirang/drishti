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

// The colour of a box by what the AI admin thinks of it. Green = correct, red = wrong,
// yellow = not sure.
export const BOX_COLOURS = { good: "#22c55e", wrong: "#ef4444", unsure: "#facc15" };

export const BOX_STATE_WORDS = { good: "Correct", wrong: "Wrong", unsure: "Not sure" };

// The few words written next to the class name on a coloured box.
function boxTag(box) {
  if (box.fixed) return "fixed";
  if (box.ignored) return "ignored";
  if (box.verdict === "wrong_class") return box.suggested_class ? `should be ${box.suggested_class}` : "wrong class";
  if (box.verdict === "not_an_object") return "not an object";
  if (box.verdict === "bad_box") return "bad box";
  if (box.verdict === "unsure") return "not sure";
  return "";
}

// For the annotation canvas: the colour of each box, and the boxes a fix deleted.
//   boxes: the "box_states" of a decision, fixes: its accepted fixes.
export function canvasStyles(boxes = [], fixes = []) {
  const boxStyles = {};
  boxes.forEach((box) => {
    const state = box.ignored ? "good" : box.state;
    if (state) boxStyles[box.id] = { color: BOX_COLOURS[state], tag: boxTag(box) };
  });
  const ghosts = fixes
    .filter((fix) => fix.kind === "delete" && !fix.reverted)
    .map((fix) => ({ key: `fix${fix.id}`, corners: fix.corners, color: BOX_COLOURS.wrong, label: `${fix.from}: deleted` }));
  return { boxStyles, ghosts };
}

// A box of the AI admin API in the shape the annotation canvas draws.
export function toCanvasBox(box) {
  const [x1, y1, x2, y2] = box.corners;
  return {
    id: box.id,
    class_name: `${box.number} ${box.class_name}`,
    class_color: "#94a3b8",
    x_center: (x1 + x2) / 2,
    y_center: (y1 + y2) / 2,
    width: x2 - x1,
    height: y2 - y1,
  };
}

// What the AI admin does in a project. The server calls a test run "shadow".
export const MODES = [
  { value: "off", label: "Off", does: "The AI admin does not look at these images." },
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
