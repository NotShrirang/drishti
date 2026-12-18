import { useCallback, useState } from "react";
import { aiAdminAPI } from "../../services/api";
import { usePolling } from "../training/usePolling";

// Which images of a batch the AI admin is on right now: { image id: [work place numbers] }.
// Like the marker that shows where another editor is in a shared document.
// "enabled" must be false for users who are not admins: the server refuses them.
export function useAIPresence(batchId, enabled) {
  const [where, setWhere] = useState({});

  const load = useCallback(async () => {
    if (!enabled || !batchId) return;
    try {
      const { data } = await aiAdminAPI.presence(batchId);
      const next = {};
      data.slots.forEach((slot) => {
        (next[slot.image] = next[slot.image] || []).push(slot.slot);
      });
      // Keep the same object when nothing moved, so the page does not draw again for nothing.
      setWhere((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      // The marker is a nice extra. A failed call must never disturb the page.
    }
  }, [batchId, enabled]);
  usePolling(load, 2000, Boolean(enabled && batchId), String(batchId));

  return where;
}
