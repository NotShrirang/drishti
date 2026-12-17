// Move the selected images of a batch to another batch.
// The user picks the target from a short list (same kind of project only).
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2, Search, X } from "lucide-react";
import { batchesAPI, imagesAPI } from "../services/api";

export default function MoveImagesModal({ batch, imageIds, onClose, onMoved }) {
  const [targets, setTargets] = useState(null); // null while loading
  const [query, setQuery] = useState("");
  const [targetId, setTargetId] = useState(null);
  const [mode, setMode] = useState("existing"); // "existing" batch, or a "new" one
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = imageIds.length;

  useEffect(() => {
    batchesAPI
      .getMoveTargets(batch.id)
      .then((res) => setTargets(res.data))
      .catch((err) => {
        setTargets([]);
        setError(err.response?.data?.error || "Could not load the batches.");
      });
  }, [batch.id]);

  // Batches of this project first, then the other projects by name.
  const groups = useMemo(() => {
    const text = query.trim().toLowerCase();
    const byProject = new Map();
    for (const target of targets || []) {
      if (text && !`${target.name} ${target.project_name}`.toLowerCase().includes(text)) continue;
      const key = target.project ?? 0;
      if (!byProject.has(key)) {
        byProject.set(key, { name: target.project_name || "No project", same: target.same_project, items: [] });
      }
      byProject.get(key).items.push(target);
    }
    return [...byProject.values()].sort(
      (a, b) => Number(b.same) - Number(a.same) || a.name.localeCompare(b.name),
    );
  }, [targets, query]);

  const target = (targets || []).find((item) => item.id === targetId);

  const move = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await imagesAPI.bulkMove(
        mode === "new"
          ? { image_ids: imageIds, new_batch_name: newName.trim() }
          : { image_ids: imageIds, target_batch_id: targetId },
      );
      onMoved(res.data);
    } catch (err) {
      setError(err.response?.data?.error || "Could not move the images. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-title"
        className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="move-title" className="text-xl font-semibold">
              Move {count.toLocaleString()} image{count === 1 ? "" : "s"}
            </h2>
            <p className="text-sm text-slate-500 truncate">From batch: {batch.name}</p>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          <div role="tablist" aria-label="Where to move" className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              ["existing", "Existing batch"],
              ["new", "New batch"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                disabled={busy}
                onClick={() => {
                  setMode(value);
                  setError("");
                }}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                  mode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "new" && (
            <div>
              <label htmlFor="move-new-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Name of the new batch
              </label>
              <input
                id="move-new-name"
                type="text"
                autoFocus
                maxLength={255}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newName.trim() && !busy) move();
                }}
                placeholder={`e.g., ${batch.name} part 2`}
                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <p className="text-xs text-slate-500 mt-1.5">
                The batch is made in the project{batch.project_name ? ` "${batch.project_name}"` : " of this batch"}, with
                the class list of this batch.
              </p>
            </div>
          )}

          {mode === "existing" && (
          <>
          <div>
            <label htmlFor="move-search" className="block text-sm font-medium text-slate-700 mb-1.5">
              Move to batch
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="move-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by batch or project name"
                className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Target batch"
            className="border border-slate-200 rounded-lg max-h-64 overflow-y-auto"
          >
            {targets === null ? (
              <div className="flex items-center gap-2 p-4 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading batches...
              </div>
            ) : groups.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">
                {targets.length === 0
                  ? "There is no other batch of this kind. Create one first, then move the images."
                  : "No batch matches this search."}
              </p>
            ) : (
              groups.map((group) => (
                <div key={group.name}>
                  <p className="px-3 py-1.5 text-xs font-semibold text-slate-500 bg-slate-50 border-b border-slate-100 sticky top-0">
                    {group.name}
                    {group.same && " (this project)"}
                  </p>
                  {group.items.map((item) => (
                    <label
                      key={item.id}
                      className={`flex items-center gap-3 px-3 py-2 text-sm cursor-pointer border-b border-slate-100 last:border-b-0 ${
                        targetId === item.id ? "bg-blue-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="move-target"
                        checked={targetId === item.id}
                        onChange={() => setTargetId(item.id)}
                        className="accent-blue-600"
                      />
                      <span className="flex-1 truncate">{item.name}</span>
                      <span className="text-xs text-slate-500 tabular-nums flex-shrink-0">
                        {item.total_images.toLocaleString()} images
                      </span>
                    </label>
                  ))}
                </div>
              ))
            )}
          </div>
          </>
          )}

          <ul className="text-xs text-slate-600 space-y-1 list-disc pl-5">
            <li>Boxes, status and the assigned annotator move with each image.</li>
            {mode === "existing" && (
              <>
                <li>Classes are matched by name. A class the other batch does not have is added there.</li>
                <li>An image whose file name is already in the other batch is skipped and stays here.</li>
              </>
            )}
          </ul>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="p-6 border-t border-slate-200 flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            Cancel
          </button>
          <button
            onClick={move}
            disabled={busy || (mode === "new" ? !newName.trim() : !target)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 max-w-[70%]"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" /> : <ArrowRight className="w-4 h-4 flex-shrink-0" />}
            <span className="truncate">
              {mode === "new" ? "Create batch and move" : target ? `Move to ${target.name}` : "Move images"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
