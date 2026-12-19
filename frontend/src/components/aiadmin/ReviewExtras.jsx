import { useCallback, useState } from "react";
import { aiAdminAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { CARD, ErrorNote, Spinner } from "../training/parts";
import { usePolling } from "../training/usePolling";
import { TicketCard } from "./ReviewView";

// The tickets annotators raised against the AI admin. "onOpen" shows the image of a ticket.
export function TicketList({ onOpen, onChanged }) {
  const [show, setShow] = useState("open");
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await aiAdminAPI.tickets({ status: show });
      setTickets(data.results);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The tickets could not be loaded."));
    }
  }, [show]);
  usePolling(load, 10000, true, show);

  return (
    <div className="max-w-3xl">
      <p className="text-sm text-slate-600 mb-3">
        An annotator raises a ticket when they think the AI admin was wrong about a box. Look at the image, then
        decide who is right. The annotator is told the result.
      </p>
      <div className="flex gap-1 mb-3">
        {[
          ["open", "Open"],
          ["closed", "Closed"],
        ].map(([value, label]) => (
          <button
            key={value}
            onClick={() => setShow(value)}
            aria-pressed={show === value}
            className={`px-3 py-1.5 rounded-lg text-sm border ${
              show === value ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      {tickets === null ? (
        <Spinner />
      ) : tickets.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-slate-500`}>
          {show === "open" ? "No open tickets." : "No closed tickets yet."}
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              onOpen={ticket.decision ? () => onOpen(ticket.decision) : null}
              onResolved={() => {
                load();
                if (onChanged) onChanged();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Number({ label, value }) {
  return (
    <div className={`${CARD} px-3 py-2`}>
      <div className="text-xl font-bold text-slate-800">{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

// The numbers of the AI admin, and per annotator what it found in their work.
export function StatsPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const { data: fresh } = await aiAdminAPI.stats();
      setData(fresh);
      setError("");
    } catch (e) {
      setError(apiErrorText(e, "The numbers could not be loaded."));
    }
  }, []);
  usePolling(load, 15000);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner />;
  const ai = data.ai;
  return (
    <div className="max-w-4xl space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Number label="Images checked" value={ai.checked} />
        <Number label="Called verified" value={ai.verified} />
        <Number label="Called wrong" value={ai.flagged} />
        <Number label="Not sure" value={ai.unsure} />
        <Number label="Results you accepted" value={ai.applied} />
        <Number label="Boxes fixed" value={ai.boxes_fixed} />
        <Number label="Fixes reverted" value={ai.fixes_reverted} />
        <Number label="Tickets where it was wrong" value={`${ai.tickets_ai_wrong} of ${ai.tickets_ai_wrong + ai.tickets_ai_right}`} />
      </div>
      {data.annotators.length > 0 && (
        <div className={`${CARD} overflow-hidden`}>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2 font-medium">Annotator</th>
                <th className="text-right px-4 py-2 font-medium">Boxes fixed by AI Admin</th>
                <th className="text-right px-4 py-2 font-medium">Images flagged by AI Admin</th>
                <th className="text-right px-4 py-2 font-medium">Tickets raised</th>
                <th className="text-right px-4 py-2 font-medium">Tickets won</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {data.annotators.map((a) => (
                <tr key={a.user}>
                  <td className="px-4 py-2">{a.username}</td>
                  <td className="px-4 py-2 text-right">{a.boxes_fixed}</td>
                  <td className="px-4 py-2 text-right">{a.images_flagged}</td>
                  <td className="px-4 py-2 text-right">{a.tickets}</td>
                  <td className="px-4 py-2 text-right">{a.tickets_won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
