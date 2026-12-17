// Upload of one big file in pieces (1 MB to 60 GB). See backend/core/uploads.py.
//
// Why pieces: every proxy on the way has a size limit for one request (Cloudflare stops
// at 100 MB), and one lost connection would restart a single big request from zero.
//
// - A piece that fails is sent again, after a short wait that grows up to 30 seconds.
//   Before that the server is asked which byte it has, so no byte is sent twice for nothing.
// - "413 too large" from a proxy halves the piece size, down to 1 MB.
// - The file is read from disk piece by piece (file.slice), so a 50 GB file does not need
//   50 GB of memory.
import api from "./api";

const MB = 1024 * 1024;
const SMALLEST_PIECE = 1 * MB;
const MAX_TRIES = 10;

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Upload cancelled", "AbortError"));
    });
  });

export const isCancel = (error) =>
  error?.name === "AbortError" || error?.name === "CanceledError" || error?.code === "ERR_CANCELED";

/**
 * Upload `file` and return the upload id for a batch endpoint ("upload_id").
 * onProgress({ sent, total, bytesPerSecond, retrying }) is called a few times per second.
 * `signal` (AbortController) cancels the upload and removes the part already on the server.
 */
export async function uploadInPieces(file, { onProgress, signal } = {}) {
  const started = await api.post(
    "/uploads/",
    { filename: file.name, size: file.size },
    { signal },
  );
  const id = started.data.id;
  let pieceSize = started.data.piece_size || 32 * MB;
  let sent = 0;
  let tries = 0;

  // Speed over the last few seconds, so the number follows the real connection.
  const samples = [{ at: Date.now(), sent: 0 }];
  const report = (now, retrying = false) => {
    const at = Date.now();
    samples.push({ at, sent: now });
    while (samples.length > 2 && at - samples[0].at > 8000) samples.shift();
    const seconds = (at - samples[0].at) / 1000;
    const bytesPerSecond = seconds > 0.5 ? (now - samples[0].sent) / seconds : 0;
    onProgress?.({ sent: now, total: file.size, bytesPerSecond, retrying });
  };

  try {
    while (sent < file.size) {
      const piece = file.slice(sent, Math.min(sent + pieceSize, file.size));
      try {
        const response = await api.put(`/uploads/${id}/`, piece, {
          params: { offset: sent },
          headers: { "Content-Type": "application/octet-stream" },
          timeout: 0,
          signal,
          onUploadProgress: (e) => report(sent + Math.min(e.loaded, piece.size)),
        });
        sent = response.data.received;
        tries = 0;
        report(sent);
      } catch (error) {
        if (isCancel(error) || signal?.aborted) throw error;
        const status = error.response?.status;
        if (status === 413 && pieceSize > SMALLEST_PIECE) {
          pieceSize = Math.max(SMALLEST_PIECE, Math.floor(pieceSize / 2));
          continue;
        }
        if (status === 409 && typeof error.response.data?.received === "number") {
          sent = error.response.data.received;
          continue;
        }
        // 401, 403 and 404 do not get better by trying again.
        if ([401, 403, 404].includes(status)) throw error;
        tries += 1;
        if (tries > MAX_TRIES) throw error;
        report(sent, true);
        await sleep(Math.min(30000, 1000 * 2 ** (tries - 1)), signal);
        const before = sent;
        try {
          const state = await api.get(`/uploads/${id}/`, { signal });
          sent = state.data.received;
        } catch (stateError) {
          if (isCancel(stateError) || stateError.response?.status === 404) throw stateError;
          // The server is still not reachable. The loop tries the piece again.
        }
        // The same piece failed 3 times and not one byte of it arrived. A proxy that
        // refuses big requests can look like this (it cuts the connection and the browser
        // never sees its "413"). Smaller pieces also do better on a bad connection.
        if (tries >= 3 && sent === before && pieceSize > SMALLEST_PIECE) {
          pieceSize = Math.max(SMALLEST_PIECE, Math.floor(pieceSize / 2));
        }
      }
    }
    return id;
  } catch (error) {
    // Do not leave a half file on the server.
    api.delete(`/uploads/${id}/`).catch(() => {});
    throw error;
  }
}

/**
 * Upload several files, three at a time, and return their upload ids in the same order
 * (for "upload_ids" of a batch endpoint).
 * onProgress({ sent, total, bytesPerSecond, retrying, filesDone, filesTotal }).
 * If one file fails or the upload is cancelled, the files already on the server are removed.
 */
