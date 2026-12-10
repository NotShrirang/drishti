// Remembers the image a user had open last in each batch, in this browser.
// "Continue" on My Work (and any link that opens a batch without naming an image)
// starts there again. Kept per user, so two people on one PC do not mix.

const key = (batchId) => {
  let userId = "anon";
  try {
    userId = JSON.parse(localStorage.getItem("user"))?.id ?? "anon";
  } catch {
    // Broken value in storage: fall back to the shared key.
  }
  return `drishti_last_image_${userId}_${batchId}`;
};

export const getLastImage = (batchId) => {
  try {
    const id = parseInt(localStorage.getItem(key(batchId)), 10);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
};

export const setLastImage = (batchId, imageId) => {
  try {
    localStorage.setItem(key(batchId), String(imageId));
  } catch {
    // Storage full or blocked. Continue then starts at the first image that is not done.
  }
};
