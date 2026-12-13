import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Flag,
  LayoutGrid,
  Image as ImageIcon,
  SkipForward,
  X,
} from "lucide-react";
import { batchesAPI, imagesAPI } from "../services/api";
import { AuthImage } from "../hooks/useAuthImage";
import { useAuthStore } from "../stores/authStore";
import { getLastImage, setLastImage } from "../utils/lastImage";
import { apiErrorText } from "../utils/apiError";

// Annotate and review screen of a classification batch: one class per image, no boxes.
// Single view: one image, press a class key, the next image opens.
// Grid view: one page of thumbnails, select the wrong ones and give them another class.

const PAGE_SIZE = 50;
// Filters that come from the Batch Detail page in the URL and are sent to the server as they are.
const FILTER_KEYS = ["status", "assignment", "assigned_to", "class_ids", "review", "has_class"];

const STATUS_TEXT = {
  inferred: "Not started",
  being_annotated: "In progress",
  annotated: "Annotated",
  verified: "Verified",
  skipped: "Skipped",
};

const STATUS_STYLE = {
  inferred: "bg-slate-100 text-slate-600",
  being_annotated: "bg-amber-100 text-amber-700",
  annotated: "bg-blue-100 text-blue-700",
  verified: "bg-green-100 text-green-700",
  skipped: "bg-violet-100 text-violet-700",
};

