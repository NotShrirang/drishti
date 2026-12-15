import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Cpu, Layers, Loader2, Pencil, Tag } from "lucide-react";
import { trainingAPI } from "../../services/api";
import { apiErrorText } from "../../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ErrorNote, INPUT } from "./parts";
import { formatNumber } from "./status";

// One colour per class of the model. The links, the dots and the class list share it.
const CLASS_COLORS = [
  "#2563eb",
  "#ea580c",
  "#16a34a",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#ca8a04",
  "#dc2626",
  "#0d9488",
  "#4f46e5",
  "#65a30d",
  "#c026d3",
];
const NEW_CLASS = "\u0000new";

// The saved "batch_rules" from the choices on screen. Only what differs from the
// class map of the whole job is stored, so an untouched batch has no rule.
function rulesToConfig(rules, batches, globalMap) {
  const out = {};
  batches.forEach((batch) => {
    const rule = rules[batch.id];
    if (!rule) return;
    const classMap = {};
    batch.classes.forEach((c) => {
      const normal = c.name in globalMap ? globalMap[c.name] : c.name;
      const target = rule.targets[c.name];
      if (target !== normal) classMap[c.name] = target;
    });
    if (rule.share < 1 || Object.keys(classMap).length > 0) {
      out[String(batch.id)] = { share: rule.share, class_map: classMap };
    }
  });
  return out;
}

function rulesFromPreview(batches) {
  const rules = {};
  batches.forEach((batch) => {
    const targets = {};
    batch.classes.forEach((c) => {
      targets[c.name] = c.target;
    });
    rules[batch.id] = { share: batch.share ?? 1, targets };
  });
  return rules;
}

// A smooth line from (x1, y1) to (x2, y2) that leaves and arrives flat.
function curve(x1, y1, x2, y2) {
  const bend = Math.max(24, (x2 - x1) * 0.5);
  return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
}

