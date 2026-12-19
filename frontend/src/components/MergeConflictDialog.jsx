import { useState } from "react";
import { GitMerge } from "lucide-react";
import { useAuthImage } from "../hooks/useAuthImage";

// Shown when the server refused a save because someone else (a person or the AI admin)
// changed the boxes of this image after it was opened. Both versions are drawn on the
// image side by side, like a merge conflict in git, and the user picks one.

function BoxPreview({ image, boxes, title, tone }) {
  const { imageUrl } = useAuthImage(image.id, image.image_url);
  const ratio = image.width && image.height ? image.width / image.height : 16 / 9;
  return (
    <figure className="min-w-0">
      <figcaption className="text-sm font-medium text-slate-700 mb-1">
        {title} <span className="text-slate-500 font-normal">({boxes.length} boxes)</span>
      </figcaption>
      <div className="relative bg-slate-900 rounded-lg overflow-hidden" style={{ aspectRatio: ratio }}>
        {imageUrl && <img src={imageUrl} alt="" className="absolute inset-0 w-full h-full object-fill" />}
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          {boxes.map((b, i) => (
            <rect
              key={b.id ?? i}
              x={b.x_center - b.width / 2}
              y={b.y_center - b.height / 2}
              width={b.width}
              height={b.height}
              fill="none"
              stroke={tone}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
    </figure>
  );
}

export default function MergeConflictDialog({ conflict, onResolve }) {
  const [busy, setBusy] = useState(false);
  const server = conflict.server;
  const who = server.ai_review?.label || (server.annotated_by_name ? `last saved by ${server.annotated_by_name}` : "");

  const pick = async (choice) => {
    setBusy(true);
    try {
      await onResolve(choice);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="merge-title">
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-full overflow-auto">
        <h3 id="merge-title" className="text-lg font-semibold mb-1 flex items-center gap-2">
          <GitMerge className="w-5 h-5 text-amber-600" />
          Merge conflict
        </h3>
        <p className="text-sm text-slate-600 mb-4">
          Someone else changed the boxes of this image after you opened it{who ? ` (${who})` : ""}. Your
          changes are not saved yet. Pick which version to keep.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
          <BoxPreview image={server} boxes={conflict.mine} title="Mine" tone="#2563eb" />
          <BoxPreview image={server} boxes={server.annotations || []} title="Server" tone="#d97706" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => pick("mine")}
            disabled={busy}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            Keep mine
          </button>
          <button
            onClick={() => pick("theirs")}
            disabled={busy}
            className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            Take theirs
          </button>
          <button
            onClick={() => pick("both")}
            disabled={busy}
            className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            Keep both
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-3">
          Keep mine replaces the server's boxes. Take theirs drops your changes. Keep both puts
          both sets on the image: delete the doubles, then save.
        </p>
      </div>
    </div>
  );
}