export async function uploadFiles(files, { onProgress, signal } = {}) {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const sentOf = files.map(() => 0);
  const retryingOf = files.map(() => false);
  const ids = files.map(() => null);
  let filesDone = 0;
  let next = 0;
  // Stops the other files when one fails. Follows the caller's signal too.
  const stop = new AbortController();
  signal?.addEventListener("abort", () => stop.abort());

  const samples = [{ at: Date.now(), sent: 0 }];
  let lastReport = 0;
  const report = (force = false) => {
    const at = Date.now();
    if (!force && at - lastReport < 200) return;
    lastReport = at;
    const sent = sentOf.reduce((sum, n) => sum + n, 0);
    samples.push({ at, sent });
    while (samples.length > 2 && at - samples[0].at > 8000) samples.shift();
    const seconds = (at - samples[0].at) / 1000;
    onProgress?.({
      sent,
      total,
      bytesPerSecond: seconds > 0.5 ? (sent - samples[0].sent) / seconds : 0,
      retrying: retryingOf.some(Boolean),
      filesDone,
      filesTotal: files.length,
    });
  };

  const worker = async () => {
    while (next < files.length && !stop.signal.aborted) {
      const index = next++;
      ids[index] = await uploadInPieces(files[index], {
        signal: stop.signal,
        onProgress: (p) => {
          sentOf[index] = p.sent;
          retryingOf[index] = Boolean(p.retrying);
          report();
        },
      });
      sentOf[index] = files[index].size;
      retryingOf[index] = false;
      filesDone += 1;
      report(true);
    }
  };

  report(true);
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(3, files.length) }, async () => {
      try {
        await worker();
      } catch (error) {
        stop.abort();
        throw error;
      }
    }),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) {
    // uploadInPieces removed the file it was sending. Remove the finished ones too.
    ids.filter(Boolean).forEach((id) => api.delete(`/uploads/${id}/`).catch(() => {}));
    // Report the real error, not the "cancelled" of the files that were stopped after it.
    const real = results.find((r) => r.status === "rejected" && !isCancel(r.reason));
    throw (signal?.aborted ? failed : real || failed).reason;
  }
  return ids;
}

/** Remove uploads that will not be used (the batch call after them failed). */
export function discardUploads(ids) {
  (ids || []).filter(Boolean).forEach((id) => api.delete(`/uploads/${id}/`).catch(() => {}));
}

// File types the import understands, per tab of the batch window.
const IMAGE_TYPES = ["jpg", "jpeg", "png", "bmp", "webp"];
const VIDEO_TYPES = ["mp4", "avi", "mov", "mkv", "flv", "wmv", "webm"];
export const ACCEPTED_TYPES = {
  annotated: ["zip", ...IMAGE_TYPES, "txt"],
  videos: ["zip", ...VIDEO_TYPES],
};
export const extensionOf = (name) => (name.includes(".") ? name.split(".").pop().toLowerCase() : "");
export const isVideoFile = (file) => VIDEO_TYPES.includes(extensionOf(file.name));

/**
 * The files of a drop. A dropped folder gives all the files inside it (sub-folders too).
 * Stops at `limit` files.
 */
export async function filesFromDrop(dataTransfer, limit = 5000) {
  const entries = Array.from(dataTransfer.items || [])
    .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  // No folder support in this browser, or nothing but plain files.
  if (!entries.length || entries.every((entry) => entry.isFile)) {
    return Array.from(dataTransfer.files || []).slice(0, limit);
  }
  const files = [];
  const walk = async (entry) => {
    if (files.length >= limit) return;
    if (entry.isFile) {
      files.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
      return;
    }
    const reader = entry.createReader();
    // readEntries gives the content in parts. An empty part means the end.
    for (;;) {
      const part = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!part.length) break;
      for (const child of part) await walk(child);
    }
  };
  for (const entry of entries) await walk(entry);
  return files;
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 0) return "0 MB";
  if (bytes < 0.1 * MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(bytes >= 10240 * MB ? 1 : 2)} GB`;
  return `${(bytes / MB).toFixed(bytes >= 100 * MB ? 0 : 1)} MB`;
}

export function formatDuration(seconds) {
  if (!isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return "less than a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `about ${hours} h ${minutes % 60} min`;
}
