import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { aiAdminAPI, notificationsAPI } from "../services/api";
import { usePolling } from "./training/usePolling";

function when(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 60 / 24)} d ago`;
}

// The bell in the sidebar: messages for this user, for example "AI Admin fixed a box on
// your image". A click on a message opens the image.
//   collapsed: the sidebar shows icons only.  isAdmin: admins get no "your work" line.
export default function NotificationBell({ collapsed, isAdmin }) {
  const navigate = useNavigate();
  const [data, setData] = useState({ unread: 0, results: [] });
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState(null);
  const box = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data: fresh } = await notificationsAPI.list();
      setData(fresh);
    } catch {
      // The bell is an extra. A failed check is tried again at the next turn.
    }
  }, []);
  usePolling(load, 30000);

  // An annotator also sees what the AI admin found in their own work.
  useEffect(() => {
    if (!open || isAdmin) return;
    aiAdminAPI
      .stats()
      .then(({ data: stats }) => setMine(stats.annotators[0] || null))
      .catch(() => setMine(null));
  }, [open, isAdmin]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (box.current && !box.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const read = async (body) => {
    try {
      const { data: fresh } = await notificationsAPI.read(body);
      setData(fresh);
    } catch {
      // Left unread. It can be tried again.
    }
  };

  const openOne = (item) => {
    if (!item.read) read({ ids: [item.id] });
    setOpen(false);
    if (item.training_run) navigate(`/training/runs/${item.training_run}`);
    else if (item.image && item.batch) navigate(`/annotate/${item.batch}/${item.image}`);
  };

  return (
    <div ref={box} className="relative mb-1">
      <button
        onClick={() => setOpen(!open)}
        className={`relative flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors ${
          collapsed ? "justify-center" : ""
        }`}
        title={collapsed ? "Notifications" : ""}
        aria-expanded={open}
      >
        <Bell className="w-5 h-5" />
        {!collapsed && <span className="text-sm">Notifications</span>}
        {data.unread > 0 && (
          <span
            className={`min-w-[1.25rem] px-1 rounded-full bg-sky-500 text-white text-[11px] font-semibold text-center ${
              collapsed ? "absolute top-1 right-1" : "ml-auto"
            }`}
          >
            {data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute bottom-0 left-full ml-2 w-80 max-h-[70vh] flex flex-col rounded-xl bg-white text-slate-800 shadow-2xl border border-slate-200 z-50">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
            <h2 className="font-semibold flex-1">Notifications</h2>
            {data.unread > 0 && (
              <button onClick={() => read({ all: true })} className="text-xs text-blue-700 hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          {mine && (
            <p className="px-4 py-2 text-xs text-slate-600 bg-sky-50 border-b border-sky-100">
              AI Admin fixed {mine.boxes_fixed} of your boxes and flagged {mine.images_flagged} of your images. You
              raised {mine.tickets} ticket{mine.tickets === 1 ? "" : "s"} and won {mine.tickets_won}.
            </p>
          )}
          <div className="overflow-y-auto">
            {data.results.length === 0 && <p className="px-4 py-6 text-sm text-slate-500 text-center">Nothing yet.</p>}
            {data.results.map((item) => (
              <button
                key={item.id}
                onClick={() => openOne(item)}
                className={`w-full text-left px-4 py-2.5 border-b border-slate-100 hover:bg-slate-50 ${item.read ? "" : "bg-sky-50/60"}`}
              >
                <span className="flex items-start gap-2">
                  {!item.read && <span className="mt-1.5 w-2 h-2 rounded-full bg-sky-500 flex-shrink-0" />}
                  <span className="text-sm break-words">{item.text}</span>
                </span>
                <span className="block text-xs text-slate-400 mt-0.5">{when(item.created_at)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
