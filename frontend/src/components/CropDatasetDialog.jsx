import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { cropsAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, Dialog, ErrorNote, INPUT, Spinner } from "./training/parts";

const STATUS_LABELS = {
  verified: "Verified",
  annotated: "Annotated",
  being_annotated: "Being annotated",
  inferred: "Not started",
};

function Section({ title, children }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-800 mb-2">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, help, children }) {
  return (
    <label className="block">
      <span className="block text-sm text-slate-700 mb-1">{label}</span>
      {children}
      {help && <span className="block text-xs text-slate-500 mt-1">{help}</span>}
    </label>
  );
}

// Make a classification batch from the boxes of a detection project.
// Each box is cut out of its image and saved as one small image with the class of the box.
export default function CropDatasetDialog({ project, onClose }) {
  const [options, setOptions] = useState(null);
  const [batchIds, setBatchIds] = useState([]);
  const [statuses, setStatuses] = useState(["verified"]);
  const [source, setSource] = useState("annotations");
  const [modelId, setModelId] = useState("");
  const [confidence, setConfidence] = useState("0.25");
  const [onlyWithoutBoxes, setOnlyWithoutBoxes] = useState(true);
  const [style, setStyle] = useState("padding");
  const [padding, setPadding] = useState("10");
  const [size, setSize] = useState("0");
  const [minSide, setMinSide] = useState("16");
  const [skipClasses, setSkipClasses] = useState([]);
  const [labelState, setLabelState] = useState("annotated");
  const [target, setTarget] = useState("new");
  const [projectName, setProjectName] = useState(`${project.name} crops`);
  const [batchName, setBatchName] = useState("Crops 1");
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    cropsAPI
      .options()
      .then(({ data }) => {
        if (!alive) return;
        setOptions(data);
        setBatchIds(data.batches.filter((b) => b.project_id === project.id).map((b) => b.id));
      })
      .catch((e) => alive && setError(apiErrorText(e, "The crop options could not be loaded.")));
    return () => {
      alive = false;
    };
  }, [project.id]);

  const batches = useMemo(
    () => (options ? options.batches.filter((b) => b.project_id === project.id) : []),
    [options, project.id],
  );

  // A changed option makes the old counts and samples wrong.
  const change = (setter) => (value) => {
    setter(value);
    setPreview(null);
  };
  const toggle = (list, setter, value) =>
    change(setter)(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const body = () => ({
    batch_ids: batchIds,
    statuses,
    source,
    model_id: source === "model" ? modelId : undefined,
    confidence,
    only_without_boxes: onlyWithoutBoxes,
    style,
    padding: Number(padding) / 100,
    size,
    min_side: minSide,
    skip_classes: skipClasses,
    label_state: labelState,
  });

  const run = async (kind) => {
    try {
      setBusy(kind);
      setError("");
      if (kind === "preview") {
        const { data } = await cropsAPI.preview(body());
        setPreview(data);
      } else {
        const { data } = await cropsAPI.create({
          options: body(),
          project_id: target === "new" ? undefined : target,
          project_name: target === "new" ? projectName : undefined,
          batch_name: batchName,
        });
        setResult(data);
      }
    } catch (e) {
      setError(apiErrorText(e, "The crops could not be made."));
    } finally {
      setBusy("");
    }
  };

  const fromModel = source === "model";
  const squareStyle = style === "square" || style === "letterbox";
  const canRun = batchIds.length > 0 && statuses.length > 0 && (!fromModel || modelId);

  if (result) {
    return (
      <Dialog
        title="Make classification data"
        onClose={onClose}
        footer={
          <button onClick={onClose} className={BUTTON_PRIMARY}>
            Close
          </button>
        }
      >
        <p className="text-sm text-slate-700">
          The crops are being made. They go into the batch "{result.batch_name}" of the project "
          {result.project_name}". This can take a few minutes for a big batch. The batch shows its progress.
        </p>
        <Link to={`/projects/${result.project_id}`} className="text-sm font-medium text-blue-700 hover:underline">
          Open the project "{result.project_name}"
        </Link>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Make classification data"
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose} className={BUTTON_SECONDARY}>
            Close
          </button>
          <button onClick={() => run("preview")} disabled={!canRun || !!busy} className={BUTTON_SECONDARY}>
            {busy === "preview" && <Loader2 className="w-4 h-4 animate-spin" />}
            Preview
          </button>
          <button
            onClick={() => run("create")}
            disabled={!canRun || !!busy || !batchName.trim()}
            className={BUTTON_PRIMARY}
          >
            {busy === "create" && <Loader2 className="w-4 h-4 animate-spin" />}
            Make crops
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600">
        Each box of "{project.name}" is cut out and saved as one small image with the class of the box. The
        crops go into a new batch of a classification project. The images here are not changed.
      </p>
      <ErrorNote>{error}</ErrorNote>
      {!options && !error && <Spinner />}

      {options && (
        <>
          <Section title="1. Which boxes">
            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
              {batches.map((b) => (
                <label key={b.id} className="flex items-center gap-2 px-3 py-1.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={batchIds.includes(b.id)}
                    onChange={() => toggle(batchIds, setBatchIds, b.id)}
                  />
                  <span className="flex-1 truncate">{b.name}</span>
                  <span className="text-xs text-slate-500">{b.images} images</span>
                </label>
              ))}
              {batches.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">This project has no batch.</p>}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {options.statuses.map((s) => (
                <label key={s} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={statuses.includes(s)}
                    onChange={() => toggle(statuses, setStatuses, s)}
                  />
                  {STATUS_LABELS[s] || s} images
                </label>
              ))}
            </div>
            <div className="space-y-1">
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  className="mt-1"
                  checked={!fromModel}
                  onChange={() => change(setSource)("annotations")}
                />
                <span>Use the boxes that are on the images</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  className="mt-1"
                  checked={fromModel}
                  onChange={() => {
                    change(setSource)("model");
                    if (statuses.length === 1 && statuses[0] === "verified") setStatuses(["inferred"]);
                    setLabelState("draft");
                  }}
                />
                <span>Run a model to find the boxes (for images that are not annotated)</span>
              </label>
            </div>
            {fromModel && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Model">
                  <select value={modelId} onChange={(e) => change(setModelId)(e.target.value)} className={INPUT}>
                    <option value="">Pick a model</option>
                    {options.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Confidence" help="Boxes the model is less sure about are left out.">
                  <input
                    type="number"
                    min="0.01"
                    max="1"
                    step="0.05"
                    value={confidence}
                    onChange={(e) => change(setConfidence)(e.target.value)}
                    className={INPUT}
                  />
                </Field>
                <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={onlyWithoutBoxes}
                    onChange={(e) => change(setOnlyWithoutBoxes)(e.target.checked)}
                  />
                  Only images that have no box yet
                </label>
              </div>
            )}
          </Section>

          <Section title="2. How to cut">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {options.styles.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => change(setStyle)(s.key)}
                  aria-pressed={style === s.key}
                  className={`text-left rounded-lg border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    style === s.key ? "border-blue-600 bg-blue-50" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <span className="block text-sm font-medium text-slate-800">{s.label}</span>
                  <span className="block text-xs text-slate-500">{s.help}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {style !== "tight" && (
                <Field label="Padding (%)" help="Part of the box size added on each side.">
                  <input
                    type="number"
                    min="0"
                    max="200"
                    value={padding}
                    onChange={(e) => change(setPadding)(e.target.value)}
                    className={INPUT}
                  />
                </Field>
              )}
              {squareStyle && (
                <Field label="Result size (pixels)" help="Every crop is resized to this side. 0 keeps its own size.">
                  <input
                    type="number"
                    min="0"
                    max="4096"
                    value={size}
                    onChange={(e) => change(setSize)(e.target.value)}
                    className={INPUT}
                  />
                </Field>
              )}
              <Field label="Smallest box (pixels)" help="Boxes with a shorter side than this are left out.">
                <input
                  type="number"
                  min="1"
                  value={minSide}
                  onChange={(e) => change(setMinSide)(e.target.value)}
                  className={INPUT}
                />
              </Field>
            </div>
          </Section>

          {preview && (
            <Section title="Preview">
              <p className="text-sm text-slate-700">
                {preview.images} image{preview.images === 1 ? "" : "s"}
                {preview.boxes !== null
                  ? `, ${preview.boxes} boxes to cut. Untick a class to leave it out.`
                  : ". The number of boxes is only known after the model ran."}
              </p>
              {preview.classes.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {preview.classes.map((c) => (
                    <label key={c.name} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={!skipClasses.includes(c.name)}
                        onChange={() =>
                          setSkipClasses(
                            skipClasses.includes(c.name)
                              ? skipClasses.filter((n) => n !== c.name)
                              : [...skipClasses, c.name],
                          )
                        }
                      />
                      {c.name}
                      {c.boxes !== null && <span className="text-xs text-slate-500">({c.boxes})</span>}
                    </label>
                  ))}
                </div>
              )}
              {preview.samples.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {preview.samples.map((s, i) => (
                    <figure key={i} className="w-24">
                      <img
                        src={s.image}
                        alt={`Sample crop of class ${s.class}`}
                        className="w-24 h-24 object-contain rounded border border-slate-200 bg-slate-100"
                      />
                      <figcaption className="text-xs text-slate-600 truncate">
                        {s.class}, {s.width}x{s.height}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </Section>
          )}

          <Section title="3. Where to save">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Project">
                <select value={target} onChange={(e) => setTarget(e.target.value)} className={INPUT}>
                  <option value="new">A new classification project</option>
                  {options.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              {target === "new" && (
                <Field label="Name of the new project">
                  <input value={projectName} onChange={(e) => setProjectName(e.target.value)} className={INPUT} />
                </Field>
              )}
              <Field label="Name of the new batch">
                <input value={batchName} onChange={(e) => setBatchName(e.target.value)} className={INPUT} />
              </Field>
              <Field
                label="The class of a crop is"
                help={
                  labelState === "annotated"
                    ? "The crops count as annotated and wait for verification."
                    : "The crops count as not started. An annotator confirms or changes each class."
                }
              >
                <select value={labelState} onChange={(e) => setLabelState(e.target.value)} className={INPUT}>
                  <option value="annotated">Final, ready for verification</option>
                  <option value="draft">A first draft</option>
                </select>
              </Field>
            </div>
          </Section>
        </>
      )}
    </Dialog>
  );
}