// The visual editor of a job's data: batches and their classes on the left, the model in
// the middle, the classes of the model on the right.
export default function DataFlow({ job, options, onSaved }) {
  const config = job.config || {};
  const dataKey = JSON.stringify(config.data || {});
  const globalMap = useMemo(() => JSON.parse(dataKey).class_map || {}, [dataKey]);

  const [preview, setPreview] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [rules, setRules] = useState({});
  const [base, setBase] = useState(config.model?.base || "");
  const [open, setOpen] = useState({});
  const [allBatches, setAllBatches] = useState(false);
  const [naming, setNaming] = useState(null); // { batchId, name, text }
  const [renaming, setRenaming] = useState(null); // { name, text }
  const [focus, setFocus] = useState(null); // the class of the model under the mouse
  const [dropOn, setDropOn] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [links, setLinks] = useState({ width: 0, height: 0, paths: [] });
  const [layoutTick, setLayoutTick] = useState(0);

  const boxRef = useRef(null);
  const ports = useRef({});
  const dragged = useRef(null);
  const port = (key) => (el) => {
    if (el) ports.current[key] = el;
    else delete ports.current[key];
  };

  // Load the batches and their classes. Again after a save, because the saved data changed.
  useEffect(() => {
    let alive = true;
    setLoadError("");
    trainingAPI
      .preview(JSON.parse(dataKey))
      .then((response) => {
        if (!alive) return;
        setPreview(response.data);
        setRules(rulesFromPreview(response.data.batches));
        setOpen((old) => {
          if (Object.keys(old).length) return old;
          const next = {};
          // Many batches would make a very tall page, so they start closed.
          response.data.batches.forEach((b) => {
            next[b.id] = response.data.batches.length <= 3;
          });
          return next;
        });
      })
      .catch((e) => {
        if (alive) setLoadError(apiErrorText(e, "Could not load the batches of this job."));
      });
    return () => {
      alive = false;
    };
  }, [dataKey]);

  useEffect(() => {
    setBase(config.model?.base || "");
  }, [config.model?.base]);

  const batches = useMemo(() => preview?.batches || [], [preview]);

  // The classes of the model, in the order the training gives them.
  const outputs = useMemo(() => {
    const list = [];
    const byName = new Map();
    (preview?.classes || []).forEach((source) => {
      batches.forEach((batch) => {
        const c = batch.classes.find((x) => x.name === source.name);
        const rule = rules[batch.id];
        if (!c || !rule) return;
        const target = rule.targets[c.name];
        if (target === null || target === undefined) return;
        if (!byName.has(target)) {
          byName.set(target, { name: target, boxes: 0, sources: 0 });
          list.push(byName.get(target));
        }
        const out = byName.get(target);
        out.boxes += Math.round(c.boxes * rule.share);
        out.sources += 1;
      });
    });
    list.forEach((out, i) => {
      out.color = CLASS_COLORS[i % CLASS_COLORS.length];
    });
    return list;
  }, [preview, batches, rules]);
  const colorOf = (name) => outputs.find((o) => o.name === name)?.color || "#94a3b8";

  const usedImages = batches.reduce(
    (sum, b) => sum + Math.round(b.images * (rules[b.id]?.share ?? 1)),
    0,
  );

  const savedRules = JSON.stringify(JSON.parse(dataKey).batch_rules || {});
  const nowRules = JSON.stringify(rulesToConfig(rules, batches, globalMap));
  const dirty = preview !== null && (savedRules !== nowRules || base !== (config.model?.base || ""));

  // Give a class of one batch (or of all batches) a class of the model. null leaves it out.
  const assign = (batchId, name, target) => {
    setRules((old) => {
      const next = { ...old };
      batches.forEach((batch) => {
        const hit = batch.id === batchId || (allBatches && batch.classes.some((c) => c.name === name));
        if (!hit || !next[batch.id]) return;
        next[batch.id] = {
          ...next[batch.id],
          targets: { ...next[batch.id].targets, [name]: target },
        };
      });
      return next;
    });
  };

  const setShare = (batchId, share) =>
    setRules((old) => ({ ...old, [batchId]: { ...old[batchId], share } }));

  // A new name for a class of the model. An existing name joins the two classes.
  const renameOutput = (from, to) => {
    const name = to.trim();
    setRenaming(null);
    if (!name || name === from) return;
    setRules((old) => {
      const next = {};
      Object.entries(old).forEach(([batchId, rule]) => {
        const targets = {};
        Object.entries(rule.targets).forEach(([source, target]) => {
          targets[source] = target === from ? name : target;
        });
        next[batchId] = { ...rule, targets };
      });
      return next;
    });
  };

  const discard = () => {
    setRules(rulesFromPreview(batches));
    setBase(config.model?.base || "");
    setSaveError("");
    setNaming(null);
    setRenaming(null);
  };

  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const response = await trainingAPI.updateJob(job.id, {
        config: {
          ...config,
          data: { ...config.data, batch_rules: rulesToConfig(rules, batches, globalMap) },
          model: { base },
        },
      });
      onSaved(response.data);
    } catch (e) {
      setSaveError(apiErrorText(e, "Could not save. Check your connection and try again."));
    } finally {
      setSaving(false);
    }
  };

  // Where the links run. Read from the real positions of the dots after every drawing.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const frame = box.getBoundingClientRect();
    const at = (key, side) => {
      const el = ports.current[key];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return {
        x: (side === "left" ? r.left : side === "right" ? r.right : r.left + r.width / 2) - frame.left,
        y: r.top + r.height / 2 - frame.top,
        top: r.top - frame.top,
        height: r.height,
      };
    };
    const modelIn = at("model", "left");
    const modelOut = at("model", "right");
    const paths = [];
    if (modelIn && modelOut && outputs.length) {
      // Each class of the model has its own height on the two sides of the model card.
      const lane = (name) => {
        const i = outputs.findIndex((o) => o.name === name);
        return modelIn.top + ((i + 1) / (outputs.length + 1)) * modelIn.height;
      };
      batches.forEach((batch) => {
        const rule = rules[batch.id];
        if (!rule) return;
        if (open[batch.id]) {
          batch.classes.forEach((c) => {
            const target = rule.targets[c.name];
            const from = at(`in:${batch.id}:${c.name}`);
            if (target === null || target === undefined || !from) return;
            paths.push({ key: `in:${batch.id}:${c.name}`, d: curve(from.x, from.y, modelIn.x, lane(target)), target });
          });
        } else {
          // A closed batch sends one link per class of the model it feeds.
          const from = at(`batch:${batch.id}`);
          const targets = [...new Set(Object.values(rule.targets).filter((t) => t !== null && t !== undefined))];
          if (!from) return;
          targets.forEach((target) => {
            paths.push({ key: `batch:${batch.id}:${target}`, d: curve(from.x, from.y, modelIn.x, lane(target)), target });
          });
        }
      });
      outputs.forEach((out) => {
        const to = at(`out:${out.name}`);
        if (to) paths.push({ key: `out:${out.name}`, d: curve(modelOut.x, lane(out.name), to.x, to.y), target: out.name });
      });
    }
    const next = { width: Math.round(frame.width), height: Math.round(frame.height), paths };
    setLinks((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, [batches, rules, outputs, open, naming, renaming, layoutTick]);

  // The positions change when the window or the card changes its size.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => setLayoutTick((t) => t + 1));
    observer.observe(box);
    return () => observer.disconnect();
  }, [preview]);

  // The model and its classes stay in view while the page scrolls, so the links move too.
  useEffect(() => {
    let waiting = false;
    const onScroll = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        setLayoutTick((t) => t + 1);
      });
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, []);

  const dropOnOutput = (target) => {
    const item = dragged.current;
    dragged.current = null;
    setDropOn(null);
    if (item) assign(item.batchId, item.name, target);
  };

  // The class a ticked class goes to first: its name, or the name the whole job gives it.
  const normalTarget = (name) =>
    name in globalMap && globalMap[name] !== null ? globalMap[name] : name;

  if (loadError) {
    return (
      <section className={`${CARD} p-5 mb-5`}>
        <h2 className="font-semibold text-slate-800 mb-2">Data flow</h2>
        <ErrorNote>{loadError}</ErrorNote>
      </section>
    );
  }
  if (!preview) {
    return (
      <section className={`${CARD} p-5 mb-5`}>
        <h2 className="font-semibold text-slate-800 mb-2">Data flow</h2>
        <div className="h-40 flex items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      </section>
    );
  }

  const modelGroups = [
    ["Standard models", options?.base_models || []],
    ["Uploaded models", options?.uploaded_models || []],
    ["Best weights of a run", options?.run_models || []],
  ];
  const known = modelGroups.some(([, list]) => list.some((m) => m.value === base));

  return (
    <section className={`${CARD} mb-5`} aria-label="Data flow">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 border-b border-slate-200">
        <div className="w-full md:w-auto md:min-w-0 md:flex-1">
          <h2 className="font-semibold text-slate-800">Data flow</h2>
          <p className="text-sm text-slate-500">
            Pick the classes each batch gives to the model. Give two classes the same name to
            join them.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={allBatches}
            onChange={(e) => setAllBatches(e.target.checked)}
            className="w-4 h-4 accent-blue-600"
          />
          Change a class in all batches at once
        </label>
        <div className="flex items-center gap-2">
          {dirty && <span className="text-sm text-amber-700">Not saved yet</span>}
          <button onClick={discard} disabled={!dirty || saving} className={`${BUTTON_SECONDARY} !py-1.5`}>
            Discard
          </button>
          <button onClick={save} disabled={!dirty || saving || outputs.length === 0} className={`${BUTTON_PRIMARY} !py-1.5`}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save
          </button>
        </div>
      </div>
      {saveError && <ErrorNote className="mx-5 mt-4">{saveError}</ErrorNote>}
      {dirty && (
        <p className="px-5 pt-3 text-xs text-slate-500">
          "Run now" uses the saved version. Save first to train with these choices.
        </p>
      )}

      {batches.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">
          This job has no batches. Click Edit and pick a project or a batch.
        </p>
      ) : (
        <div ref={boxRef} className="relative p-5">
          <svg
            className="hidden lg:block absolute inset-0 pointer-events-none"
            width={links.width}
            height={links.height}
            aria-hidden="true"
          >
            {links.paths.map((p) => (
              <path
                key={p.key}
                d={p.d}
                fill="none"
                stroke={colorOf(p.target)}
                strokeWidth={focus === p.target ? 3 : 1.75}
                strokeLinecap="round"
                opacity={focus === null ? 0.7 : focus === p.target ? 1 : 0.1}
              />
            ))}
          </svg>

          <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_15rem_minmax(0,0.8fr)] gap-y-6 lg:gap-x-20 items-center">
            {/* Left: the batches and their classes */}
            <div className="space-y-4 self-start">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <Layers className="w-4 h-4 text-slate-400" />
                Batches going in
              </h3>
              {batches.map((batch) => {
                const rule = rules[batch.id] || { share: 1, targets: {} };
                const isOpen = !!open[batch.id];
                const usedClasses = batch.classes.filter((c) => rule.targets[c.name] !== null).length;
                const percent = Math.round(rule.share * 100);
                return (
                  <div key={batch.id} className="relative rounded-lg border border-slate-200 bg-white">
                    <span ref={port(`batch:${batch.id}`)} className="absolute right-0 top-6 w-px h-px" />
                    <button
                      type="button"
                      onClick={() => setOpen((old) => ({ ...old, [batch.id]: !isOpen }))}
                      aria-expanded={isOpen}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-left rounded-t-lg hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-slate-800 truncate">{batch.name}</span>
                        <span className="block text-xs text-slate-500 truncate">
                          {batch.project}. {usedClasses} of {batch.classes.length} classes used
                        </span>
                      </span>
                      <span className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatNumber(Math.round(batch.images * rule.share))} images
                      </span>
                    </button>
                    <div className="flex items-center gap-3 px-3 py-2 border-t border-slate-100 bg-slate-50/60">
                      <label htmlFor={`share-${batch.id}`} className="text-xs text-slate-600 whitespace-nowrap">
                        Use {percent}% of {formatNumber(batch.images)}
                      </label>
                      <input
                        id={`share-${batch.id}`}
                        type="range"
                        min="5"
                        max="100"
                        step="5"
                        value={percent}
                        onChange={(e) => setShare(batch.id, Number(e.target.value) / 100)}
                        className="flex-1 min-w-0 accent-blue-600"
                      />
                    </div>
                    {isOpen && (
                      <ul className="border-t border-slate-100 divide-y divide-slate-100">
                        {batch.classes.length === 0 && (
                          <li className="px-3 py-2 text-sm text-slate-500">This batch has no classes.</li>
                        )}
                        {batch.classes.map((c) => {
                          const target = rule.targets[c.name];
                          const used = target !== null && target !== undefined;
                          const isNaming = naming && naming.batchId === batch.id && naming.name === c.name;
                          return (
                            <li
                              key={c.name}
                              draggable={used}
                              onDragStart={(e) => {
                                dragged.current = { batchId: batch.id, name: c.name };
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", c.name);
                              }}
                              onDragEnd={() => {
                                dragged.current = null;
                                setDropOn(null);
                              }}
                              onMouseEnter={() => setFocus(used ? target : null)}
                              onMouseLeave={() => setFocus(null)}
                              className={`flex items-center gap-2 pl-3 pr-2 py-1.5 text-sm ${
                                used ? "lg:cursor-grab" : "text-slate-400"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={used}
                                onChange={(e) =>
                                  assign(batch.id, c.name, e.target.checked ? normalTarget(c.name) : null)
                                }
                                aria-label={`Use ${c.name} of ${batch.name}`}
                                className="w-4 h-4 accent-blue-600 flex-shrink-0"
                              />
                              <span className="min-w-0 flex-1 truncate" title={c.name}>
                                {c.name}
                              </span>
                              <span className="text-xs tabular-nums text-slate-500 whitespace-nowrap">
                                {formatNumber(Math.round(c.boxes * rule.share))} boxes
                              </span>
                              {isNaming ? (
                                <input
                                  autoFocus
                                  value={naming.text}
                                  onChange={(e) => setNaming({ ...naming, text: e.target.value })}
                                  onBlur={() => {
                                    if (naming.text.trim()) assign(batch.id, c.name, naming.text.trim());
                                    setNaming(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") e.currentTarget.blur();
                                    if (e.key === "Escape") setNaming(null);
                                  }}
                                  placeholder="Name of the new class"
                                  aria-label={`New class for ${c.name}`}
                                  className={`${INPUT} !w-40 !py-1`}
                                />
                              ) : used ? (
                                <select
                                  value={target}
                                  onChange={(e) =>
                                    e.target.value === NEW_CLASS
                                      ? setNaming({ batchId: batch.id, name: c.name, text: "" })
                                      : assign(batch.id, c.name, e.target.value)
                                  }
                                  aria-label={`Class of the model for ${c.name}`}
                                  className={`${INPUT} !w-40 !py-1`}
                                >
                                  {outputs.map((o) => (
                                    <option key={o.name} value={o.name}>
                                      {o.name}
                                    </option>
                                  ))}
                                  {!outputs.some((o) => o.name === c.name) && (
                                    <option value={c.name}>{c.name}</option>
                                  )}
                                  <option value={NEW_CLASS}>New class…</option>
                                </select>
                              ) : (
                                <span className="w-40 text-xs">Not used</span>
                              )}
                              <span
                                ref={port(`in:${batch.id}:${c.name}`)}
                                className="w-2.5 h-2.5 rounded-full flex-shrink-0 hidden lg:block"
                                style={{ background: used ? colorOf(target) : "#e2e8f0" }}
                              />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Middle: the model */}
            <div
              ref={port("model")}
              className="rounded-xl border-2 border-slate-800 bg-slate-900 text-white p-4 shadow-md lg:self-start lg:sticky lg:top-6 lg:mt-9"
            >
              <div className="flex items-center gap-2 mb-3">
                <Cpu className="w-5 h-5 text-blue-300" />
                <h3 className="font-semibold">Model</h3>
              </div>
              <label htmlFor="flow-model" className="block text-xs text-slate-300 mb-1">
                Starts from
              </label>
              <select
                id="flow-model"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg text-sm bg-white text-slate-900 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-400"
              >
                {!known && base && <option value={base}>{base}</option>}
                {modelGroups.map(([label, list]) =>
                  list.length ? (
                    <optgroup key={label} label={label}>
                      {list.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null,
                )}
              </select>
              <dl className="mt-4 space-y-1 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-300">Images in</dt>
                  <dd className="tabular-nums">{formatNumber(usedImages)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-300">Classes out</dt>
                  <dd className="tabular-nums">{outputs.length}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-300">Image size</dt>
                  <dd className="tabular-nums">{config.params?.imgsz}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-300">Epochs</dt>
                  <dd className="tabular-nums">{config.params?.epochs}</dd>
                </div>
              </dl>
            </div>

            {/* Right: the classes of the model */}
            <div className="rounded-lg border border-slate-200 bg-white lg:self-start lg:sticky lg:top-6 lg:mt-9">
              <h3 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-slate-700 border-b border-slate-100">
                <Tag className="w-4 h-4 text-slate-400" />
                Classes of the model
                <span className="font-normal text-slate-500">{outputs.length}</span>
              </h3>
              {outputs.length === 0 ? (
                <p className="px-3 py-4 text-sm text-red-700">
                  No class is used. Tick at least one class on the left.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {outputs.map((out, i) => (
                    <li
                      key={out.name}
                      onMouseEnter={() => setFocus(out.name)}
                      onMouseLeave={() => setFocus(null)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropOn(out.name);
                      }}
                      onDragLeave={() => setDropOn((old) => (old === out.name ? null : old))}
                      onDrop={(e) => {
                        e.preventDefault();
                        dropOnOutput(out.name);
                      }}
                      className={`flex items-center gap-2 pl-2 pr-3 py-1.5 text-sm ${
                        dropOn === out.name ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : ""
                      }`}
                    >
                      <span
                        ref={port(`out:${out.name}`)}
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ background: out.color }}
                      />
                      <span className="w-5 text-xs text-slate-400 tabular-nums">{i}</span>
                      {renaming && renaming.name === out.name ? (
                        <input
                          autoFocus
                          value={renaming.text}
                          onChange={(e) => setRenaming({ ...renaming, text: e.target.value })}
                          onBlur={() => renameOutput(out.name, renaming.text)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape") setRenaming(null);
                          }}
                          aria-label={`New name for ${out.name}`}
                          className={`${INPUT} !py-1 flex-1 min-w-0`}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRenaming({ name: out.name, text: out.name })}
                          title="Rename. The name of another class joins the two"
                          className="group min-w-0 flex-1 inline-flex items-center gap-1.5 text-left text-slate-800 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <span className="truncate">{out.name}</span>
                          <Pencil className="w-3 h-3 text-slate-300 group-hover:text-slate-500 flex-shrink-0" />
                        </button>
                      )}
                      <span className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {out.sources > 1 ? `${out.sources} sources, ` : ""}
                        {formatNumber(out.boxes)} boxes
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hidden lg:block px-3 py-2 text-xs text-slate-500 border-t border-slate-100">
                Drag a class from the left onto a class here to join them. The number is the class
                id in the model.
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
