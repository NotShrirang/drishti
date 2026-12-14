import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { formatBytes } from "./status";

const PREVIEWS = [
  { path: "train/results.png", title: "Results" },
  { path: "train/confusion_matrix.png", title: "Confusion matrix" },
];

// Shows first: the weights and the main results.
const ORDER = [
  "train/weights/best.pt",
  "train/weights/last.pt",
  "train/results.csv",
  "train/args.yaml",
  "train.log",
];

function sortFiles(files) {
  const rank = (path) => {
    const i = ORDER.indexOf(path);
    return i === -1 ? ORDER.length : i;
  };
  return [...files].sort(
    (a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path),
  );
}

// An image file of a run. It needs the login, so it is fetched and shown from memory.
function FileImage({ runId, file, title }) {
  const [url, setUrl] = useState(null);
  const madeRef = useRef(null);
  useEffect(() => {
    let alive = true;
    trainingAPI
      .downloadRunFile(runId, file.path)
      .then((response) => {
        if (!alive) return;
        // The old picture stays until the new one is ready.
        const old = madeRef.current;
        madeRef.current = URL.createObjectURL(response.data);
        setUrl(madeRef.current);
        if (old) URL.revokeObjectURL(old);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [runId, file.path, file.modified_at]);
  useEffect(
    () => () => {
      if (madeRef.current) URL.revokeObjectURL(madeRef.current);
    },
    [],
  );

  if (!url) return null;
  return (
    <figure>
      <figcaption className="text-sm font-medium text-slate-700 mb-1">
        {title}
      </figcaption>
      <a href={url} target="_blank" rel="noreferrer" title="Open in full size">
        <img
          src={url}
          alt={`${title} plot of this run`}
          className="w-full rounded-lg border border-slate-200 bg-white"
        />
      </a>
    </figure>
  );
}

// The files of a run, with downloads and the main plots.
// "refreshKey" changes when the list should be loaded again.
export default function RunFiles({ runId, refreshKey }) {
  const [files, setFiles] = useState(null);
  const [downloading, setDownloading] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    trainingAPI
      .runFiles(runId)
      .then((response) => {
        if (alive) setFiles(response.data);
      })
      .catch(() => {
        if (alive) setFiles((old) => old || []);
      });
    return () => {
      alive = false;
    };
  }, [runId, refreshKey]);

  const download = async (file) => {
    setDownloading(file.path);
    setError("");
    try {
      const response = await trainingAPI.downloadRunFile(runId, file.path);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.path.split("/").pop();
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      setError(`Could not download ${file.path}.`);
    } finally {
      setDownloading("");
    }
  };

  if (files === null) {
    return <p className="text-sm text-slate-500">Loading the files.</p>;
  }
  if (files.length === 0) {
    return <p className="text-sm text-slate-500">This run has no files yet.</p>;
  }

  const previews = PREVIEWS.map((p) => ({
    ...p,
    file: files.find((f) => f.path === p.path),
  })).filter((p) => p.file);

  return (
    <div className="space-y-4">
      {previews.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {previews.map((p) => (
            <FileImage key={p.path} runId={runId} file={p.file} title={p.title} />
          ))}
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-80 overflow-y-auto">
        {sortFiles(files).map((file) => (
          <li key={file.path} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate text-slate-800" title={file.path}>
              {file.path}
            </span>
            <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {formatBytes(file.size)}
            </span>
            <button
              onClick={() => download(file)}
              disabled={downloading === file.path}
              aria-label={`Download ${file.path}`}
              title="Download"
              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
            >
              {downloading === file.path ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
