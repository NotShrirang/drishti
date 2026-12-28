import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import Plot from "react-plotly.js";
import {
  Filter,
  FolderOpen,
  X,
  BarChart3,
  TrendingUp,
  AlertTriangle,
  CheckCircle,
  Image,
  Box,
  Clock,
  RefreshCw,
  Users,
  Flag,
} from "lucide-react";
import { analyticsAPI } from "../services/api";

const TIME_RANGES = [
  { value: "1h", label: "Last 1 Hour" },
  { value: "6h", label: "Last 6 Hours" },
  { value: "12h", label: "Last 12 Hours" },
  { value: "24h", label: "Last 24 Hours" },
  { value: "48h", label: "Last 48 Hours" },
  { value: "7d", label: "Last 7 Days" },
  { value: "14d", label: "Last 14 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "90d", label: "Last 3 Months" },
  { value: "180d", label: "Last 6 Months" },
  { value: "1y", label: "Last 1 Year" },
  { value: "2y", label: "Last 2 Years" },
  { value: "5y", label: "Last 5 Years" },
  { value: "10y", label: "Last 10 Years" },
  { value: "all", label: "All Time" },
];

const AGGREGATIONS = [
  {
    group: "Minutes",
    options: [
      { value: "1min", label: "1 Minute" },
      { value: "2min", label: "2 Minutes" },
      { value: "5min", label: "5 Minutes" },
      { value: "10min", label: "10 Minutes" },
      { value: "15min", label: "15 Minutes" },
      { value: "30min", label: "30 Minutes" },
    ],
  },
  {
    group: "Hours",
    options: [
      { value: "1hour", label: "1 Hour" },
      { value: "2hour", label: "2 Hours" },
      { value: "3hour", label: "3 Hours" },
      { value: "6hour", label: "6 Hours" },
      { value: "12hour", label: "12 Hours" },
      { value: "24hour", label: "24 Hours" },
    ],
  },
  {
    group: "Days",
    options: [{ value: "1day", label: "1 Day" }],
  },
  {
    group: "Weeks",
    options: [
      { value: "1week", label: "1 Week" },
      { value: "2week", label: "2 Weeks" },
      { value: "4week", label: "4 Weeks" },
    ],
  },
  {
    group: "Months",
    options: [
      { value: "1month", label: "1 Month" },
      { value: "2month", label: "2 Months" },
      { value: "3month", label: "3 Months" },
      { value: "4month", label: "4 Months" },
      { value: "6month", label: "6 Months" },
    ],
  },
  {
    group: "Years",
    options: [
      { value: "1year", label: "1 Year" },
      { value: "2year", label: "2 Years" },
      { value: "5year", label: "5 Years" },
      { value: "10year", label: "10 Years" },
    ],
  },
];

// Convert UTC ISO string to IST formatted string based on aggregation unit
const toIST = (isoString, aggregation = "1day") => {
  const date = new Date(isoString);
  const options = { timeZone: "Asia/Kolkata" };

  if (aggregation.includes("min")) {
    return date.toLocaleString("en-IN", {
      ...options,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } else if (aggregation.includes("hour")) {
    return date.toLocaleString("en-IN", {
      ...options,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } else if (aggregation.includes("day") || aggregation.includes("week")) {
    return date.toLocaleString("en-IN", {
      ...options,
      day: "2-digit",
      month: "short",
      year: "2-digit",
    });
  } else if (aggregation.includes("month")) {
    return date.toLocaleString("en-IN", {
      ...options,
      month: "short",
      year: "numeric",
    });
  } else if (aggregation.includes("year")) {
    return date.toLocaleString("en-IN", {
      ...options,
      year: "numeric",
    });
  }
  return date.toLocaleString("en-IN", { ...options });
};

const TASK_ORDER = ["detection", "classification"];
const TASK_LABELS = { detection: "Drawing boxes", classification: "Classification" };

export default function Analytics() {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [timeRange, setTimeRange] = useState("30d");
  const [aggregation, setAggregation] = useState("1day");
  const [error, setError] = useState(null);

  // Format period for display based on aggregation
  const formatPeriod = (period) => toIST(period, aggregation);

  // The batch and annotator filters live in the URL (?batch=3&annotator=5), so a
  // filtered view can be bookmarked or shared, and the browser Back button undoes a drill-down.
  const [searchParams, setSearchParams] = useSearchParams();
  const batchId = searchParams.get("batch") || "";
  const annotatorId = searchParams.get("annotator") || "";
  // "detection" or "classification". Classifying is far faster per image, so mixed
  // numbers say little about either task.
  const task = searchParams.get("task") || "";

  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, String(value));
    else next.delete(key);
    setSearchParams(next);
  };
  const clearFilters = () => setSearchParams(new URLSearchParams());

  useEffect(() => {
    loadAnalytics();
  }, [timeRange, aggregation, batchId, annotatorId, task]);

  const loadAnalytics = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const params = { range: timeRange, aggregate: aggregation };
      if (batchId) params.batch = batchId;
      if (annotatorId) params.annotator = annotatorId;
      if (task) params.task = task;
      const res = await analyticsAPI.get(params);
      setData(res.data);
    } catch (err) {
      console.error("Failed to load analytics:", err);
      setError(err.response?.data?.error || "Failed to load analytics");
    } finally {
      setIsLoading(false);
    }
  };

  const StatCard = ({ icon: Icon, label, value, subtext, color = "blue" }) => (
    <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-slate-500">{label}</p>
          <p className="text-2xl font-bold mt-1">{value}</p>
          {subtext && <p className="text-xs text-slate-400 mt-1">{subtext}</p>}
        </div>
        <div className={`p-2.5 rounded-lg bg-${color}-500`}>
          <Icon className="w-5 h-5 text-white" />
        </div>
      </div>
    </div>
  );

  // Full-page spinner only on the first load. Later reloads keep the page and dim it,
  // so a filter change does not lose the scroll position.
  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <AlertTriangle className="w-12 h-12 text-red-500" />
        <p className="text-lg text-slate-600">{error}</p>
        <button
          onClick={loadAnalytics}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
        >
          Try Again
        </button>
      </div>
    );
  }

  const plotLayout = {
    autosize: true,
    margin: { l: 50, r: 30, t: 40, b: 60 },
    paper_bgcolor: "transparent",
    plot_bgcolor: "transparent",
    font: {
      family: "Inter, system-ui, sans-serif",
      size: 12,
      color: "#475569",
    },
    xaxis: { gridcolor: "#e2e8f0", linecolor: "#e2e8f0" },
    yaxis: { gridcolor: "#e2e8f0", linecolor: "#e2e8f0" },
  };

  const plotConfig = {
    displayModeBar: false,
    responsive: true,
  };

  const filterBatches = data.filters?.batches || [];
  const filterAnnotators = data.filters?.annotators || [];
  const activeBatch = filterBatches.find((b) => String(b.id) === batchId);
  const activeAnnotator = filterAnnotators.find((a) => String(a.id) === annotatorId);
  const hasFilters = Boolean(batchId || annotatorId || task);
  // Speed rows per task, each coloured against the middle speed of its own task.
  const perfByTask = TASK_ORDER.map((t) => {
    const rows = data.annotator_performance.filter((a) => (a.task || "detection") === t);
    const speeds = rows.map((a) => a.avg_speed).filter((s) => s > 0).sort((a, b) => a - b);
    return { task: t, rows, median: speeds.length ? speeds[Math.floor(speeds.length / 2)] : 0 };
  }).filter((g) => g.rows.length > 0);
  const selectClass =
    "px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 max-w-[16rem]";

  return (
    <div className={`p-6 space-y-6 transition-opacity ${isLoading ? "opacity-60" : ""}`}>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <BarChart3 className="w-7 h-7" />
            Analytics Dashboard
          </h1>
          <p className="text-slate-500 mt-1">
            Comprehensive statistics and insights for ML Engineers
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="px-4 py-2 border border-slate-300 rounded-lg bg-white text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {TIME_RANGES.map((range) => (
              <option key={range.value} value={range.value}>
                {range.label}
              </option>
            ))}
          </select>
          <select
            value={aggregation}
            onChange={(e) => setAggregation(e.target.value)}
            className="px-4 py-2 border border-slate-300 rounded-lg bg-white text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {AGGREGATIONS.map((group) => (
              <optgroup key={group.group} label={group.group}>
                {group.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            onClick={loadAnalytics}
            className="p-2 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-5 h-5 text-slate-600" />
          </button>
        </div>
      </div>

      {/* Filters. Everything below follows them. */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5 text-sm font-medium text-slate-600">
          <Filter className="w-4 h-4" />
          Filter
        </span>
        <select
          value={task}
          onChange={(e) => {
            // A batch of the other task would show nothing, so drop the batch filter.
            const next = new URLSearchParams(searchParams);
            if (e.target.value) next.set("task", e.target.value);
            else next.delete("task");
            next.delete("batch");
            setSearchParams(next);
          }}
          className={selectClass}
          aria-label="Filter by task"
        >
          <option value="">All tasks</option>
          <option value="detection">Drawing boxes</option>
          <option value="classification">Classification</option>
        </select>
        <select
          value={batchId}
          onChange={(e) => setFilter("batch", e.target.value)}
          className={selectClass}
          aria-label="Filter by batch"
        >
          <option value="">All batches</option>
          {filterBatches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          value={annotatorId}
          onChange={(e) => setFilter("annotator", e.target.value)}
          className={selectClass}
          aria-label="Filter by annotator"
        >
          <option value="">All annotators</option>
          {filterAnnotators.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {activeBatch && (
          <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
            Batch: {activeBatch.name}
            <button
              onClick={() => setFilter("batch", "")}
              className="p-0.5 rounded-full hover:bg-blue-100"
              title="Remove the batch filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
        {activeAnnotator && (
          <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-purple-50 text-purple-700 text-xs font-medium">
            Annotator: {activeAnnotator.name}
            <button
              onClick={() => setFilter("annotator", "")}
              className="p-0.5 rounded-full hover:bg-purple-100"
              title="Remove the annotator filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="text-xs text-slate-500 hover:text-slate-800 underline"
          >
            Clear all
          </button>
        )}
        <span className="ml-auto text-xs text-slate-400">
          Tip: click a row in a table below to drill down.
        </span>
      </div>

      {/* Overview KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={Box}
          label="Total Annotations"
          value={data.overview.total_annotations.toLocaleString()}
          subtext={`+${data.overview.recent_annotations_24h.toLocaleString()} in last 24h`}
          color="purple"
        />
        <StatCard
          icon={Image}
          label="Images Annotated"
          value={data.overview.annotated_images.toLocaleString()}
          subtext={`of ${data.overview.total_images.toLocaleString()} total images`}
          color="blue"
        />
        <StatCard
          icon={CheckCircle}
          label="Verified Images"
          value={data.overview.verified_images.toLocaleString()}
          subtext={`+${data.overview.recent_images_24h.toLocaleString()} in last 24h`}
          color="green"
        />
        <StatCard
          icon={AlertTriangle}
          label="Quality Issues"
          value={data.quality.total_issues.toLocaleString()}
          subtext={`${data.quality.issue_rate}% issue rate`}
          color="amber"
        />
      </div>

      {/* Breakdown by batch. Click a row to filter the whole page to that batch. */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
        <h3 className="font-semibold text-slate-800 mb-1 flex items-center gap-2">
          <FolderOpen className="w-5 h-5 text-blue-600" />
          By Batch
        </h3>
        <p className="text-xs text-slate-400 mb-4">
          {activeAnnotator
            ? `Only the work of ${activeAnnotator.name} is counted in Done, Verified and Flagged.`
            : "Click a batch to see only its numbers on this page."}
        </p>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 px-2 text-slate-500 font-medium">Batch</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Images</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Done</th>
                <th className="text-left py-2 px-2 text-slate-500 font-medium w-40">Progress</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Done in range</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Verified</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Flagged</th>
                <th className="text-right py-2 px-2 text-slate-500 font-medium">Annotators</th>
              </tr>
            </thead>
            <tbody>
              {(data.by_batch || []).map((b) => {
                const selected = String(b.id) === batchId;
                return (
                  <tr
                    key={b.id}
                    onClick={() => setFilter("batch", selected ? "" : b.id)}
                    title={selected ? "Click to remove this filter" : "Click to filter by this batch"}
                    className={`border-b border-slate-100 cursor-pointer ${
                      selected ? "bg-blue-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="py-2 px-2 text-slate-700 font-medium">{b.name}</td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {b.total_images.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {b.done.toLocaleString()}
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 rounded-full"
                            style={{ width: `${Math.min(b.progress, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-slate-500 w-12 text-right">
                          {b.progress}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {b.done_in_range.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {b.verified.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {b.flagged.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">{b.annotators}</td>
                  </tr>
                );
              })}
              {(data.by_batch || []).length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No batches match these filters
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts Row 1: Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Annotations Trend */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-blue-600" />
            Annotations Over Time
          </h3>
          <Plot
            data={[
              {
                x: data.trends.annotations.map((d) => formatPeriod(d.period)),
                y: data.trends.annotations.map((d) => d.count),
                type: "scatter",
                mode: "lines+markers",
                fill: "tozeroy",
                line: { color: "#3b82f6", width: 2 },
                marker: { size: 6, color: "#3b82f6" },
                fillcolor: "rgba(59, 130, 246, 0.1)",
                name: "Annotations",
              },
            ]}
            layout={{
              ...plotLayout,
              title: "",
              height: 300,
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>

        {/* Images Trend */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <Image className="w-5 h-5 text-green-600" />
            Images Completed Over Time
          </h3>
          <Plot
            data={[
              {
                x: data.trends.images.map((d) => formatPeriod(d.period)),
                y: data.trends.images.map((d) => d.count),
                type: "bar",
                marker: {
                  color: "#22c55e",
                },
                name: "Images",
              },
            ]}
            layout={{
              ...plotLayout,
              title: "",
              height: 300,
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>
      </div>

      {/* Annotator Activity Chart - Full Width */}
      {data.trends.by_annotator && data.trends.by_annotator.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <Users className="w-5 h-5 text-purple-600" />
            Annotator Activity Over Time
          </h3>
          <Plot
            data={data.trends.by_annotator.map((annotator) => ({
              x: annotator.data.map((d) => formatPeriod(d.period)),
              y: annotator.data.map((d) => d.count),
              type: "scatter",
              mode: "lines+markers",
              name: annotator.name,
              line: { color: annotator.color, width: 2 },
              marker: { size: 6, color: annotator.color },
            }))}
            layout={{
              ...plotLayout,
              title: "",
              height: 350,
              showlegend: true,
              legend: {
                orientation: "h",
                y: -0.2,
                x: 0.5,
                xanchor: "center",
              },
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>
      )}

      {/* Charts Row 2: Quality & Class Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Quality Distribution Pie */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            Quality Distribution
          </h3>
          <Plot
            data={[
              {
                values: [
                  data.quality.distribution.okay || 0,
                  data.quality.distribution.blurry || 0,
                  data.quality.distribution.pixelated || 0,
                  data.quality.distribution.small_object || 0,
                  data.quality.distribution.unknown || 0,
                ],
                labels: [
                  "Okay",
                  "Blurry",
                  "Pixelated",
                  "Small Object",
                  "Unknown",
                ],
                type: "pie",
                hole: 0.4,
                marker: {
                  colors: [
                    "#22c55e",
                    "#f59e0b",
                    "#ef4444",
                    "#8b5cf6",
                    "#94a3b8",
                  ],
                },
                textinfo: "percent",
                textposition: "outside",
              },
            ]}
            layout={{
              ...plotLayout,
              height: 280,
              showlegend: true,
              legend: { orientation: "h", y: -0.1 },
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>

        {/* Class Distribution Bar */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 lg:col-span-2">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <Box className="w-5 h-5 text-purple-600" />
            Class Distribution (Top 15)
          </h3>
          <Plot
            data={[
              {
                x: data.class_distribution.map((d) => d.name),
                y: data.class_distribution.map((d) => d.count),
                type: "bar",
                marker: {
                  color: data.class_distribution.map((d) => d.color),
                },
              },
            ]}
            layout={{
              ...plotLayout,
              height: 280,
              xaxis: {
                ...plotLayout.xaxis,
                tickangle: -45,
              },
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>
      </div>

      {/* Charts Row 3: Flagged Images & Batches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Flagged Images Stats */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <Flag className="w-5 h-5 text-red-600" />
            Flagged Images Trend
          </h3>
          <div className="flex gap-6 mb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-red-600">
                {data.quality.flagged_images}
              </p>
              <p className="text-xs text-slate-500">Currently Flagged</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-green-600">
                {data.quality.rectified_images}
              </p>
              <p className="text-xs text-slate-500">Rectified</p>
            </div>
          </div>
          <Plot
            data={[
              {
                x: data.trends.flagged.map((d) => formatPeriod(d.period)),
                y: data.trends.flagged.map((d) => d.count),
                type: "scatter",
                mode: "lines+markers",
                line: { color: "#ef4444", width: 2 },
                marker: { size: 6, color: "#ef4444" },
                name: "Flagged",
              },
            ]}
            layout={{
              ...plotLayout,
              title: "",
              height: 200,
            }}
            config={plotConfig}
            style={{ width: "100%" }}
          />
        </div>

        {/* Batch Status */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            Batch Status Overview
          </h3>
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="text-center p-3 bg-blue-50 rounded-lg">
              <p className="text-2xl font-bold text-blue-600">
                {data.batches.by_status.ready || 0}
              </p>
              <p className="text-xs text-slate-500">Ready</p>
            </div>
            <div className="text-center p-3 bg-amber-50 rounded-lg">
              <p className="text-2xl font-bold text-amber-600">
                {data.batches.by_status.in_progress || 0}
              </p>
              <p className="text-xs text-slate-500">In Progress</p>
            </div>
            <div className="text-center p-3 bg-green-50 rounded-lg">
              <p className="text-2xl font-bold text-green-600">
                {data.batches.by_status.completed || 0}
              </p>
              <p className="text-xs text-slate-500">Completed</p>
            </div>
          </div>
          {data.batches.active.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              <p className="text-xs text-slate-500 font-medium">
                Active Batches Progress
              </p>
              {data.batches.active.map((batch) => {
                const progress =
                  batch.active_images > 0
                    ? Math.round(
                        (batch.done_images / batch.active_images) * 100,
                      )
                    : 0;
                return (
                  <div key={batch.id} className="text-sm">
                    <div className="flex justify-between text-slate-600 mb-1">
                      <span className="truncate max-w-[70%]">{batch.name}</span>
                      <span className="font-medium">{progress}%</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-2">
                      <div
                        className="bg-blue-600 h-2 rounded-full transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tables Row: Annotator Performance & QA Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Annotator Performance */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600" />
            Annotator speed, per task
            {activeBatch && (
              <span className="text-xs font-normal text-slate-400">
                in {activeBatch.name}
              </span>
            )}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-2 text-slate-500 font-medium">
                    Name
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Images
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Boxes
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Time (h)
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Avg s/frame
                  </th>
                </tr>
              </thead>
              <tbody>
                {perfByTask.map((group) => [
                  perfByTask.length > 1 || !task ? (
                    <tr key={`h-${group.task}`}>
                      <td colSpan={5} className="pt-3 pb-1 px-2 text-xs font-semibold text-slate-500">
                        {TASK_LABELS[group.task]}
                      </td>
                    </tr>
                  ) : null,
                  ...group.rows.map((annotator) => (
                  <tr
                    key={`${group.task}-${annotator.id}`}
                    onClick={() =>
                      setFilter(
                        "annotator",
                        String(annotator.id) === annotatorId ? "" : annotator.id,
                      )
                    }
                    title={
                      String(annotator.id) === annotatorId
                        ? "Click to remove this filter"
                        : "Click to filter by this annotator"
                    }
                    className={`border-b border-slate-100 cursor-pointer ${
                      String(annotator.id) === annotatorId
                        ? "bg-purple-50"
                        : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="py-2 px-2 text-slate-700">
                      {annotator.name}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {annotator.images.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {annotator.boxes.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {annotator.time_hours}
                    </td>
                    <td className="py-2 px-2 text-right">
                      <span
                        title={`Middle speed for ${TASK_LABELS[group.task].toLowerCase()}: ${group.median}s`}
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          annotator.avg_speed <= group.median
                            ? "bg-green-100 text-green-700"
                            : annotator.avg_speed <= group.median * 1.5
                              ? "bg-amber-100 text-amber-700"
                              : "bg-red-100 text-red-700"
                        }`}
                      >
                        {annotator.avg_speed}s
                      </span>
                    </td>
                  </tr>
                  )),
                ])}
                {data.annotator_performance.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No annotator data available
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* QA Stats by Annotator */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            QA Issues by Annotator
            {activeBatch && (
              <span className="text-xs font-normal text-slate-400">
                all batches (not stored per batch)
              </span>
            )}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 px-2 text-slate-500 font-medium">
                    Name
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Validated
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Issues
                  </th>
                  <th className="text-right py-2 px-2 text-slate-500 font-medium">
                    Error Rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.qa_stats.map((annotator, idx) => (
                  <tr
                    key={idx}
                    className="border-b border-slate-100 hover:bg-slate-50"
                  >
                    <td className="py-2 px-2 text-slate-700">
                      {annotator.name}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {annotator.validated.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span className="text-amber-600">
                          {annotator.blurry}
                        </span>
                        <span className="text-slate-300">/</span>
                        <span className="text-red-600">
                          {annotator.pixelated}
                        </span>
                        <span className="text-slate-300">/</span>
                        <span className="text-purple-600">
                          {annotator.small_object}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          annotator.error_rate < 5
                            ? "bg-green-100 text-green-700"
                            : annotator.error_rate < 15
                              ? "bg-amber-100 text-amber-700"
                              : "bg-red-100 text-red-700"
                        }`}
                      >
                        {annotator.error_rate}%
                      </span>
                    </td>
                  </tr>
                ))}
                {data.qa_stats.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      No QA data available
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-3 text-xs text-slate-400 flex items-center gap-4">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-500" /> Blurry
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-red-500" /> Pixelated
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-purple-500" /> Small
              Object
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
