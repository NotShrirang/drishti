import { useAuthImage } from "../../hooks/useAuthImage";

// The colours of the numbered boxes. The same order as the pictures the judge model gets.
const BOX_COLOURS = [
  "#ff3c3c", "#3cc83c", "#288cff", "#ffc828", "#dc3cff",
  "#28c8c8", "#ff508c", "#c8ff50", "#ffffff", "#ff7828",
];

const boxColour =(index) => BOX_COLOURS[index % BOX_COLOURS.length];

const VERDICT_STYLE = {
  correct: "#22c55e",
  wrong_class: "#ef4444",
  bad_box: "#f59e0b",
  not_an_object: "#ef4444",
};

// One frame with its boxes drawn over it.
//   boxes:       [{ id, class_name, corners: [x1, y1, x2, y2] as shares of the image }]
//   focusBox:    the id of the box the AI admin looks at now (it pulses)
//   boxVerdicts: { box id: "correct" | "wrong_class" | "bad_box" | "not_an_object" }
//   regions:     extra areas to mark, for example where a box is missing
export default function FrameView({
  imageId,
  imageUrl,
  boxes = [],
  focusBox = null,
  boxVerdicts = {},
  regions = [],
  className = "",
  small = false,
  tall = false,
}) {
  const { imageUrl: url, isLoading, error } = useAuthImage(imageId, imageUrl || null);

  if (!imageId) {
    return (
      <div className={`flex items-center justify-center bg-slate-900 text-slate-500 text-sm ${className}`}>
        No frame yet
      </div>
    );
  }
  if (isLoading || error || !url) {
    return (
      <div className={`flex items-center justify-center bg-slate-900 text-slate-500 text-sm ${className}`}>
        {isLoading ? "Loading…" : "The picture could not be loaded"}
      </div>
    );
  }

  // The inner block is exactly as big as the picture, so the boxes line up with it. The
  // picture is never taller than about half the window, so the filmstrip below stays in view.
  return (
    <div className={`flex justify-center bg-slate-900 ${className}`}>
     <div className="relative inline-block max-w-full">
      <img
        src={url}
        alt=""
        className={`block max-w-full h-auto select-none ${
          small ? "w-full" : tall ? "max-h-[calc(100dvh-13rem)] w-auto" : "max-h-[56vh] w-auto"
        }`}
        draggable={false}
      />
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
      >
        {regions.map((r, i) => (
          <rect
            key={`r${i}`}
            x={r[0]}
            y={r[1]}
            width={Math.max(0, r[2] - r[0])}
            height={Math.max(0, r[3] - r[1])}
            fill="rgba(245, 158, 11, 0.15)"
            stroke="#f59e0b"
            strokeWidth={2}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {boxes.map((box, index) => {
          const [x1, y1, x2, y2] = box.corners;
          const verdict = boxVerdicts[box.id];
          const focused = focusBox === box.id;
          return (
            <rect
              key={box.id}
              x={x1}
              y={y1}
              width={Math.max(0, x2 - x1)}
              height={Math.max(0, y2 - y1)}
              fill={focused ? "rgba(59, 130, 246, 0.18)" : "none"}
              stroke={verdict ? VERDICT_STYLE[verdict] : boxColour(index)}
              strokeWidth={focused ? 4 : small ? 1.5 : 2}
              vectorEffect="non-scaling-stroke"
              className={focused ? "animate-pulse" : ""}
            />
          );
        })}
      </svg>
      {!small &&
        boxes.map((box, index) => {
          const [x1, y1] = box.corners;
          const verdict = boxVerdicts[box.id];
          return (
            <div
              key={`l${box.id}`}
              className="absolute -translate-y-full px-1 text-[10px] leading-4 font-semibold text-black whitespace-nowrap pointer-events-none"
              style={{
                left: `${Math.min(Math.max(x1, 0), 0.95) * 100}%`,
                top: `${Math.max(y1, 0.03) * 100}%`,
                background: verdict ? VERDICT_STYLE[verdict] : boxColour(index),
              }}
            >
              {index + 1} {box.class_name}
              {verdict && verdict !== "correct" ? ` · ${verdict.replace(/_/g, " ")}` : ""}
            </div>
          );
        })}
     </div>
    </div>
  );
}

// A close view of one box: the same picture, cut to the box with some room around it.
export function ZoomView({ imageId, imageUrl, box, className = "" }) {
  const { imageUrl: url } = useAuthImage(imageId, imageUrl || null);
  if (!url || !box) return null;
  const [bx1, by1, bx2, by2] = box.corners;
  const padX = (bx2 - bx1) * 0.4 + 0.01;
  const padY = (by2 - by1) * 0.4 + 0.01;
  const x1 = Math.max(0, bx1 - padX);
  const y1 = Math.max(0, by1 - padY);
  const x2 = Math.min(1, bx2 + padX);
  const y2 = Math.min(1, by2 + padY);
  const w = Math.max(0.01, x2 - x1);
  const h = Math.max(0.01, y2 - y1);
  return (
    <div className={`relative overflow-hidden bg-black ${className}`}>
      <img
        src={url}
        alt=""
        draggable={false}
        className="absolute max-w-none select-none"
        style={{
          width: `${100 / w}%`,
          height: `${100 / h}%`,
          left: `${(-x1 / w) * 100}%`,
          top: `${(-y1 / h) * 100}%`,
        }}
      />
      <div
        className="absolute border border-red-500"
        style={{
          left: `${((bx1 - x1) / w) * 100}%`,
          top: `${((by1 - y1) / h) * 100}%`,
          width: `${((bx2 - bx1) / w) * 100}%`,
          height: `${((by2 - by1) / h) * 100}%`,
        }}
      />
    </div>
  );
}
