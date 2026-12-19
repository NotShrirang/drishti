import { useCallback, useState } from "react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { CARD, ErrorNote, INPUT, Spinner } from "../training/parts";
import { usePolling } from "../training/usePolling";

const percent = (value) => (value === null || value === undefined ? "no data yet" : `${(value * 100).toFixed(1)}%`);

// Shadow decisions of the AI admin against what people decided on the same images.
export default function Compare({ projects }) {
  const [project, setProject] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await aiAdminAPI.compare(project || undefined);
      setData(response.data);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The comparison could not be loaded."));
    }
  }, [project]);
  usePolling(load, 15000, true, project);

  const cell = (human, ai) => data?.table?.[human]?.[ai] ?? 0;

  return (
    <div className="max-w-3xl">
      <label className="text-sm text-slate-600 inline-block mb-4">
        Project
        <select value={project} onChange={(e) => setProject(e.target.value)} className={`${INPUT} mt-1 min-w-[12rem]`}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div className={`${CARD} p-4`}>
              <div className="text-sm text-slate-500">When it verifies, is it right?</div>
              <div className="text-2xl font-bold text-slate-800">{percent(data.verify_precision)}</div>
              <p className="text-xs text-slate-500 mt-1">
                Of the images the AI admin verified in a test run, the share that a reviewer verified too.
                This is the number to watch before going live. Aim for 99%.
              </p>
            </div>
            <div className={`${CARD} p-4`}>
              <div className="text-sm text-slate-500">Does it catch the wrong ones?</div>
              <div className="text-2xl font-bold text-slate-800">{percent(data.flag_recall)}</div>
              <p className="text-xs text-slate-500 mt-1">
                Of the images a reviewer flagged (and that are not fixed yet), the share that the AI admin
                did not verify.
              </p>
            </div>
          </div>
          <div className={`${CARD} overflow-hidden`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">A person</th>
                  <th className="text-right px-4 py-2 font-medium">AI: verify</th>
                  <th className="text-right px-4 py-2 font-medium">AI: flag</th>
                  <th className="text-right px-4 py-2 font-medium">AI: recheck</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                <tr>
                  <td className="px-4 py-2">verified the image</td>
                  <td className="px-4 py-2 text-right text-green-700 font-medium">{cell("verified", "verified")}</td>
                  <td className="px-4 py-2 text-right">{cell("verified", "flagged")}</td>
                  <td className="px-4 py-2 text-right">{cell("verified", "unsure")}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">flagged the image</td>
                  <td className="px-4 py-2 text-right text-red-700 font-medium">{cell("flagged", "verified")}</td>
                  <td className="px-4 py-2 text-right">{cell("flagged", "flagged")}</td>
                  <td className="px-4 py-2 text-right">{cell("flagged", "unsure")}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 mt-3">
            {data.compared} images compared so far. An image is counted when the AI admin checked it in a
            test run and a reviewer verified or flagged it afterwards, with the same boxes
            {data.stale ? ` (${data.stale} left out because the boxes changed)` : ""}. So these numbers fill
            up as your reviewers work.
          </p>
        </>
      )}
    </div>
  );
}
