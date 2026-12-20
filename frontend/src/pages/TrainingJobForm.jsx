import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, Play, Save } from "lucide-react";
import { trainingAPI } from "../services/api";
import { apiErrorText } from "../utils/apiError";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  ErrorNote,
  INPUT,
  Spinner,
} from "../components/training/parts";
import { extraToText, formatNumber, startModelGroups } from "../components/training/status";

const STATUS_LABELS = {
  verified: "Verified",
  annotated: "Annotated, not verified yet",
  being_annotated: "In progress",
  inferred: "Not started (model boxes only)",
};

function Section({ title, hint, children }) {
  return (
    <section className={`${CARD} p-5`}>
      <h2 className="font-semibold text-slate-800">{title}</h2>
      {hint && <p className="text-sm text-slate-500 mt-0.5">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Label({ children, optional }) {
  return (
    <span className="block text-sm font-medium text-slate-700 mb-1">
      {children}
      {optional && <span className="text-slate-400 font-normal"> (optional)</span>}
    </span>
  );
}

// The form state from a stored config.
function formFromConfig(config, job) {
  const data = config.data || {};
  const split = data.split || {};
  const classEdits = {};
  Object.entries(data.class_map || {}).forEach(([name, target]) => {
    classEdits[name] = { keep: target !== null, target: target === null ? name : target };
  });
  return {
    name: job?.name || "",
    description: job?.description || "",
    // "detect" (boxes) or "classify" (one class per image). It never changes for a saved job.
    task: data.task || "detect",
    projectIds: data.project_ids || [],
    batchIds: data.batch_ids || [],
    statuses: data.statuses || ["verified"],
    splitMode: split.mode || "ratio",
    valRatio: String(split.val_ratio ?? 0.1),
    splitSeed: String(split.seed ?? 0),
    valBatchIds: split.val_batch_ids || [],
    includeEmpty: data.include_empty !== false,
    minTrainImages: String(data.min_train_images ?? 0),
    maxTrainImages: String(data.max_train_images ?? 0),
    maxValImages: String(data.max_val_images ?? 0),
    // Set in the data flow of the job page. The form only carries them along.
    batchRules: data.batch_rules || {},
    classEdits,
    base: config.model?.base || "yolo11m.pt",
    gpuCount: job?.gpu_count || 1,
    priority: String(job?.priority ?? 0),
    params: { ...(config.params || {}) },
    extra: extraToText(config.extra),
  };
}

function dataForPreview(form) {
  return {
    task: form.task,
    project_ids: form.projectIds,
    batch_ids: form.batchIds,
    statuses: form.statuses,
    split:
      form.splitMode === "batch"
        ? { mode: "batch", val_batch_ids: form.valBatchIds }
        : { mode: "ratio", val_ratio: form.valRatio, seed: form.splitSeed },
    include_empty: form.includeEmpty,
    min_train_images: form.task === "classify" ? Number(form.minTrainImages) || 0 : 0,
    max_train_images: form.task === "classify" ? Number(form.maxTrainImages) || 0 : 0,
    max_val_images: form.task === "classify" ? Number(form.maxValImages) || 0 : 0,
    batch_rules: form.batchRules || {},
  };
}

// Only the classes that change: a new name, or null for a dropped class.
function classMapOf(form) {
  const map = {};
  Object.entries(form.classEdits).forEach(([name, edit]) => {
    if (!edit.keep) map[name] = null;
    else if (edit.target.trim() !== name) map[name] = edit.target.trim();
  });
  return map;
}

function toggle(list, value) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function sameValue(a, b) {
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  if (a === "" || a === null || a === undefined) return false;
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  return String(a) === String(b);
}

function ParamField({ spec, value, onChange }) {
  const changed = !sameValue(value, spec.default);
  const id = `param-${spec.key}`;
  let field;
  if (spec.type === "bool") {
    field = (
      <label htmlFor={id} className="inline-flex items-center gap-2 py-2 cursor-pointer">
        <input
          id={id}
          type="checkbox"
          checked={!!value}
          onChange={(e) => onChange(e.target.checked)}
          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <span className="text-sm text-slate-700">{value ? "On" : "Off"}</span>
      </label>
    );
  } else if (spec.type === "choice") {
    field = (
      <select id={id} value={value ?? spec.default} onChange={(e) => onChange(e.target.value)} className={INPUT}>
        {spec.choices.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  } else {
    field = (
      <input
        id={id}
        type="number"
        step={spec.type === "int" ? 1 : "any"}
        min={spec.min}
        max={spec.max}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT}
      />
    );
  }
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <label htmlFor={id} className="text-sm font-medium text-slate-700">
          {spec.label}
        </label>
        {changed && (
          <button
            type="button"
            onClick={() => onChange(spec.default)}
            className="text-xs text-blue-600 hover:text-blue-800 hover:underline focus:outline-none focus-visible:underline whitespace-nowrap"
          >
            Reset to default
          </button>
        )}
      </div>
      {field}
      {spec.help && <p className="text-xs text-slate-500 mt-1">{spec.help}</p>}
    </div>
  );
}

export default function TrainingJobForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  // A new job: /training/jobs/new?kind=classify makes a classifier. A saved job keeps its kind.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantedTemplate = searchParams.get("kind") === "classify" ? "yolo_classify" : "yolo_detect";
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [saving, setSaving] = useState("");
  const [saveError, setSaveError] = useState("");
  const [openProjects, setOpenProjects] = useState([]);

  const set =(patch) => setForm((old) => ({ ...old, ...patch }));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        // The job first: its kind decides which projects and start models are offered.
        const jobResponse = isEdit ? await trainingAPI.getJob(id) : null;
        const optionsResponse = await trainingAPI.options(
          jobResponse ? jobResponse.data.template : wantedTemplate,
        );
        if (!alive) return;
        const opts = optionsResponse.data;
        setOptions(opts);
        setPreview(null);
        const loaded = jobResponse
          ? formFromConfig(jobResponse.data.config || opts.default_config, jobResponse.data)
          : formFromConfig(opts.default_config, null);
        setForm(loaded);
        // Show the batches of a project when some of them are ticked one by one.
        setOpenProjects(
          opts.projects
            .filter((p) => p.batches.some((b) => loaded.batchIds.includes(b.id)))
            .map((p) => p.id),
        );
      } catch (e) {
        if (alive) setLoadError(apiErrorText(e, "Could not load the form. Check your connection and reload."));
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [id, isEdit, wantedTemplate]);

  // The preview follows the data choices, half a second after the last change.
  const previewKey = form ? JSON.stringify(dataForPreview(form)) : "";
  const hasData = form ? form.projectIds.length + form.batchIds.length > 0 : false;
  useEffect(() => {
    if (!previewKey || !hasData) return undefined;
    let alive = true;
    const timer = setTimeout(async () => {
      setPreviewBusy(true);
      try {
        const response = await trainingAPI.preview(JSON.parse(previewKey));
        if (!alive) return;
        setPreview(response.data);
        setPreviewError("");
      } catch (e) {
        if (!alive) return;
        setPreviewError(apiErrorText(e, "Could not count the data."));
      } finally {
        if (alive) setPreviewBusy(false);
      }
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [previewKey, hasData]);

  // Every batch that the current choice covers, for the validation batch picker.
  const coveredBatches = useMemo(() => {
    if (!options || !form) return [];
    const rows = [];
    options.projects.forEach((project) => {
      project.batches.forEach((batch) => {
        if (form.projectIds.includes(project.id) || form.batchIds.includes(batch.id)) {
          rows.push({ ...batch, project: project.name });
        }
      });
    });
    return rows;
  }, [options, form]);

  if (loadError) {
    return (
      <div className="p-6">
        <ErrorNote>{loadError}</ErrorNote>
      </div>
    );
  }
  if (!options || !form) return <Spinner />;

  const paramGroups = [];
  options.params.forEach((spec) => {
    let group = paramGroups.find((g) => g.name === spec.group);
    if (!group) {
      group = { name: spec.group, specs: [] };
      paramGroups.push(group);
    }
    group.specs.push(spec);
  });

  const classify = form.task === "classify";

  const knownBases = [
    ...options.base_models,
    ...options.uploaded_models,
    ...options.run_models,
  ].map((m) => m.value);

  const classEditOf = (name) => form.classEdits[name] || { keep: true, target: name };
  const setClassEdit = (name, patch) =>
    set({ classEdits: { ...form.classEdits, [name]: { ...classEditOf(name), ...patch } } });

  // The class list of the model, after drops, renames and merges.
  const modelClasses = [];
  (preview?.classes || []).forEach((c) => {
    const edit = classEditOf(c.name);
    const target = edit.target.trim();
    if (edit.keep && target && !modelClasses.includes(target)) modelClasses.push(target);
  });

  const payload = () => ({
    // Only read when the job is created. A saved job keeps its kind.
    template: form.task === "classify" ? "yolo_classify" : "yolo_detect",
    name: form.name,
    description: form.description,
    gpu_count: form.gpuCount,
    priority: form.priority,
    config: {
      data: { ...dataForPreview(form), class_map: classMapOf(form) },
      model: { base: form.base },
      params: form.params,
      extra: form.extra,
    },
  });

  const save = async (andRun) => {
    setSaving(andRun ? "run" : "save");
    setSaveError("");
    let jobId = id;
    try {
      const response = isEdit
        ? await trainingAPI.updateJob(id, payload())
        : await trainingAPI.createJob(payload());
      jobId = response.data.id;
    } catch (e) {
      setSaveError(apiErrorText(e, "Could not save the job. Try again."));
      setSaving("");
      return;
    }
    if (!andRun) {
      navigate(`/training/jobs/${jobId}`);
      return;
    }
    try {
      const run = await trainingAPI.runJob(jobId);
      navigate(`/training/runs/${run.data.id}`);
    } catch (e) {
      // The job is saved. Only the run did not start.
      navigate(`/training/jobs/${jobId}`, {
        state: { error: apiErrorText(e, "The job is saved, but the run could not start.") },
      });
    }
  };

  return (
    <div className="p-6 max-w-5xl">
      <nav className="flex items-center gap-1 text-sm text-slate-500 mb-3" aria-label="Breadcrumb">
        <Link to="/training" className="hover:text-blue-700 focus:outline-none focus-visible:underline">
          Training
        </Link>
        <ChevronRight className="w-4 h-4" />
        <span className="text-slate-800">{isEdit ? "Edit job" : "New job"}</span>
      </nav>
      <h1 className="text-2xl font-bold text-slate-800 mb-5">
        {isEdit ? `Edit "${form.name}"` : "New training job"}
      </h1>

      <div className="space-y-5">
        <Section
          title="Kind of model"
          hint={isEdit ? "The kind of a saved job can not be changed. Make a new job for the other kind." : ""}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {options.templates.map((template) => {
              const on = (template.task || "detect") === form.task;
              return (
                <button
                  key={template.key}
                  type="button"
                  disabled={isEdit}
                  aria-pressed={on}
                  onClick={() => {
                    if (on) return;
                    // The other kind has other projects and defaults, so the form starts again.
                    setForm(null);
                    setSearchParams(template.task === "classify" ? { kind: "classify" } : {}, { replace: true });
                  }}
                  className={`text-left rounded-lg border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed ${
                    on ? "border-blue-600 bg-blue-50" : "border-slate-200 hover:border-slate-300 disabled:opacity-50"
                  }`}
                >
                  <span className="block text-sm font-medium text-slate-800">{template.label}</span>
                  <span className="block text-xs text-slate-500">{template.description}</span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section title="Name and description">
          <label className="block">
            <Label>Name</Label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="AMM detector, yolo11m"
              className={INPUT}
              autoFocus={!isEdit}
            />
          </label>
          <label className="block">
            <Label optional>Description</Label>
            <textarea
              value={form.description}
              onChange={(e) => set({ description: e.target.value })}
              rows={2}
              className={INPUT}
            />
          </label>
        </Section>

        <Section
          title="Data"
          hint="Pick what to train on. Each run takes a fresh snapshot, so new verified images are included."
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-4">
              <div>
                <Label>Projects and batches</Label>
                {options.projects.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    There is no detection project yet.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-lg max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {options.projects.map((project) => {
                      const whole = form.projectIds.includes(project.id);
                      return (
                        <div key={project.id}>
                          <div className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50">
                            <button
                              type="button"
                              onClick={() => setOpenProjects((old) => toggle(old, project.id))}
                              aria-expanded={openProjects.includes(project.id)}
                              aria-label={`Show the batches of ${project.name}`}
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 flex-shrink-0"
                            >
                              <ChevronRight
                                className={`w-4 h-4 transition-transform ${openProjects.includes(project.id) ? "rotate-90" : ""}`}
                              />
                            </button>
                            <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={whole}
                                onChange={() => set({ projectIds: toggle(form.projectIds, project.id) })}
                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 flex-shrink-0"
                              />
                              <span className="text-sm font-medium text-slate-800 truncate">
                                {project.name}
                              </span>
                            </label>
                            <span className="text-xs text-slate-500 whitespace-nowrap">
                              {project.batches.length} {project.batches.length === 1 ? "batch" : "batches"}
                            </span>
                          </div>
                          {openProjects.includes(project.id) && (
                          <div className="pl-11 pr-3 pb-2 space-y-1">
                            {project.batches.length === 0 && (
                              <p className="text-xs text-slate-400 py-1">No batches.</p>
                            )}
                            {project.batches.map((batch) => (
                              <label
                                key={batch.id}
                                className={`flex items-center gap-2 py-1 text-sm ${whole ? "text-slate-400" : "text-slate-700 cursor-pointer"}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={whole || form.batchIds.includes(batch.id)}
                                  disabled={whole}
                                  onChange={() => set({ batchIds: toggle(form.batchIds, batch.id) })}
                                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                                <span className="truncate">{batch.name}</span>
                                <span className="ml-auto text-xs text-slate-500 whitespace-nowrap tabular-nums">
                                  {formatNumber(batch.verified_images)} of {formatNumber(batch.total_images)} verified
                                </span>
                              </label>
                            ))}
                          </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  A ticked project also covers batches added to it later.
                </p>
              </div>

              <fieldset>
                <legend className="text-sm font-medium text-slate-700 mb-1">
                  Use images with these statuses
                </legend>
                <div className="space-y-1">
                  {options.statuses.map((status) => (
                    <label key={status} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.statuses.includes(status)}
                        onChange={() => set({ statuses: toggle(form.statuses, status) })}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      {classify && status === "inferred"
                        ? "Not started (draft class only)"
                        : STATUS_LABELS[status] || status}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-medium text-slate-700 mb-1">
                  Validation images
                </legend>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="split-mode"
                      checked={form.splitMode === "ratio"}
                      onChange={() => set({ splitMode: "ratio" })}
                      className="w-4 h-4 border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    A share of all images
                  </label>
                  {form.splitMode === "ratio" && (
                    <div className="grid grid-cols-2 gap-3 pl-6">
                      <label className="block">
                        <span className="block text-xs text-slate-500 mb-1">Validation share (0 to 1)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="0.99"
                          value={form.valRatio}
                          onChange={(e) => set({ valRatio: e.target.value })}
                          className={INPUT}
                        />
                      </label>
                      <label className="block">
                        <span className="block text-xs text-slate-500 mb-1">Split seed</span>
                        <input
                          type="number"
                          step="1"
                          value={form.splitSeed}
                          onChange={(e) => set({ splitSeed: e.target.value })}
                          className={INPUT}
                        />
                      </label>
                      <p className="col-span-2 text-xs text-slate-500">
                        The same seed puts the same images into validation every time.
                      </p>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="split-mode"
                      checked={form.splitMode === "batch"}
                      onChange={() => set({ splitMode: "batch" })}
                      className="w-4 h-4 border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Whole batches
                  </label>
                  {form.splitMode === "batch" && (
                    <div className="pl-6">
                      {coveredBatches.length === 0 ? (
                        <p className="text-xs text-slate-500">Pick the data first.</p>
                      ) : (
                        <div className="border border-slate-200 rounded-lg max-h-44 overflow-y-auto p-2 space-y-1">
                          {coveredBatches.map((batch) => (
                            <label key={batch.id} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={form.valBatchIds.includes(batch.id)}
                                onChange={() => set({ valBatchIds: toggle(form.valBatchIds, batch.id) })}
                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span className="truncate">{batch.name}</span>
                              <span className="ml-auto text-xs text-slate-500 truncate max-w-[40%]">{batch.project}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-slate-500 mt-1">
                        Ticked batches are used for validation only. The rest is for training.
                      </p>
                    </div>
                  )}
                </div>
              </fieldset>

              {classify ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">Images with no class are always left out.</p>
                  <label className="block text-sm text-slate-700">
                    Fill small classes up to
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={form.minTrainImages}
                      onChange={(e) => set({ minTrainImages: e.target.value })}
                      className="ml-2 w-24 px-2 py-1 border border-slate-300 rounded-md text-sm"
                    />
                    <span className="ml-1">training images</span>
                    <span className="block text-xs text-slate-500 mt-1">
                      A class with fewer training images gets changed copies of its images
                      (flipped, turned, zoomed, other colours) until it has this many. Validation
                      images are never copied. 0 is off.
                    </span>
                  </label>
                  <label className="block text-sm text-slate-700">
                    Cap large classes at
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={form.maxTrainImages}
                      onChange={(e) => set({ maxTrainImages: e.target.value })}
                      className="ml-2 w-24 px-2 py-1 border border-slate-300 rounded-md text-sm"
                    />
                    <span className="ml-1">training images</span>
                    <span className="block text-xs text-slate-500 mt-1">
                      A class with more training images keeps a random set of this many, so it
                      does not drown out the small classes. 0 is off.
                    </span>
                  </label>
                  <label className="block text-sm text-slate-700">
                    Cap validation per class at
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={form.maxValImages}
                      onChange={(e) => set({ maxValImages: e.target.value })}
                      className="ml-2 w-24 px-2 py-1 border border-slate-300 rounded-md text-sm"
                    />
                    <span className="ml-1">validation images</span>
                    <span className="block text-xs text-slate-500 mt-1">
                      A class with more validation images keeps a random set of this many. Then one
                      big class does not decide the accuracy, the best epoch and the early stop.
                      Small classes keep all theirs. 0 is off.
                    </span>
                  </label>
                </div>
              ) : (
                <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.includeEmpty}
                    onChange={(e) => set({ includeEmpty: e.target.checked })}
                    className="w-4 h-4 mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    Keep images with no boxes
                    <span className="block text-xs text-slate-500">
                      They teach the model what background looks like.
                    </span>
                  </span>
                </label>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 self-start" aria-live="polite">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-800">What this selects now</h3>
                {previewBusy && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
              </div>
              {!hasData ? (
                <p className="text-sm text-slate-500">
                  Tick a project or a batch to see the counts.
                </p>
              ) : previewError ? (
                <ErrorNote>{previewError}</ErrorNote>
              ) : !preview ? (
                <p className="text-sm text-slate-500">Counting.</p>
              ) : (
                <>
                  <dl className="grid grid-cols-3 gap-2 mb-4">
                    {[
                      ["Images", preview.images],
                      ["Train", preview.train_images],
                      ["Validation", preview.val_images],
                    ].map(([label, value]) => (
                      <div key={label} className="bg-white border border-slate-200 rounded-lg p-2">
                        <dd className="text-lg font-semibold text-slate-800 tabular-nums">
                          {formatNumber(value)}
                        </dd>
                        <dt className="text-xs text-slate-500">{label}</dt>
                      </div>
                    ))}
                  </dl>
                  {preview.images === 0 && (
                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 mb-3">
                      No image matches. Check the statuses.
                    </p>
                  )}
                  <h4 className="text-sm font-medium text-slate-700 mb-1">Classes</h4>
                  <p className="text-xs text-slate-500 mb-2">
                    Untick a class to leave it out. Give two classes the same
                    name to merge them.
                  </p>
                  {preview.classes.length === 0 ? (
                    <p className="text-sm text-slate-500">These batches have no classes.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {preview.classes.map((c) => {
                        const edit = classEditOf(c.name);
                        return (
                          <div key={c.name} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={edit.keep}
                              onChange={(e) => setClassEdit(c.name, { keep: e.target.checked })}
                              aria-label={`Use class ${c.name}`}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 flex-shrink-0"
                            />
                            <span
                              className={`text-sm w-28 truncate flex-shrink-0 ${edit.keep ? "text-slate-800" : "text-slate-400 line-through"}`}
                              title={c.name}
                            >
                              {c.name}
                            </span>
                            <input
                              type="text"
                              value={edit.target}
                              disabled={!edit.keep}
                              onChange={(e) => setClassEdit(c.name, { target: e.target.value })}
                              aria-label={`Name of ${c.name} in the model`}
                              className={`${INPUT} !py-1 min-w-0`}
                            />
                            <span className="text-xs text-slate-500 tabular-nums w-20 text-right flex-shrink-0">
                              {formatNumber(c.boxes)} {classify ? "images" : "boxes"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {preview.classes.length > 0 && (
                    <p className="text-xs text-slate-600 mt-3">
                      The model gets {modelClasses.length}{" "}
                      {modelClasses.length === 1 ? "class" : "classes"}
                      {modelClasses.length > 0 ? `: ${modelClasses.join(", ")}` : ""}.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </Section>

        <Section title="Model" hint="The weights the training starts from.">
          <label className="block max-w-md">
            <Label>Start model</Label>
            <select value={form.base} onChange={(e) => set({ base: e.target.value })} className={INPUT}>
              {!knownBases.includes(form.base) && (
                <option value={form.base}>{form.base} (not in the list any more)</option>
              )}
              {startModelGroups(options).map(([label, list]) => (
                <optgroup key={label} label={label}>
                  {list.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <span className="block text-xs text-slate-500 mt-1">
              {classify
                ? "YOLO, or a torchvision network with its ImageNet weights. A torchvision network keeps its body and gets the YOLO classification head, so the numbers on the run page are the same. A standard model is downloaded the first time it is used."
                : "n is the smallest and fastest, x the largest. A standard model is downloaded the first time it is used."}
            </span>
          </label>
        </Section>

        <Section title="Compute">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
            <label className="block">
              <Label>GPUs</Label>
              <select value={form.gpuCount} onChange={(e) => set({ gpuCount: Number(e.target.value) })} className={INPUT}>
                {Array.from({ length: Math.max(options.max_gpus, form.gpuCount) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <Label>Priority</Label>
              <input type="number" step="1" value={form.priority} onChange={(e) => set({ priority: e.target.value })} className={INPUT} />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            A run waits in the queue until this many GPUs are free. A higher
            priority starts earlier.
          </p>
        </Section>

        <Section title="Parameters">
          {paramGroups.map((group, i) => (
            <details key={group.name} open={i === 0} className="group border border-slate-200 rounded-lg">
              <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer list-none font-medium text-slate-800 hover:bg-slate-50 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                <ChevronRight className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-90" />
                {group.name}
                {group.specs.some((spec) => !sameValue(form.params[spec.key], spec.default)) && (
                  <span className="text-xs font-normal text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-2 py-0.5">
                    changed
                  </span>
                )}
              </summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4 px-4 pb-4 pt-1">
                {group.specs.map((spec) => (
                  <ParamField
                    key={spec.key}
                    spec={spec}
                    value={form.params[spec.key]}
                    onChange={(value) => set({ params: { ...form.params, [spec.key]: value } })}
                  />
                ))}
              </div>
            </details>
          ))}
          <label className="block">
            <Label optional>Extra arguments</Label>
            <textarea
              value={form.extra}
              onChange={(e) => set({ extra: e.target.value })}
              rows={4}
              spellCheck={false}
              placeholder={"copy_paste: 0.1\nlabel_smoothing: 0.05"}
              className={`${INPUT} font-mono`}
            />
            <span className="block text-xs text-slate-500 mt-1">
              Any other training argument of ultralytics, as YAML. Write one
              "name: value" per line.
            </span>
          </label>
        </Section>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pb-6">
          <button onClick={() => save(false)} disabled={!!saving} className={BUTTON_PRIMARY}>
            {saving === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save job
          </button>
          <button onClick={() => save(true)} disabled={!!saving} className={BUTTON_SECONDARY}>
            {saving === "run" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Save and run
          </button>
          <Link to={isEdit ? `/training/jobs/${id}` : "/training"} className="text-sm text-slate-600 hover:text-slate-900 px-2 focus:outline-none focus-visible:underline">
            Cancel
          </Link>
          <ErrorNote className="sm:flex-1">{saveError}</ErrorNote>
        </div>
      </div>
    </div>
  );
}
