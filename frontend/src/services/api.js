import axios from 'axios';

// Use relative URL by default so nginx can proxy to backend
// This ensures clients access the API through the same server they loaded the page from
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || '/api';

// Create axios instance - uses URL from .env
const api = axios.create({
  baseURL: BACKEND_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  // Increase timeout for large uploads (10 minutes)
  timeout: 600000,
});

// Add auth token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle auth errors
const handleAuthError = (error) => {
  if (error.response?.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
  }
  return Promise.reject(error);
};

// Log API performance metrics from backend timing headers
const logPerformance = (response) => {
  if (import.meta.env.DEV) {
    const duration = response.headers['x-request-duration-ms'];
    const queries = response.headers['x-query-count'];
    if (duration && queries) {
      const method = response.config.method.toUpperCase();
      const url = response.config.url;
      const isWarn = parseInt(duration) > 500 || parseInt(queries) > 20;
      const logFn = isWarn ? console.warn : console.debug;
      logFn(
        `[API] ${method} ${url} → ${duration}ms, ${queries} queries, status=${response.status}`
      );
    }
  }
  return response;
};

api.interceptors.response.use(logPerformance, handleAuthError);

// Auth API
export const authAPI = {
  login: (username, password) =>
    api.post('/auth/login/', { username, password }),
  register: (data) => api.post('/auth/register/', data),
  getCurrentUser: () => api.get('/auth/me/'),
  changePassword: (data) => api.post('/auth/update-password/', data),
};

// Users API
export const usersAPI = {
  getAll: (params) => api.get('/users/', { params }),
  getById: (id) => api.get(`/users/${id}/`),
  create: (data) => api.post('/users/', data),
  update: (id, data) => api.patch(`/users/${id}/`, data),
  delete: (id) => api.delete(`/users/${id}/`),
  // Soft delete. The check tells how many unfinished images the user still holds.
  deactivateCheck: (id) => api.get(`/users/${id}/deactivate/`),
  deactivate: (id, releaseImages = true) =>
    api.post(`/users/${id}/deactivate/`, { release_images: releaseImages }),
  getAnnotators: () => api.get('/users/annotators/'),
};

// Batches API
// Projects API. A project is a group of batches.
export const projectsAPI = {
  getAll: () => api.get('/projects/'),
  getById: (id) => api.get(`/projects/${id}/`),
  create: (data) => api.post('/projects/', data),
  update: (id, data) => api.patch(`/projects/${id}/`, data),
  delete: (id) => api.delete(`/projects/${id}/`),
};

