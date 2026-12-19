import { create } from 'zustand';
import { imagesAPI, batchesAPI } from '../services/api';
import { imagePrefetchCache } from '../services/imagePrefetchCache';

// Debounce utility for autosave
const createDebouncedSave = () => {
  let timeoutId = null;
  let pendingResolves = [];

  return {
    debounce: (fn, delay = 500) => {
      return () => {
        return new Promise((resolve) => {
          // Clear existing timeout
          if (timeoutId) {
            clearTimeout(timeoutId);
          }

          // Add resolve to pending list
          pendingResolves.push(resolve);

          // Set new timeout
          timeoutId = setTimeout(async () => {
            const resolves = [...pendingResolves];
            pendingResolves = [];
            timeoutId = null;

            try {
              await fn();
              resolves.forEach(r => r(true));
            } catch (error) {
              resolves.forEach(r => r(false));
            }
          }, delay);
        });
      };
    },
    cancel: () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
        pendingResolves.forEach(r => r(false));
        pendingResolves = [];
      }
    },
    flush: async (fn) => {
      // Cancel pending debounce and execute immediately
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      const resolves = [...pendingResolves];
      pendingResolves = [];

      try {
        await fn();
        resolves.forEach(r => r(true));
        return true;
      } catch (error) {
        resolves.forEach(r => r(false));
        return false;
      }
    }
  };
};

const debouncedSaveManager = createDebouncedSave();

// The annotate screen is a work list. Skipped images (a reviewer decided there is nothing
// to annotate) are not part of it. They show only with the status filter "skipped".
// Other pages, like Batch Detail, do not send this and still get them.
const workListParams = (filterParams) => ({
  ...(filterParams || {}),
  ...(filterParams?.status === 'skipped' ? {} : { exclude_status: 'skipped' }),
});

