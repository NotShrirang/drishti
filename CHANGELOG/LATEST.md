# Latest Commit Summary

## Selective Image Download for Batch Export

**Date:** February 12, 2026
**Last Updated:** February 12, 2026

---

## Overview

Extended the batch download feature to support exporting a subset of images. Users can now choose between five export scopes: All Images, Annotated Images, Verified Images, Filtered Images (matching current grid filters), or Selected Images (manually checked via multi-select). The backend was refactored with a dict-based filter helper to support POST-based filtering alongside the existing GET-based query param filters.

## Key Changes

### Export Scope Selection

The download modal now displays radio card options for choosing which images to export:

- **All Images** — always shown, exports every active image in the batch
- **Annotated Images** — always shown, exports only images with status "annotated"
- **Verified Images** — always shown, exports only images with status "verified"
- **Filtered Images** — shown when grid filters are active, exports images matching current filters
- **Selected Images** — shown when checkboxes are used, exports manually selected images

The modal auto-selects the most specific scope based on current UI state (selected > filtered > all).

### Backend Filter Refactor

- Extracted `_apply_image_filters_from_dict()` from `_apply_image_filters()` to enable dict-based filtering via POST body
- `download_to_server` endpoint accepts optional `image_ids` and `filters` parameters
- Image IDs are resolved upfront before spawning the background download thread
- Fully backward compatible — no params means all images (existing behavior)

## Technical Details

### Files Modified

- `backend/core/views.py` — Filter refactor, download endpoint params, async worker filtering
- `frontend/src/pages/BatchDetail.jsx` — Scope state, radio card UI, download handler
- `frontend/src/services/api.js` — Extended downloadToServer API signature

### Download Scope Flow

```
User opens download modal
  → openDownloadModal() auto-selects scope
  → User picks scope via radio cards
  → Click Download
  → Handler builds scopeOpts based on selection:
      "selected"  → { imageIds: [...] }
      "filtered"  → { filters: { status, assignment, ... } }
      "annotated" → { filters: { status: "annotated" } }
      "verified"  → { filters: { status: "verified" } }
      "all"       → {} (no extra params)
  → API sends POST with scope params
  → Backend resolves matching image IDs
  → Background thread downloads only matching images
```

## User Impact

- Admins can export only the images they need (e.g., verified images for model training)
- Reduces download time and disk usage for large batches
- Works with existing filter and multi-select workflows
- No change to existing "download all" behavior

---

_This commit builds on the server download feature (Feb 6) and server-only option (Feb 11)._
