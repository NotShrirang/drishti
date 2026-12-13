import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { batchesAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import Annotate from "./Annotate";
import Classify from "./Classify";

// Opens the right work screen for a batch: boxes (Annotate) for a detection project,
// one class per image (Classify) for a classification project.
export default function AnnotateRoute() {
  const { batchId } = useParams();
  // The answer is kept with its batch id, so a link to another batch never shows the old one.
  const [loaded, setLoaded] = useState({ id: null, batch: null, error: "" });

  useEffect(() => {
    let alive = true;
    batchesAPI
      .getById(batchId)
      .then((res) => alive && setLoaded({ id: batchId, batch: res.data, error: "" }))
      .catch(
        (err) =>
          alive &&
          setLoaded({ id: batchId, batch: null, error: apiErrorText(err, "Could not open this batch.") }),
      );
    return () => {
      alive = false;
    };
  }, [batchId]);

  const batch = loaded.id === batchId ? loaded.batch : null;
  const error = loaded.id === batchId ? loaded.error : "";

  if (error) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-2 text-slate-600">
        <div>{error}</div>
        <Link to="/projects" className="text-blue-600 hover:underline text-sm">
          Back to projects
        </Link>
      </div>
    );
  }
  if (!batch) {
    return <div className="h-screen flex items-center justify-center text-slate-500">Loading...</div>;
  }
  return batch.task_type === "classification" ? <Classify batch={batch} /> : <Annotate />;
}
