import { useCallback, useEffect, useMemo, useState } from "react";
import { aiAdminAPI } from "../../services/api";
import { canvasStyles } from "./verdicts";

const NOTHING = { boxStyles: null, ghosts: null };

// What the AI admin did to one image, for the annotation screen.
// Returns { data, styles: { boxStyles, ghosts }, reload }. "data" is null until loaded, and
// stays null when the request fails. A new "refreshKey" asks again.
export function useAIOverlay(imageId, refreshKey = "") {
  const [loaded, setLoaded] = useState({ imageId: null, data: null });
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!imageId) return undefined;
    let alive = true;
    aiAdminAPI
      .overlay(imageId)
      .then(({ data }) => alive && setLoaded({ imageId, data }))
      // The highlights are an extra. The annotation screen works without them.
      .catch(() => alive && setLoaded({ imageId, data: null }));
    return () => {
      alive = false;
    };
  }, [imageId, refreshKey, turn]);

  const reload = useCallback(() => setTurn((n) => n + 1), []);

  // An answer for another image is never shown on this one.
  const data = loaded.imageId === imageId ? loaded.data : null;
  const styles = useMemo(() => (data && data.current ? canvasStyles(data.boxes, data.fixes) : NOTHING), [data]);
  return { data, styles, reload };
}
