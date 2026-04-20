# Cloud Storage

Drishti supports two storage backends for image files and model weights:

1. **Cloudflare R2** — S3-compatible object storage with presigned URLs for direct browser access.
2. **Local filesystem** — fallback for dev and air-gapped deploys.

The backend auto-detects which one to use based on whether R2 credentials are set. All storage logic lives in `backend/core/storage.py`.

## When to use R2

Use R2 in any shared or production deploy. Benefits:

- **Fast browser delivery** — the API returns a 302 to a presigned URL, bypassing Django entirely.
- **Offload bandwidth** — image streaming doesn't count against your app server.
- **Geo-replication** — Cloudflare handles durability and regional caching.
- **No egress fees** — R2 is a cost win over S3 for most annotation workloads.

Stick to local for a single-machine dev setup or a disconnected environment.

## Configure R2

1. Create a Cloudflare R2 bucket (`drishti-prod`, for example).
2. Generate an R2 API token with **Object Read & Write** on that bucket.
3. Note the account-specific endpoint: `https://<account-id>.r2.cloudflarestorage.com`.
4. Set these in `backend/.env`:

```env
R2_ACCESS_KEY_ID=<token access key>
R2_SECRET_ACCESS_KEY=<token secret>
R2_BUCKET_NAME=drishti-prod
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
R2_PRESIGNED_URL_EXPIRY=14400   # 4 hours (max allowed)
```

5. Restart the backend.

### CORS

Browsers need CORS permissions to fetch via presigned URLs. In the R2 bucket settings add:

```json
[
  {
    "AllowedOrigins": ["https://drishti.yourdomain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

For local dev add `http://localhost:3000`.

## Presigned URL flow

```
Browser                Django                  R2
   │                      │                     │
   │──GET /api/images/7/serve/──▶              │
   │                      │                     │
   │                      │──sign key──────────▶│
   │                      │◀──presigned URL─────│
   │◀── 302 Location ─────│                     │
   │                      │                     │
   │──GET <presigned URL>──────────────────────▶│
   │◀── image bytes ────────────────────────────│
```

The presigner runs on every request (it's cheap — no round trip). Cache-Control is set so browsers can re-use images across sessions. Expiry defaults to 4h; the UI prefetch cache means most users never see a re-sign.

## Local fallback

If any of the four R2 env vars is missing, Drishti falls back to saving under `backend/media/<batch_id>/<filename>`. The image-serve endpoint then streams the file directly through Django. This is fine for dev; it's not fine for prod because:

- All image bytes flow through the API process
- No geo-replication or durability beyond your local disk
- Horizontal scaling breaks (different replicas see different files)

## Model weights

YOLO model files follow the same rules: stored under `backend/models/` locally or uploaded to R2 under a `models/` prefix. The `YOLOModel.delete()` override removes the file on delete — double-check when writing migrations that rename models.

## Migrating dev data to R2

If you started in local mode and want to move to R2:

```sh
# Back up local media
tar czf media-backup.tgz backend/media/

# Sync to R2 (using rclone)
rclone sync backend/media/ r2:drishti-prod/ --progress

# Update .env to set R2_* vars, restart backend
# Update s3_key on existing rows — a one-off management command
python manage.py backfill_s3_keys
```

The `backfill_s3_keys` command is a thin wrapper around setting `image.s3_key = f"{batch_id}/{filename}"` on every row. Implement it in `core/management/commands/` if you don't already have it.

## Security notes

- Presigned URLs are time-limited. They are not secret — anyone with the URL can fetch the image for the window. Short TTLs (≤4h) are the intended defense.
- R2 credentials have full write access to the bucket — store them in a secret manager, not in a committed `.env`.
- The `.env.example` file in the repo lists the keys but never real values.
- If you need per-user access control on images, enforce it at the API layer (the 302 is only issued after auth succeeds).