export const useAnnotationStore = create((set, get) => ({
  // Current batch and images
  currentBatch: null,
  images: [],
  totalImagesCount: 0, // Total images in batch (from API count)
  currentImageIndex: 0,
  currentImage: null,
  // The fingerprint of the server's boxes that the boxes on screen started from. Sent with
  // each save, so a save does not overwrite boxes that someone else changed since.
  baseBoxesHash: null,
  // Set when the server refused a save for that reason: { imageId, mine, server }.
  saveConflict: null,
  filterParams: null, // Filter params from URL for filtered annotation navigation

  // Annotations for current image
  annotations: [],
  selectedAnnotationId: null,

  // Class labels for current batch
  classLabels: [],

  // UI state
  showLabels: true,
  showBoxes: true,
  autoSave: true,
  isLoading: false,
  isSaving: false,
  isNavigating: false, // Prevents concurrent navigation
  hasUnsavedChanges: false,
  imageModified: false, // Tracks if any edits were made during this session

  // Save error tracking for user notifications
  saveError: null, // { message: string, timestamp: number } | null
  saveRetryCount: 0,
  maxRetries: 3,

  // Time tracking for speed stats
  imageLoadedAt: null,  // Timestamp when current image was loaded
  totalTimeSpent: 0,    // Accumulated time spent on current image (in seconds)
  lastActivityAt: null, // Last activity timestamp (for pause detection)

  // Undo/Redo history (per image, 5-minute timeout)
  history: {}, // { [imageId]: { past: [], future: [], timestamp: Date.now() } }
  HISTORY_TIMEOUT: 5 * 60 * 1000, // 5 minutes in milliseconds

  // Load batch with images
  // resumeImageId: the image the user had open last. Used only when startImageId is not given.
  loadBatch: async (batchId, startImageId = null, filterParams = null, resumeImageId = null) => {
    // Prevent concurrent batch loads
    const { isLoading, currentBatch, filterParams: currentFilterParams } = get();

    // Check if filters changed (compare serialized to handle object reference differences)
    const filtersChanged = JSON.stringify(filterParams || null) !== JSON.stringify(currentFilterParams || null);

    // If the same batch is already loaded with same filters, just navigate to the specific image if provided
    if (currentBatch && currentBatch.id === parseInt(batchId) && !filtersChanged) {
      console.log('Batch already loaded');
      if (startImageId) {
        console.log('Navigating to specific image:', startImageId);
        await get().loadImage(startImageId);
      }
      return;
    }

    // If already loading, skip
    if (isLoading) {
      console.log('Batch load skipped: already loading');
      return;
    }

    set({ isLoading: true });

    // Clear prefetch cache when loading a new batch
    imagePrefetchCache.clearAll();

    try {
      // Fetch batch info
      const batchRes = await batchesAPI.getById(batchId);

      // Fetch ONLY the first page initially for instant loading
      // Include filter params if provided (for filtered annotation navigation)
      const firstPageRes = await batchesAPI.getImages(batchId, {
        page: 1,
        page_size: 100,
        ...workListParams(filterParams),
      });

      const firstPageImages = firstPageRes.data.results;
      const totalCount = firstPageRes.data.total_count;
      const totalPages = Math.ceil(totalCount / 100);

      // Set initial state with just the first page
      set({
        currentBatch: batchRes.data,
        images: firstPageImages,
        totalImagesCount: totalCount, // Store total count for display
        classLabels: batchRes.data.class_labels || [],
        currentImageIndex: 0,
        isLoading: false,
        filterParams: filterParams || null,
      });

      // Load the first image immediately so user sees something right away
      if (firstPageImages.length > 0) {
        let imageIdToLoad = startImageId;
        if (!imageIdToLoad && resumeImageId) {
          // Start where the user stopped last time. If that image has left the list
          // (for example it got verified), start at the next one after it.
          const pick = (list) =>
            list.find((img) => img.id === resumeImageId) || list.find((img) => img.id > resumeImageId);
          let found = pick(firstPageImages);
          if (!found && totalPages > 1) {
            try {
              // The server gives the page that holds this image.
              const res = await batchesAPI.getImages(batchId, {
                page: 1,
                page_size: 100,
                around: resumeImageId,
                ...workListParams(filterParams),
              });
              found = pick(res.data.results);
            } catch (error) {
              console.error('Could not find the last opened image:', error);
            }
          }
          imageIdToLoad = found?.id;
        }
        await get().loadImage(imageIdToLoad || firstPageImages[0].id);
      }

      // Load remaining pages in the background (non-blocking)
      if (totalPages > 1) {
        console.log(`Loading remaining ${totalPages - 1} pages in background...`);
        get().loadRemainingImages(batchId, totalPages);
      }
    } catch (error) {
      console.error('Failed to load batch:', error);
      set({ isLoading: false });
    }
  },

  // Load remaining images in background (called after first page loads)
  loadRemainingImages: async (batchId, totalPages) => {
    try {
      let allRemainingImages = [];
      const { filterParams } = get();

      // Load all remaining pages
      for (let page = 2; page <= totalPages; page++) {
        const imagesRes = await batchesAPI.getImages(batchId, {
          page,
          page_size: 100,
          ...workListParams(filterParams),
        });
        allRemainingImages = [...allRemainingImages, ...imagesRes.data.results];

        // Update images array incrementally as we load each page.
        // The open image may be on a page that was not loaded yet. Its index is then
        // wrong until now, and Next / Previous would jump to the start of the list.
        set((state) => {
          const images = [...state.images, ...imagesRes.data.results];
          const at = state.currentImage ? images.findIndex((img) => img.id === state.currentImage.id) : -1;
          return at >= 0 && at !== state.currentImageIndex ? { images, currentImageIndex: at } : { images };
        });
      }

      console.log(`Background loading complete: ${allRemainingImages.length} additional images loaded`);
    } catch (error) {
      console.error('Failed to load remaining images in background:', error);
    }
  },

  // Update a specific image in the images array using provided data directly (no API call)
  // Take an image out of the list (for example after "Skip"). Returns the id of the image
  // that is now at its place, or of the last image, or null when the list is empty.
  removeImageFromList: (imageId) => {
    const images = get().images.filter((img) => img.id !== imageId);
    const at = get().images.findIndex((img) => img.id === imageId);
    set((state) => ({
      images,
      totalImagesCount: at >= 0 && state.totalImagesCount ? state.totalImagesCount - 1 : state.totalImagesCount,
    }));
    if (images.length === 0) return null;
    return images[Math.min(Math.max(at, 0), images.length - 1)].id;
  },

  updateImageInListDirect: (updatedImage) => {
    set((state) => {
      const images = [...state.images];
      const index = images.findIndex(img => img.id === updatedImage.id);
      if (index >= 0) {
        images[index] = updatedImage;
      }
      const newState = { images };
      if (state.currentImage && state.currentImage.id === updatedImage.id) {
        newState.currentImage = updatedImage;
      }
      return newState;
    });
  },

  // Update a specific image in the images array (e.g., after status change)
  updateImageInList: async (imageId) => {
    try {
      const response = await imagesAPI.getById(imageId);
      const updatedImage = response.data;

      set((state) => {
        const images = [...state.images];
        const index = images.findIndex(img => img.id === imageId);

        if (index >= 0) {
          images[index] = updatedImage;
        }

        // Also update currentImage if it's the same image
        const newState = { images };
        if (state.currentImage && state.currentImage.id === imageId) {
          newState.currentImage = updatedImage;
        }

        return newState;
      });
    } catch (error) {
      console.error('Failed to update image in list:', error);
    }
  },

  // Load single image with annotations
  loadImage: async (imageId, forceReload = false) => {
    // Prevent loading the same image that's already loaded (unless forced)
    const { currentImage, isLoading } = get();

    if (!forceReload && currentImage && currentImage.id === imageId) {
      console.log('Image already loaded, skipping');
      return;
    }

    // An open save conflict holds the user's boxes. Moving on would lose them, so stay.
    const conflict = get().saveConflict;
    if (conflict && conflict.imageId !== imageId) {
      return;
    }

    // If already loading, don't start another load (unless it's from navigation which uses isNavigating)
    if (isLoading) {
      console.log('Image load blocked: already loading');
      return;
    }

    set({ isLoading: true });

    try {
      // Check if metadata is already prefetched
      const cachedMetadata = imagePrefetchCache.getCachedMetadata(imageId);
      let image;

      if (cachedMetadata) {
        // Use cached metadata - faster!
        image = cachedMetadata;
      } else {
        // Fetch from server
        const response = await imagesAPI.getById(imageId);
        image = response.data;
      }

      // Find index in images array
      const { images } = get();
      const index = images.findIndex(img => img.id === imageId);

      // Reset time tracking for new image
      const now = Date.now();

      const annotations = image.annotations || [];

      set({
        currentImage: image,
        currentImageIndex: index >= 0 ? index : 0,
        annotations: annotations,
        baseBoxesHash: image.boxes_hash || null,
        saveConflict: null,
        classLabels: image.class_labels || get().classLabels,
        selectedAnnotationId: null,
        hasUnsavedChanges: false,
        imageModified: false,
        isLoading: false,
        // Time tracking reset
        imageLoadedAt: now,
        lastActivityAt: now,
        totalTimeSpent: 0,
      });

      // Initialize history for this image with the current state
      // This allows users to undo back to the initial state
      const { history } = get();
      if (!history[image.id] || history[image.id].past.length === 0) {
        set({
          history: {
            ...history,
            [image.id]: {
              past: [],
              future: [],
              timestamp: now,
            }
          }
        });
      }

      // Update status to being_annotated if it's inferred
      if (image.status === 'inferred') {
        await imagesAPI.updateStatus(imageId, 'being_annotated');
      }

      // Trigger prefetching of surrounding images in background
      // This happens after the current image is loaded, so it doesn't block
      setTimeout(() => {
        const currentIndex = index >= 0 ? index : 0;
        imagePrefetchCache.prefetchAroundIndex(images, currentIndex);
      }, 100);

    } catch (error) {
      console.error('Failed to load image:', error);
      set({ isLoading: false });
    }
  },

  // Track activity (called on any annotation action)
  trackActivity: () => {
    const now = Date.now();
    const { lastActivityAt, totalTimeSpent } = get();

    if (lastActivityAt) {
      const elapsed = (now - lastActivityAt) / 1000; // Convert to seconds

      // Only count time if less than 60 seconds since last activity
      // (to avoid counting inactive/idle time)
      if (elapsed < 60) {
        set({
          totalTimeSpent: totalTimeSpent + elapsed,
          lastActivityAt: now
        });
      } else {
        // User was likely idle, just update lastActivityAt
        set({ lastActivityAt: now });
      }
    } else {
      set({ lastActivityAt: now });
    }
  },

  // History management helpers
  cleanupOldHistory: () => {
    const { history, HISTORY_TIMEOUT } = get();
    const now = Date.now();
    const cleanedHistory = {};

    Object.keys(history).forEach(imageId => {
      const imageHistory = history[imageId];
      if (imageHistory && imageHistory.timestamp && (now - imageHistory.timestamp < HISTORY_TIMEOUT)) {
        cleanedHistory[imageId] = imageHistory;
      }
    });

    if (Object.keys(cleanedHistory).length !== Object.keys(history).length) {
      set({ history: cleanedHistory });
    }
  },

  pushHistory: (imageId, annotations) => {
    const { history } = get();
    const now = Date.now();

    // Clean up old history first
    get().cleanupOldHistory();

    const imageHistory = history[imageId] || { past: [], future: [], timestamp: now };

    // Deep clone annotations to preserve state
    const clonedAnnotations = JSON.parse(JSON.stringify(annotations));

    set({
      history: {
        ...history,
        [imageId]: {
          past: [...imageHistory.past, clonedAnnotations],
          future: [], // Clear future when new action is taken
          timestamp: now,
        }
      }
    });
  },

  canUndo: () => {
    const { currentImage, history } = get();
    if (!currentImage) return false;
    const imageHistory = history[currentImage.id];
    return imageHistory && imageHistory.past && imageHistory.past.length > 0;
  },

  canRedo: () => {
    const { currentImage, history } = get();
    if (!currentImage) return false;
    const imageHistory = history[currentImage.id];
    return imageHistory && imageHistory.future && imageHistory.future.length > 0;
  },

  undo: () => {
    const { currentImage, annotations, history } = get();
    if (!currentImage || !get().canUndo()) return;

    const imageId = currentImage.id;
    const imageHistory = history[imageId];
    const past = [...imageHistory.past];
    const future = [...(imageHistory.future || [])];

    // Get the last state from history
    const previousState = past.pop();

    // Push current state to future
    future.unshift(JSON.parse(JSON.stringify(annotations)));

    set({
      annotations: previousState,
      history: {
        ...history,
        [imageId]: {
          past,
          future,
          timestamp: Date.now(),
        }
      },
      hasUnsavedChanges: true,
      imageModified: true,
      selectedAnnotationId: null,
    });

    // Auto-save if enabled (debounced to batch rapid edits)
    if (get().autoSave) {
      get().debouncedAutoSave();
    }
  },

  redo: () => {
    const { currentImage, annotations, history } = get();
    if (!currentImage || !get().canRedo()) return;

    const imageId = currentImage.id;
    const imageHistory = history[imageId];
    const past = [...imageHistory.past];
    const future = [...imageHistory.future];

    // Get the next state from future
    const nextState = future.shift();

    // Push current state to past
    past.push(JSON.parse(JSON.stringify(annotations)));

    set({
      annotations: nextState,
      history: {
        ...history,
        [imageId]: {
          past,
          future,
          timestamp: Date.now(),
        }
      },
      hasUnsavedChanges: true,
      imageModified: true,
      selectedAnnotationId: null,
    });

    // Auto-save if enabled (debounced to batch rapid edits)
    if (get().autoSave) {
      get().debouncedAutoSave();
    }
  },

  // Calculate time spent on current image
  getTimeSpent: () => {
    const { imageLoadedAt, totalTimeSpent, lastActivityAt } = get();

    if (!imageLoadedAt) return 0;

    // Add any time since last tracked activity
    const now = Date.now();
    let additionalTime = 0;

    if (lastActivityAt) {
      const elapsed = (now - lastActivityAt) / 1000;
      // Only add if less than 60 seconds (user is active)
      if (elapsed < 60) {
        additionalTime = elapsed;
      }
    }

    return totalTimeSpent + additionalTime;
  },

  // Navigate to next/previous image
  goToNextImage: async () => {
    const { images, currentImageIndex, isNavigating } = get();

    if (isNavigating) return;
    if (currentImageIndex >= images.length - 1) return;

    set({ isNavigating: true });

    try {
      // Flush any pending save immediately (no 500ms debounce wait)
      await get().flushPendingSave();

      const nextImage = images[currentImageIndex + 1];
      await get().loadImage(nextImage.id);
    } catch (error) {
      console.error('Navigation error:', error);
      set({ isLoading: false });
    } finally {
      set({ isNavigating: false });
    }
  },

  goToPreviousImage: async () => {
    const { images, currentImageIndex, isNavigating } = get();

    if (isNavigating) return;
    if (currentImageIndex <= 0) return;

    set({ isNavigating: true });

    try {
      await get().flushPendingSave();

      const prevImage = images[currentImageIndex - 1];
      await get().loadImage(prevImage.id);
    } catch (error) {
      console.error('Navigation error:', error);
      set({ isLoading: false });
    } finally {
      set({ isNavigating: false });
    }
  },

  goToImage: async (index) => {
    const { images, isNavigating } = get();

    if (isNavigating) return;
    if (index < 0 || index >= images.length) return;

    set({ isNavigating: true });

    try {
      await get().flushPendingSave();

      await get().loadImage(images[index].id);
    } catch (error) {
      console.error('Navigation error:', error);
      set({ isLoading: false });
    } finally {
      set({ isNavigating: false });
    }
  },

  // Annotation management
  addAnnotation: (annotation) => {
    // Track activity
    get().trackActivity();

    // Save current state to history before making changes
    const { currentImage, annotations } = get();
    if (currentImage) {
      get().pushHistory(currentImage.id, annotations);
    }

    const newAnnotation = {
      ...annotation,
      id: `temp_${Date.now()}`,
    };

    set((state) => ({
      annotations: [...state.annotations, newAnnotation],
      hasUnsavedChanges: true,
      imageModified: true,
    }));

    // Auto-save if enabled (debounced to batch rapid edits, without time tracking)
    if (get().autoSave) {
      get().debouncedAutoSave();
    }

    return newAnnotation;
  },

  updateAnnotation: (id, updates) => {
    // Track activity
    get().trackActivity();

    // Save current state to history before making changes
    const { currentImage, annotations } = get();
    if (currentImage) {
      get().pushHistory(currentImage.id, annotations);
    }

    set((state) => ({
      annotations: state.annotations.map((ann) =>
        ann.id === id ? { ...ann, ...updates } : ann
      ),
      hasUnsavedChanges: true,
      imageModified: true,
    }));

    // Auto-save if enabled (debounced to batch rapid edits)
    if (get().autoSave) {
      get().debouncedAutoSave();
    }
  },

  deleteAnnotation: (id) => {
    // Track activity
    get().trackActivity();

    // Save current state to history before making changes
    const { currentImage, annotations } = get();
    if (currentImage) {
      get().pushHistory(currentImage.id, annotations);
    }

    set((state) => ({
      annotations: state.annotations.filter((ann) => ann.id !== id),
      selectedAnnotationId: state.selectedAnnotationId === id ? null : state.selectedAnnotationId,
      hasUnsavedChanges: true,
      imageModified: true,
    }));

    // Auto-save if enabled (debounced to batch rapid edits)
    if (get().autoSave) {
      get().debouncedAutoSave();
    }
  },

  selectAnnotation: (id) => {
    set({ selectedAnnotationId: id });
  },

  clearAnnotations: () => {
    // Track activity
    get().trackActivity();

    // Save current state to history before making changes
    const { currentImage, annotations } = get();
    if (currentImage) {
      get().pushHistory(currentImage.id, annotations);
    }

    set({
      annotations: [],
      hasUnsavedChanges: true,
      imageModified: true,
    });
  },

  // Clear save error (called by UI after displaying error)
  clearSaveError: () => {
    set({ saveError: null, saveRetryCount: 0 });
  },

  // The answer to a refused save. choice: "mine" sends my boxes again over the server's,
  // "theirs" takes the server's boxes, "both" puts both sets on the image so the user can
  // delete the doubles and save.
  resolveConflict: async (choice) => {
    const { saveConflict, currentImage } = get();
    if (!saveConflict || currentImage?.id !== saveConflict.imageId) {
      set({ saveConflict: null });
      return;
    }
    const server = saveConflict.server;
    const theirs = server.annotations || [];
    const stamp = Date.now();
    if (choice === 'theirs') {
      imagePrefetchCache.invalidate(server.id);
      get().updateImageInListDirect(server);
      set({ annotations: theirs, baseBoxesHash: server.boxes_hash, saveConflict: null,
            selectedAnnotationId: null, hasUnsavedChanges: false });
      return;
    }
    const mine = saveConflict.mine.map((ann, i) => ({ ...ann, id: `temp_${stamp}_${i}` }));
    set({
      annotations: choice === 'both' ? [...theirs, ...mine] : saveConflict.mine,
      // The next save is made on top of the server's version, so it is accepted.
      baseBoxesHash: server.boxes_hash,
      saveConflict: null,
      selectedAnnotationId: null,
      hasUnsavedChanges: true,
      imageModified: true,
    });
    if (choice === 'mine') await get().saveAnnotations(false);
  },

  // Debounced autosave - batches rapid edits into single API call
  // Returns a promise that resolves when save completes (or is skipped)
  debouncedAutoSave: debouncedSaveManager.debounce(() => {
    const store = useAnnotationStore.getState();
    return store.saveAnnotations(false);
  }, 500),

  // Flush any pending debounced save immediately (used before navigation)
  flushPendingSave: async () => {
    return await debouncedSaveManager.flush(() => {
      const store = useAnnotationStore.getState();
      return store.saveAnnotations(false);
    });
  },

  // Cancel any pending debounced save
  cancelPendingSave: () => {
    debouncedSaveManager.cancel();
  },

  // Save annotations to server with optional time tracking
  // includeTime: true = send time tracking (for manual save or navigation)
  //              false = skip time (for auto-save during editing)
  saveAnnotations: async (includeTime = true, retryAttempt = 0) => {
    const { currentImage, annotations, isSaving, hasUnsavedChanges, imageModified, maxRetries, baseBoxesHash, saveConflict } = get();

    // While a conflict is open, nothing is sent until the user picks a version.
    if (!currentImage || isSaving || saveConflict) return;

    // Only save if there are unsaved changes OR if the image was modified at all (for time tracking)
    // If neither, we skip the API call.
    if (!hasUnsavedChanges && !imageModified) return;

    // Track final activity before saving
    get().trackActivity();

    // Get time spent on this image (only if including time)
    const timeSpentSeconds = includeTime ? get().getTimeSpent() : 0;

    set({ isSaving: true, saveRetryCount: retryAttempt });

    try {
      const annotationData = annotations.map((ann) => ({
        class_label_id: ann.class_label,
        x_center: ann.x_center,
        y_center: ann.y_center,
        width: ann.width,
        height: ann.height,
      }));

      // Only set status to 'annotated' if not already verified
      // Verified images should stay verified unless explicitly changed
      const currentStatus = currentImage.status;
      const preserveStatus = currentStatus === 'verified' || currentStatus === 'skipped';

      const requestData = {
        image_id: currentImage.id,
        annotations: annotationData,
        status: preserveStatus ? currentStatus : 'annotated',
      };

      // Only include time_spent_seconds if we're tracking time
      if (includeTime && timeSpentSeconds > 0) {
        requestData.time_spent_seconds = timeSpentSeconds;
      }

      if (baseBoxesHash) requestData.base_boxes_hash = baseBoxesHash;

      const response = await imagesAPI.saveAnnotations(currentImage.id, requestData);

      // Invalidate prefetch cache for this image since annotations changed
      imagePrefetchCache.invalidate(currentImage.id);

      set({
        // The boxes on screen now match the server's.
        baseBoxesHash: response.data?.boxes_hash || baseBoxesHash,
        hasUnsavedChanges: false,
        isSaving: false,
        imageModified: includeTime ? false : get().imageModified,
        saveError: null,
        saveRetryCount: 0,
      });

      // Update image status in list (preserve verified/completed status)
      const statusToSet = preserveStatus ? currentStatus : 'annotated';
      set((state) => ({
        images: state.images.map((img) =>
          img.id === currentImage.id ? { ...img, status: statusToSet } : img
        ),
      }));

      if (includeTime && timeSpentSeconds > 0) {
        console.log(`Saved annotations with ${timeSpentSeconds.toFixed(1)}s time spent`);
      }
    } catch (error) {
      // Someone else changed the boxes since this image was opened. Do not retry: keep both
      // versions and let the user pick (see MergeConflictDialog).
      if (error.response?.status === 409 && error.response.data?.server) {
        set({
          isSaving: false,
          saveConflict: { imageId: currentImage.id, mine: annotations, server: error.response.data.server },
        });
        return;
      }

      console.error('Failed to save annotations:', error);

      const errorMessage = error.response?.data?.detail || error.message || 'Failed to save annotations';

      // Retry logic with exponential backoff
      if (retryAttempt < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, retryAttempt), 8000); // 1s, 2s, 4s, max 8s
        console.log(`Retrying save in ${delay}ms (attempt ${retryAttempt + 1}/${maxRetries})`);

        set({ isSaving: false });

        await new Promise(resolve => setTimeout(resolve, delay));
        return get().saveAnnotations(includeTime, retryAttempt + 1);
      }

      // Max retries exceeded - set error for user notification
      set({
        isSaving: false,
        saveError: {
          message: errorMessage,
          timestamp: Date.now(),
        },
        saveRetryCount: retryAttempt,
      });

      // Re-throw to let caller know save failed
      throw error;
    }
  },

  deleteImage: async (imageId) => {
    try {
      await imagesAPI.delete(imageId);

      // Invalidate prefetch cache for deleted image
      imagePrefetchCache.invalidate(imageId);

      const { images, currentImageIndex } = get();
      const newImages = images.filter(img => img.id !== imageId);

      if (newImages.length === 0) {
        set({
          images: [],
          currentImage: null,
          currentImageIndex: 0,
          annotations: [],
        });
        return;
      }

      // If we deleted the current image, we need to load a new one
      if (get().currentImage?.id === imageId) {
        const nextIndex = Math.min(currentImageIndex, newImages.length - 1);
        const nextImage = newImages[nextIndex];

        set({ images: newImages });
        await get().loadImage(nextImage.id);
      } else {
        // Just update images and currentImageIndex
        const newIndex = newImages.findIndex(img => img.id === get().currentImage?.id);
        set({
          images: newImages,
          currentImageIndex: newIndex >= 0 ? newIndex : 0
        });
      }
    } catch (error) {
      console.error('Failed to delete image:', error);
      throw error;
    }
  },

  // UI toggles
  toggleLabels: () => set((state) => ({ showLabels: !state.showLabels })),
  toggleBoxes: () => set((state) => ({ showBoxes: !state.showBoxes })),
  hideAll: () => set({ showLabels: false, showBoxes: false }),
  showAll: () => set({ showLabels: true, showBoxes: true }),
  setAutoSave: (value) => set({ autoSave: value }),
}));