export default function Classify({ batch }) {
  const { batchId, imageId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = useAuthStore((s) => s.hasAdminAccess());

  const classLabels = useMemo(
    () => [...(batch.class_labels || [])].sort((a, b) => a.class_id - b.class_id),
    [batch.class_labels],
  );
  const labelById = useMemo(
    () => Object.fromEntries(classLabels.map((l) => [l.class_id, l])),
    [classLabels],
  );

  const [view, setView] = useState("single");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [index, setIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const shownAt = useRef(Date.now());

  const filterString = searchParams.toString();
  const filters = useMemo(() => {
    const out = {};
    FILTER_KEYS.forEach((key) => {
      const value = searchParams.get(key);
      if (value) out[key] = value;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterString]);
  const backToUrl = `/batches/${batchId}${filterString ? `?${filterString}` : ""}`;

  const current = rows[index] || null;

  // Load one page. "around" asks the server for the page that holds that image.
  const loadPage = useCallback(
    async ({ toPage = 1, around = null, pick = "first" } = {}) => {
      setIsLoading(true);
      setError("");
      try {
        const params = { ...filters, page: toPage, page_size: PAGE_SIZE };
        // Reviewers work without the skipped images, unless they filter for them.
        if (isAdmin && filters.status !== "skipped") params.exclude_status = "skipped";
        if (around) params.around = around;
        const { data } = await batchesAPI.getImages(batchId, params);
        setRows(data.results);
        setTotal(data.total_count);
        setPage(data.page);
        setSelected(new Set());
        let next = 0;
        if (around) {
          const at = data.results.findIndex((r) => r.id >= around);
          next = at >= 0 ? at : 0;
        } else if (pick === "last") {
          next = Math.max(0, data.results.length - 1);
        }
        setIndex(next);
      } catch (err) {
        setError(apiErrorText(err, "Could not load the images."));
      } finally {
        setIsLoading(false);
      }
    },
    [batchId, filters, isAdmin],
  );

  // First load: the image in the link, else the image this user had open last.
  useEffect(() => {
    const hasFilters = Object.keys(filters).length > 0;
    const start = imageId ? parseInt(imageId, 10) : hasFilters ? null : getLastImage(batchId);
    loadPage({ around: start || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, imageId, filterString]);

  // Remember the open image for the next "Continue", and start its timer.
  useEffect(() => {
    if (current?.id) {
      setLastImage(batchId, current.id);
      shownAt.current = Date.now();
    }
    setFlagOpen(false);
    setFlagReason("");
  }, [batchId, current?.id]);

  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const position = (page - 1) * PAGE_SIZE + index + 1;

  const goNext = useCallback(() => {
    if (index < rows.length - 1) setIndex(index + 1);
    else if (page < lastPage) loadPage({ toPage: page + 1 });
  }, [index, rows.length, page, lastPage, loadPage]);

  const goPrevious = useCallback(() => {
    if (index > 0) setIndex(index - 1);
    else if (page > 1) loadPage({ toPage: page - 1, pick: "last" });
  }, [index, page, loadPage]);

  // Put the server's answer for one image back into the list row.
  const applyDetail = (detail) => {
    setRows((old) =>
      old.map((r) =>
        r.id === detail.id
          ? {
              ...r,
              status: detail.status,
              verification_status: detail.verification_status,
              class_id: detail.class_id,
              class_label: detail.class_label,
              flag_reason: detail.flag_reason,
              annotated_by_name: detail.annotated_by_name,
            }
          : r,
      ),
    );
  };

  // One server call on the open image. Keys are ignored while it runs.
  const run = async (call, { then } = {}) => {
    if (!current || isBusy) return;
    setIsBusy(true);
    setError("");
    try {
      const { data } = await call(current);
      if (data?.id) applyDetail(data);
      if (then) then();
    } catch (err) {
      setError(apiErrorText(err, "Could not save. Try again."));
    } finally {
      setIsBusy(false);
    }
  };

  const pickClass = (classId) =>
    run(
      (image) =>
        imagesAPI.classify(image.id, {
          class_id: classId,
          time_spent_seconds: Math.min(600, (Date.now() - shownAt.current) / 1000),
        }),
      { then: goNext },
    );
  const clearClass = () => run((image) => imagesAPI.classify(image.id, {}));
  const verifyAndNext = () => run((image) => imagesAPI.verify(image.id), { then: goNext });
  const skipAndNext = () => run((image) => imagesAPI.skip(image.id), { then: goNext });
  const unskip = () => run((image) => imagesAPI.unskip(image.id));
  const rectify = () => run((image) => imagesAPI.rectify(image.id));
  const sendFlag = () =>
    run((image) => imagesAPI.flag(image.id, flagReason.trim()), {
      then: () => {
        setFlagOpen(false);
        goNext();
      },
    });

  // Keys: 1 to 9 pick a class. Arrows move. Ctrl+E verifies (reviewers).
  useEffect(() => {
    if (view !== "single") return undefined;
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl && !e.altKey && /^[1-9]$/.test(e.key)) {
        const label = classLabels[parseInt(e.key, 10) - 1];
        if (label) {
          e.preventDefault();
          pickClass(label.class_id);
        }
      } else if (!ctrl && (e.key === "ArrowRight" || e.key.toLowerCase() === "d")) {
        e.preventDefault();
        goNext();
      } else if (!ctrl && (e.key === "ArrowLeft" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        goPrevious();
      } else if (ctrl && e.key.toLowerCase() === "e" && isAdmin) {
        e.preventDefault();
        verifyAndNext();
      } else if (!ctrl && e.key === "0") {
        e.preventDefault();
        clearClass();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ----- Filters shown as chips: all, no class, or one class -----
  const setFilter = (changes) => {
    const next = new URLSearchParams(searchParams);
    ["class_ids", "has_class"].forEach((key) => next.delete(key));
    Object.entries(changes).forEach(([key, value]) => value && next.set(key, value));
    setSearchParams(next, { replace: true });
    if (imageId) navigate(`/annotate/${batchId}?${next.toString()}`, { replace: true });
  };
  const activeClass = filters.class_ids && !filters.class_ids.includes(",") ? filters.class_ids : null;
  const noClassOnly = filters.has_class === "no";

  // ----- Grid view actions -----
  const toggleSelected = (id) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const moveSelected = async (classId) => {
    if (!selected.size || isBusy) return;
    setIsBusy(true);
    setError("");
    try {
      await imagesAPI.bulkClassify({ image_ids: [...selected], class_id: classId });
      await loadPage({ toPage: page });
    } catch (err) {
      setError(apiErrorText(err, "Could not change the class."));
    } finally {
      setIsBusy(false);
    }
  };

  // Verify every image on this page that has a class, is not selected and is not verified yet.
  // Flagged images wait for the annotator, so they are left out.
  const toVerify = rows.filter(
    (r) =>
      !selected.has(r.id) &&
      r.class_id !== null &&
      r.class_id !== undefined &&
      r.status === "annotated" &&
      r.verification_status !== "flagged",
  );
  const verifyRest = async () => {
    if (!toVerify.length || isBusy) return;
    setIsBusy(true);
    setError("");
    let failed = 0;
    for (const row of toVerify) {
      try {
        const { data } = await imagesAPI.verify(row.id);
        applyDetail(data);
      } catch {
        failed += 1;
      }
    }
    if (failed) setError(`${failed} image(s) could not be verified. Try again.`);
    setIsBusy(false);
  };

  const classChip = (row) => {
    const label = labelById[row.class_id];
    if (!label) return <span className="text-slate-400">No class</span>;
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: label.color }} />
        {label.name}
      </span>
    );
  };

  return (
    <div className="h-screen flex flex-col bg-slate-100">
      {/* Top bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center gap-3 flex-wrap">
        <Link
          to={backToUrl}
          className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to image list
        </Link>
        <div className="font-semibold text-slate-800 truncate max-w-xs" title={batch.name}>
          {batch.name}
        </div>
        <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
          Classification
        </span>
        <div className="text-sm text-slate-500" data-testid="position">
          {total ? `${view === "single" ? position : `Page ${page}`} of ${view === "single" ? total : lastPage}` : "0 images"}
        </div>
        <div className="ml-auto flex items-center gap-1 bg-slate-100 rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => setView("single")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md ${view === "single" ? "bg-white shadow text-slate-900" : "text-slate-600"}`}
          >
            <ImageIcon className="w-4 h-4" />
            One by one
          </button>
          <button
            type="button"
            onClick={() => setView("grid")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md ${view === "grid" ? "bg-white shadow text-slate-900" : "text-slate-600"}`}
          >
            <LayoutGrid className="w-4 h-4" />
            Grid
          </button>
        </div>
      </div>

      {/* Class filter chips */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto text-sm">
        <span className="text-slate-500 shrink-0">Show:</span>
        <button
          type="button"
          onClick={() => setFilter({})}
          className={`px-2.5 py-1 rounded-full border shrink-0 ${!activeClass && !noClassOnly ? "bg-slate-800 text-white border-slate-800" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setFilter({ has_class: "no" })}
          className={`px-2.5 py-1 rounded-full border shrink-0 ${noClassOnly ? "bg-slate-800 text-white border-slate-800" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
        >
          No class
        </button>
        {classLabels.map((label) => (
          <button
            key={label.class_id}
            type="button"
            onClick={() => setFilter({ class_ids: String(label.class_id) })}
            className={`px-2.5 py-1 rounded-full border shrink-0 flex items-center gap-1.5 ${activeClass === String(label.class_id) ? "bg-slate-800 text-white border-slate-800" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
          >
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: label.color }} />
            {label.name}
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 border-b border-red-200 text-red-700 text-sm px-4 py-2" role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center text-slate-500">Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-500 gap-2">
          <div>No images here.</div>
          <Link to={backToUrl} className="text-blue-600 hover:underline text-sm">
            Back to image list
          </Link>
        </div>
      ) : view === "single" ? (
        <div className="flex-1 flex min-h-0">
          {/* Image */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex-1 min-h-0 flex items-center justify-center p-4 bg-slate-900">
              <AuthImage
                key={current.id}
                imageId={current.id}
                directUrl={current.image_url}
                alt={current.filename}
                className="max-w-full max-h-full object-contain"
              />
            </div>
            <div className="bg-white border-t border-slate-200 px-4 py-2 flex items-center gap-3">
              <button
                type="button"
                onClick={goPrevious}
                disabled={position <= 1}
                className="flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
              <div className="flex-1 text-sm text-slate-600 truncate text-center" title={current.filename}>
                {current.filename}
              </div>
              <button
                type="button"
                onClick={goNext}
                disabled={position >= total}
                className="flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Side panel */}
          <div className="w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col">
            <div className="p-4 border-b border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_STYLE[current.status] || STATUS_STYLE.inferred}`}>
                  {STATUS_TEXT[current.status] || current.status}
                </span>
                {isAdmin && current.assigned_to_name && (
                  <span className="text-xs text-slate-500">Assigned to {current.assigned_to_name}</span>
                )}
              </div>
              <div className="text-sm text-slate-500">Class of this image</div>
              <div className="text-lg font-semibold text-slate-800" data-testid="current-class">
                {classChip(current)}
              </div>
              {current.verification_status === "flagged" && (
                <div className="text-sm bg-red-50 border border-red-200 text-red-700 rounded-lg p-2">
                  <div className="font-medium">Flagged by the reviewer</div>
                  {current.flag_reason && <div className="mt-0.5">{current.flag_reason}</div>}
                  {!isAdmin && (
                    <button
                      type="button"
                      onClick={rectify}
                      disabled={isBusy}
                      className="mt-2 px-2.5 py-1 text-xs bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-50"
                    >
                      Mark as fixed
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <div className="text-xs text-slate-500 mb-1">
                Click a class or press its number. The next image opens.
              </div>
              {classLabels.length === 0 && (
                <div className="text-sm text-slate-500">
                  This batch has no classes yet. An admin can add them on the batch page (Labels).
                </div>
              )}
              {classLabels.map((label, i) => {
                const active = current.class_id === label.class_id;
                return (
                  <button
                    key={label.class_id}
                    type="button"
                    onClick={() => pickClass(label.class_id)}
                    disabled={isBusy}
                    data-testid={`class-${label.class_id}`}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left disabled:opacity-60 ${active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 hover:bg-slate-50 text-slate-800"}`}
                  >
                    <span
                      className={`w-6 h-6 shrink-0 rounded text-xs font-mono flex items-center justify-center ${active ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}
                    >
                      {i < 9 ? i + 1 : ""}
                    </span>
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: label.color }} />
                    <span className="flex-1 truncate">{label.name}</span>
                    {active && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
              {current.class_id !== null && current.class_id !== undefined && (
                <button
                  type="button"
                  onClick={clearClass}
                  disabled={isBusy}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg"
                >
                  <X className="w-4 h-4" />
                  Clear the class (key 0)
                </button>
              )}
            </div>

            {isAdmin && (
              <div className="p-4 border-t border-slate-200 space-y-2">
                {current.status === "skipped" ? (
                  <button
                    type="button"
                    onClick={unskip}
                    disabled={isBusy}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    Unskip
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={verifyAndNext}
                      disabled={isBusy}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
                    >
                      <CheckCircle className="w-4 h-4" />
                      Verify &amp; Next (Ctrl+E)
                    </button>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setFlagOpen((v) => !v)}
                        disabled={isBusy}
                        className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm border border-red-300 text-red-700 rounded-lg hover:bg-red-50 disabled:opacity-50"
                      >
                        <Flag className="w-4 h-4" />
                        Flag
                      </button>
                      <button
                        type="button"
                        onClick={skipAndNext}
                        disabled={isBusy}
                        className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                      >
                        <SkipForward className="w-4 h-4" />
                        Skip &amp; Next
                      </button>
                    </div>
                    {flagOpen && (
                      <div className="space-y-2">
                        <textarea
                          value={flagReason}
                          onChange={(e) => setFlagReason(e.target.value)}
                          rows={2}
                          autoFocus
                          placeholder="What is wrong? (optional)"
                          className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400"
                        />
                        <button
                          type="button"
                          onClick={sendFlag}
                          disabled={isBusy}
                          className="w-full px-3 py-1.5 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
                        >
                          Flag &amp; Next
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Grid actions */}
          <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-3 flex-wrap text-sm">
            <span className="text-slate-600" data-testid="selected-count">
              {selected.size} selected
            </span>
            {isAdmin ? (
              <>
                <span className="text-slate-500">Set class of the selected:</span>
                {classLabels.map((label) => (
                  <button
                    key={label.class_id}
                    type="button"
                    onClick={() => moveSelected(label.class_id)}
                    disabled={!selected.size || isBusy}
                    className="px-2.5 py-1 rounded-full border border-slate-300 flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: label.color }} />
                    {label.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={verifyRest}
                  disabled={!toVerify.length || isBusy}
                  className="ml-auto flex items-center gap-2 px-3 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-40"
                  title="Verifies the annotated images on this page that are not selected"
                >
                  <CheckCircle className="w-4 h-4" />
                  Verify the other {toVerify.length}
                </button>
              </>
            ) : (
              <span className="text-slate-500">Click an image to open it.</span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-3">
              {rows.map((row, i) => {
                const isSelected = selected.has(row.id);
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      if (isAdmin) toggleSelected(row.id);
                      else {
                        setIndex(i);
                        setView("single");
                      }
                    }}
                    onDoubleClick={() => {
                      setIndex(i);
                      setView("single");
                    }}
                    title={`${row.filename} (double click to open)`}
                    className={`relative bg-white rounded-lg overflow-hidden border-2 text-left ${isSelected ? "border-red-500 ring-2 ring-red-300" : "border-transparent hover:border-slate-300"}`}
                  >
                    <AuthImage
                      imageId={row.id}
                      directUrl={row.image_url}
                      alt={row.filename}
                      loading="lazy"
                      className="w-full aspect-square object-cover"
                    />
                    <div className="px-2 py-1 text-xs flex items-center justify-between gap-1">
                      <span className="truncate">{classChip(row)}</span>
                      {row.status === "verified" && <CheckCircle className="w-3.5 h-3.5 text-green-600 shrink-0" />}
                      {row.verification_status === "flagged" && <Flag className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                    </div>
                    {isSelected && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center">
                        <X className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="bg-white border-t border-slate-200 px-4 py-2 flex items-center justify-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => loadPage({ toPage: page - 1 })}
              disabled={page <= 1 || isBusy}
              className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous page
            </button>
            <span className="text-slate-600">
              Page {page} of {lastPage} ({total} images)
            </span>
            <button
              type="button"
              onClick={() => loadPage({ toPage: page + 1 })}
              disabled={page >= lastPage || isBusy}
              className="flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50"
            >
              Next page
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
