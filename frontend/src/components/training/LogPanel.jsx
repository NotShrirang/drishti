import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { usePolling } from "./usePolling";

// Keep at most this much log text in the page.
const MAX_CHARS = 400000;

// Progress bars rewrite their line with "\r". Only the last version of a line is kept.
// Terminal control codes (colours, "clear line") are removed. A browser cannot show them.
// eslint-disable-next-line no-control-regex
const TERMINAL_CODES = /\u001b\[[0-9;?]*[A-Za-z]/g;

function cleanLog(text) {
  return text
    .replace(TERMINAL_CODES, "")
    .split("\n")
    .map((line) => {
      const trimmed = line.replace(/\r+$/, "");
      const cut = trimmed.lastIndexOf("\r");
      return cut === -1 ? trimmed : trimmed.slice(cut + 1);
    })
    .join("\n");
}

// The live log of a run. Loads the last part first, then only what is new.
export default function LogPanel({ runId, active }) {
  const [text, setText] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [error, setError] = useState("");
  const offsetRef = useRef(null);
  const lengthRef = useRef(0);
  const followRef = useRef(true);
  const boxRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const before = offsetRef.current;
      const response = await trainingAPI.runLogs(runId, before);
      const data = response.data;
      offsetRef.current = data.offset;
      if (before === null || data.size < before) {
        // The first load, or the log file is shorter than before (it was written again).
        setTruncated(data.truncated);
        setText(data.text);
        lengthRef.current = data.text.length;
      } else if (data.text) {
        lengthRef.current += data.text.length;
        if (lengthRef.current > MAX_CHARS) {
          lengthRef.current = MAX_CHARS;
          setTruncated(true);
        }
        setText((old) => (old + data.text).slice(-MAX_CHARS));
      }
      setError("");
    } catch {
      setError("Could not load the log. Trying again.");
    }
  }, [runId]);

  usePolling(load, 2000, active);

  const shown = useMemo(() => cleanLog(text), [text]);

  useEffect(() => {
    const box = boxRef.current;
    if (box && followRef.current) box.scrollTop = box.scrollHeight;
  }, [shown]);

  const onScroll = () => {
    const box = boxRef.current;
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    followRef.current = bottom;
    setAtBottom(bottom);
  };

  const jump = () => {
    const box = boxRef.current;
    followRef.current = true;
    box.scrollTop = box.scrollHeight;
    setAtBottom(true);
  };

  return (
    <div className="relative">
      <div
        ref={boxRef}
        onScroll={onScroll}
        tabIndex={0}
        role="log"
        aria-label="Log of the run"
        className="h-96 overflow-auto bg-slate-900 text-slate-100 rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {truncated && (
          <div className="text-slate-400 mb-2 whitespace-normal">
            Only the last part of the log is shown. Download train.log below
            for all of it.
          </div>
        )}
        {shown ||
          (active ? (
            <span className="text-slate-400">Waiting for the first lines.</span>
          ) : (
            <span className="text-slate-400">This run wrote no log.</span>
          ))}
      </div>
      {!atBottom && (
        <button
          onClick={jump}
          className="absolute bottom-3 right-5 inline-flex items-center gap-1.5 bg-white text-slate-800 text-xs font-medium px-3 py-1.5 rounded-full shadow-lg border border-slate-200 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <ArrowDown className="w-3.5 h-3.5" />
          Jump to latest
        </button>
      )}
      {error && <p className="text-xs text-amber-700 mt-1">{error}</p>}
    </div>
  );
}