export const batchesAPI = {
  // params: { project: id } gives the batches of one project.
  getAll: (params) => api.get('/batches/', { params }),
  getById: (id) => api.get(`/batches/${id}/`),
  // The batches that images of this batch can be moved to.
  getMoveTargets: (id) => api.get(`/batches/${id}/move_targets/`),
  create: (data) => api.post('/batches/', data),
  update: (id, data) => api.patch(`/batches/${id}/`, data),
  createFromVideos: (data) => api.post('/batches/create_from_videos/', data),
  createFromFile: (formData) =>
    api.post('/batches/create_from_file/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  createFromVideoFile: (formData) =>
    api.post('/batches/create_from_video_file/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  // Import videos from a Cloudflare R2 bucket. The bucket keys go in the POST body only
  // (never in a URL) and are not stored anywhere by the app or the server.
  importR2Browse: (data) => api.post('/batches/import-r2/browse/', data),
  importR2Start: (data) => api.post('/batches/import-r2/start/', data),
  delete: (id) => api.delete(`/batches/${id}/`),
  updateLabels: (id, labels) =>
    api.post(`/batches/${id}/update_labels/`, { labels }),
  markCompleted: (id) => api.post(`/batches/${id}/mark_completed/`),
  getImages: (id, params) => api.get(`/batches/${id}/images/`, { params }),
  getStats: (id) => api.get(`/batches/${id}/stats/`),
  getDownloadStatus: (id) => api.get(`/batches/${id}/download_status/`),
  // "Add data to a batch": the import runs as a job of the batch. Same answer shape as
  // getDownloadStatus. The create calls above start one when the body has "append_to".
  getAddDataStatus: (id, jobId) =>
    api.get(`/batches/${id}/add_data_status/`, { params: { job: jobId } }),
  getAddDataJobs: (id) => api.get(`/batches/${id}/add_data_jobs/`),
  // Annotation quality validation
  validateAnnotations: (id, params = {}) =>
    api.post(`/batches/${id}/validate_annotations/`, params),
  validateImageAnnotations: (id, params = {}) =>
    api.post(`/batches/${id}/validate_image_annotations/`, params),
  getValidationSummary: (id) => api.get(`/batches/${id}/validation_summary/`),
  getAnnotatorQAStats: (id) => api.get(`/batches/${id}/annotator_qa_stats/`),
  getAllImageIds: (id, params = {}) => api.get(`/batches/${id}/all_image_ids/`, { params }),
  getQualityIssues: (id, params = {}) =>
    api.get(`/batches/${id}/quality_issues/`, { params }),
  getFlaggedImages: (id) => api.get(`/batches/${id}/flagged_images/`),
  downloadToServer: (id, name, downloadLocally = true, { imageIds, filters, limitCount, pick } = {}) => {
    const payload = { name, download_locally: downloadLocally };
    if (imageIds?.length > 0) payload.image_ids = imageIds;
    if (filters && Object.keys(filters).length > 0) payload.filters = filters;
    // Export only part of the scope: limitCount images, picked "spread", "random" or "first".
    if (limitCount != null) {
      payload.limit_count = limitCount;
      payload.pick = pick || "spread";
    }
    return api.post(`/batches/${id}/download_to_server/`, payload);
  },
  // How many images an export scope has and about how big they are.
  getExportEstimate: (id, { imageIds, filters } = {}) => {
    const payload = {};
    if (imageIds?.length > 0) payload.image_ids = imageIds;
    if (filters && Object.keys(filters).length > 0) payload.filters = filters;
    return api.post(`/batches/${id}/export_estimate/`, payload);
  },
  getServerDownloadStatus: (id) =>
    api.get(`/batches/${id}/server_download_status/`),
  getDownloadZipUrl: (id) => {
    const token = localStorage.getItem('token');
    return `${BACKEND_URL}/batches/${id}/download_zip/?token=${encodeURIComponent(token)}`;
  },
};

// Images API
export const imagesAPI = {
  getAll: (params) => api.get('/images/', { params }),
  getById: (id) => api.get(`/images/${id}/`),
  getImageUrl: (id) => `${BACKEND_URL}/images/${id}/serve/`,
  saveAnnotations: (id, data) =>
    api.post(`/images/${id}/save_annotations/`, data),
  updateStatus: (id, status) =>
    api.post(`/images/${id}/update_status/`, { status }),
  // Classification projects: set the one class of an image. An empty body clears it.
  classify: (id, data) => api.post(`/images/${id}/classify/`, data),
  // Reviewers: give many images of one batch the same class.
  bulkClassify: (data) => api.post('/images/bulk_classify/', data),
  verify: (id) => api.post(`/images/${id}/verify/`),
  // Reviewers: nothing to annotate in this image. It leaves the work lists.
  skip: (id) => api.post(`/images/${id}/skip/`),
  unskip: (id) => api.post(`/images/${id}/unskip/`),
  flag: (id, reason) => api.post(`/images/${id}/flag/`, { reason }),
  rectify: (id) => api.post(`/images/${id}/rectify/`),
  delete: (id) => api.delete(`/images/${id}/`),
  bulkDelete: (data) => api.post('/images/bulk_delete/', data),
  // { image_ids, target_batch_id }: moves the images, with their boxes, to another batch.
  bulkMove: (data) => api.post('/images/bulk_move/', data),
  getMyWork: () => api.get('/images/my_work/'),
  getTrash: (params) => api.get('/images/trash/', { params }),
  restore: (data) => api.post('/images/restore/', data),
  permanentDelete: (data) => api.post('/images/permanent_delete/', data),
};

// Assignments API
export const assignmentsAPI = {
  getAll: () => api.get('/assignments/'),
  create: (data) => api.post('/assignments/', data),
  getByBatch: (batchId) =>
    api.get('/assignments/by_batch/', { params: { batch_id: batchId } }),
  smartAssign: (data) => api.post('/assignments/smart_assign/', data),
  reallocateWork: (data) => api.post('/assignments/reallocate_work/', data),
  reassignImages: (data) => api.post('/assignments/reassign_images/', data),
  getBatchAnnotatorSummary: (batchId) =>
    api.get('/assignments/batch_annotator_summary/', { params: { batch_id: batchId } }),
  // Speed, images per day and backlog of each annotator, for the assign dialog.
  getAnnotatorSpeeds: (batchId) =>
    api.get('/assignments/annotator_speeds/', { params: { batch_id: batchId } }),
};

// Annotations API
export const annotationsAPI = {
  getByImage: (imageId) =>
    api.get('/annotations/', { params: { image: imageId } }),
  suppressIssue: (id, data) =>
    api.post(`/annotations/${id}/suppress_issue/`, data),
};

// YOLO Models API
export const yoloModelsAPI = {
  getAll: (params) => api.get('/yolo-models/', { params }),
  getById: (id) => api.get(`/yolo-models/${id}/`),
  getActive: () => api.get('/yolo-models/active_models/'),
  upload: (formData) =>
    api.post('/yolo-models/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id, data) => api.patch(`/yolo-models/${id}/`, data),
  delete: (id) => api.delete(`/yolo-models/${id}/`),
  toggleActive: (id) => api.post(`/yolo-models/${id}/toggle_active/`),
  updateClassNames: (id, classNames) =>
    api.post(`/yolo-models/${id}/update_class_names/`, { class_names: classNames }),
};

// Dashboard API. "tz" is this browser's offset from UTC in minutes, so "today" is the user's today.
export const dashboardAPI = {
  get: () =>
    api.get('/dashboard/', { params: { tz: -new Date().getTimezoneOffset(), detail: 'web' } }),
};

// Analytics API (ML Engineers only)
export const analyticsAPI = {
  get: (params) => api.get('/analytics/', { params }),
};

// Model training: jobs, runs and GPUs (ML engineers and super admins only).
export const trainingAPI = {
  // template: 'yolo_detect' (default) or 'yolo_classify'. The projects, start models and
  // defaults in the answer are the ones of that kind of training.
  options: (template) => api.get('/training/options/', { params: template ? { template } : {} }),
  // data: the "data" part of a job config. Gives image and class counts.
  preview: (data) => api.post('/training/preview/', { data }),
  getJobs: () => api.get('/training/jobs/'),
  getJob: (id) => api.get(`/training/jobs/${id}/`),
  createJob: (data) => api.post('/training/jobs/', data),
  updateJob: (id, data) => api.patch(`/training/jobs/${id}/`, data),
  deleteJob: (id) => api.delete(`/training/jobs/${id}/`),
  // body: { config: { params, extra, data: { reuse_run } }, gpu_count, priority }, all optional.
  runJob: (id, body = {}) => api.post(`/training/jobs/${id}/run/`, body),
  cloneJob: (id, body = {}) => api.post(`/training/jobs/${id}/clone/`, body),
  // params: { job, status } (status can be a comma list)
  getRuns: (params) => api.get('/training/runs/', { params }),
  getRun: (id) => api.get(`/training/runs/${id}/`),
  // The runs of one project with the numbers of every epoch. group: a group key, or nothing
  // for the project with the newest run.
  compare: (group) => api.get('/training/compare/', { params: group ? { group } : {} }),
  deleteRun: (id) => api.delete(`/training/runs/${id}/`),
  stopRun: (id) => api.post(`/training/runs/${id}/stop/`),
  // body: {} = same run again, { resume: true } = continue, { same_data: true } = same snapshot.
  retryRun: (id, body = {}) => api.post(`/training/runs/${id}/retry/`, body),
  // Adds the weights of a run to the Models page. body: { name, version, description, weights: "best" | "last" }.
  registerRunModel: (id, body) => api.post(`/training/runs/${id}/register/`, body),
  // Asks the trainer to validate the weights of a finished run. It starts when a GPU is free.
  validateRun: (id) => api.post(`/training/runs/${id}/validate/`),
  // Without an offset the server sends the last part of the log.
  runLogs: (id, offset) =>
    api.get(`/training/runs/${id}/logs/`, {
      params: offset === undefined || offset === null ? {} : { offset },
    }),
  runFiles: (id) => api.get(`/training/runs/${id}/files/`),
  downloadRunFile: (id, path) =>
    api.get(`/training/runs/${id}/files/${path.split('/').map(encodeURIComponent).join('/')}`, {
      responseType: 'blob',
    }),
  compute: () => api.get('/training/compute/'),
};

// The AI admin: checks annotated images by itself (admins only).
// Make a classification batch from the boxes of detection batches.
export const cropsAPI = {
  options: () => api.get('/crops/options/'),
  // options: which batches, the crop style and so on. Gives counts and a few sample crops.
  preview: (options) => api.post('/crops/preview/', { options }),
  // body: { options, project_id or project_name, batch_name }
  create: (body) => api.post('/crops/', body),
};

export const aiAdminAPI = {
  status: () => api.get('/ai-admin/status/'),
  // Turns the judge model on or off. The worker starts or stops it within seconds.
  setJudge: (on) => api.post('/ai-admin/judge/', { on }),
  // body: { mode: "off" | "shadow" | "live", rules, resume: true }, all optional.
  // "mode" sets every batch of the project. "rules" are for batches without own rules.
  updateProject: (id, body) => api.patch(`/ai-admin/projects/${id}/`, body),
  // The switch and the labelling rules of one batch. body: { mode, rules }, both optional.
  updateBatch: (id, body) => api.patch(`/ai-admin/batches/${id}/`, body),
  // The steps of the AI admin after event id "after". Without it: the last steps.
  live: (after) => api.get('/ai-admin/live/', { params: after ? { after } : {} }),
  presence: (batch) => api.get('/ai-admin/presence/', { params: batch ? { batch } : {} }),
  frames: (image, around = 12) => api.get('/ai-admin/frames/', { params: { image, around } }),
  // params: { project, batch, verdict, mode, page }. verdict "similar" = copied verdicts.
  decisions: (params) => api.get('/ai-admin/decisions/', { params }),
  decision: (id) => api.get(`/ai-admin/decisions/${id}/`),
  // Puts images back to how they were before the AI admin changed them.
  // body: { decision } for one image, or { project, batch, from, to, dry_run } for many.
  undo: (body) => api.post('/ai-admin/undo/', body),
  // Accepts or takes back a result for one image. Answers the decision with all details.
  // body: { action: "fix" | "fix_all" | "ignore" | "unignore" | "revert_fix" | "verify" | "flag" | "revert", box, fix, reason }
  act: (id, body) => api.post(`/ai-admin/decisions/${id}/action/`, body),
  // Verifies every image the AI admin called "verified". body: { project, batch, dry_run }.
  applyVerified: (body) => api.post('/ai-admin/apply-verified/', body),
  // Tickets: an annotator says the AI admin was wrong about a box.
  tickets: (params) => api.get('/ai-admin/tickets/', { params }),
  raiseTicket: (body) => api.post('/ai-admin/tickets/', body),
  resolveTicket: (id, body) => api.post(`/ai-admin/tickets/${id}/resolve/`, body),
  // What the AI admin did to one image, for the annotation screen. For every user.
  overlay: (image) => api.get('/ai-admin/overlay/', { params: { image } }),
  stats: (project) => api.get('/ai-admin/stats/', { params: project ? { project } : {} }),
  // Makes the AI admin check the images of a project or one batch again.
  // body: { project, batch, dry_run }.
  recheck: (body) => api.post('/ai-admin/recheck/', body),
  compare: (project) => api.get('/ai-admin/compare/', { params: project ? { project } : {} }),
};

// Messages for the logged-in user, shown under the bell.
export const notificationsAPI = {
  list: () => api.get('/notifications/'),
  // body: { ids: [...] } or { all: true }. Answers the list again.
  read: (body) => api.post('/notifications/', body),
};

// Claude connections through the MCP server (Profile page).
export const mcpAPI = {
  connections: () => api.get('/mcp/connections/'),
  revoke: (id) => api.post(`/mcp/connections/${id}/revoke/`),
};

// Installers for the desktop and Android apps. Public, works without a login.
export const downloadsAPI = {
  get: () => api.get('/downloads/'),
};

export default api;

