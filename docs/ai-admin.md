# AI admin

The AI admin checks annotated images by itself, the way a human data admin does. It gives each image one of three results: verify, flag (with a reason), or "needs a human". It only judges. It never deletes an image and never changes a box.

It works on detection projects. Classification projects are planned for later.

## The parts

| Part | Where it runs | What it does |
| --- | --- | --- |
| Worker | container `drishti-ai-admin` (`manage.py ai_admin`) | Picks waiting frames, runs the checks, saves decisions. Also starts and stops the judge model. |
| Judge model | container `drishti-qwen` (vLLM with Qwen3-VL 4B, fp16) | Looks at one frame with its boxes and gives a verdict per box. |
| Page | web app, "AI Verification" in the sidebar (admins only) | On/off switch and per-project mode at the top. Two tabs: Results (what it decided, and how it compares with people) and Watch it work (live view). |

The worker talks to the web app only through the database. The web server never touches Docker.

## How one frame is checked

The worker takes a group of waiting frames from one video and runs this flow (a LangGraph graph, see `backend/core/ai_admin/pipeline.py`):

1. **Load.** Read the frames, their boxes, and two neighbour frames on each side.
2. **Rule checks.** Mistakes that are certain without a model: a box outside the image, a box of zero size, the same box drawn twice, a class that is not in the batch. These frames are flagged at once.
3. **Track checks.** Follow each object over the frames. A doubt is noted when a box is missing for one frame, a class changes inside a track, a box jumps, or a box exists in one frame only. A doubt is not a verdict. The judge looks at it.
4. **Pick key frames.** A frame that looks the same as a frame already checked, with the same boxes, is not sent to the judge. It copies that frame's verdict. Its label is "Verified by similarity".
5. **Judge.** The judge model checks the other frames, several at the same time. It can use tools: look at the frame before or after, zoom into a box, read the history of a box, ask the detector. After at most 3 tool rounds it must give a verdict for every box.
6. **Copy.** The similar frames take the verdict of their key frame.

### The decision rule

| What the checks say | Result |
| --- | --- |
| A rule check found a mistake | Flag |
| The judge found a mistake | Flag, with the judge's words as the reason |
| Tracks have a doubt, the judge says the frame is fine | "Please recheck" flag (the checks do not agree) |
| No doubt, the judge says every box is correct | Verify |
| The judge gave no valid verdict | "Please recheck" flag |
| The judge model or the picture failed | Nothing. The frame is tried again later. No annotator is blamed for a server problem. |

An image that the AI admin flagged twice and that is still not right gets "needs a human". The AI admin then leaves it alone.

## The frame graph

Frames cut from a video are named `<video>_frame_000123.jpg`. So the video name gives the sequence and the number gives the order. A video is often cut every 10th or 20th frame, so the numbers have gaps. The stored position is therefore the rank in the sequence (0, 1, 2, ...), not the number in the name. For other files the last number in the name is used. A Roboflow name like `0001_jpg.rf.<code>.jpg` counts as `0001.jpg`. This is stored in the table `ai_frame_nodes`.

Each frame also gets a 64-bit fingerprint of its picture. Two frames whose fingerprints differ in only a few bits look the same. A big difference means a scene change, and no track crosses it.

## Modes, per project

Set in the "Projects" box at the top of the page. The page calls shadow mode "Test run".

| Mode | What happens |
| --- | --- |
| Off | The AI admin does not look at the project. |
| Test run (shadow) | It decides and stores its decisions, but changes no image. Use this first. |
| Live | It verifies and flags images by itself, as the user `ai_admin`. Annotators get its flags like flags from a person. |

In both modes the AI admin only takes annotated images that nobody reviewed yet. It never checks an image that a person already verified or flagged.

Start every project with a test run. When your reviewers later verify or flag images that the AI admin already looked at, "Does it agree with your reviewers?" at the bottom of the Results tab shows how often the two agree. Go Live when "When it verifies, is it right?" is high enough (aim for 99%). For a number right away, without waiting for reviewers, use the eval command below.

## The judge model and the GPUs

The switch on the page turns the judge model on and off. While it is off, nothing is checked and its GPU memory is free.

At each start the worker picks a GPU:

1. A card that nothing uses: the judge takes the whole card.
2. Else a card with at least 12 GB free: the judge takes a 12 GB share of it. A share is slow: after the model (8.4 GB) there is room for about 9,200 tokens, so it checks only two frames at a time and with a shorter context (8,192 tokens, not 16,384).
3. Else it waits, and the page says which jobs hold the cards. It starts by itself when a card has room.

vLLM fixes its memory size when it starts. To move from a share to a whole card, turn the switch off and on again. The training queue keeps away from the judge's card.

The first start downloads the model (about 9 GB) into the Docker volume `drishti-qwen-cache`. This can take a while. Later starts take about a minute.

## Guardrails

- **Kill switch.** Set a project to Off, or turn the judge model off.
- **Revert.** The "Revert AI changes" button at the top of the page puts images back to how they were before the AI admin changed them. Choose a project, and if you want one batch and a time range. It counts first, then asks. A single image can be reverted from its decision (open it in the Results tab, "Revert this change"). Images that a person changed since are skipped. The AI admin does not check a reverted image again unless its boxes change.
- **Check again.** The "Check again" button at the top of the page makes the AI admin check a project, or one batch, from the start. Its live changes there are put back and its old results are removed. Images that a person reviewed are left alone. Use it after the judge or the labelling rules changed.
- **Auto pause.** If more than 60% of the last 200 live decisions of a project are flags, the AI admin pauses its live work on that project and the page shows why.
- **Audit of copies.** 2% of the similar frames go to the judge anyway. The page warns when the judge disagrees with the copy too often.
- **Flag rate alert.** The page warns when the flag rate of the last hour is far above the last day.

## Measuring it

```bash
docker exec drishti-ai-admin python manage.py ai_admin_eval --project <id> --limit 200
```

This changes no image. It runs the AI admin on images a person verified, on the same images with one mistake put in on purpose (wrong class, shifted box, removed box, extra box), and on images a person flagged. It prints how often the AI admin is right and writes every case to `logs/ai_admin_eval_<time>.json`.

The number that matters most is "wrong images verified by mistake". It must be close to 0 before a project goes live.

## Deploy

```bash
docker compose -f docker-compose.prod.yml build ai-admin
docker compose -f docker-compose.prod.yml up -d ai-admin
```

The backend container applies the new migration (`0026_ai_admin`) when it restarts. Restart the trainer too, so it learns to keep away from the judge's card.

The worker needs `/var/run/docker.sock` to start and stop the judge container. This is powerful access. The code only touches the one container it made itself (name `drishti-qwen`, label `drishti.ai_admin=judge`).

## Settings

Every setting has a default and can be changed in `backend/.env`. The full list with comments is in `backend/core/ai_admin/config.py`. The ones you may need:

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_ADMIN_QWEN_MODEL` | `Qwen/Qwen3-VL-4B-Instruct` | The judge model |
| `AI_ADMIN_QWEN_DTYPE` | `half` | fp16 weights |
| `AI_ADMIN_QWEN_TOOL_PARSER` | `hermes` | How vLLM reads the model's tool calls |
| `AI_ADMIN_GPU_SHARE_MB` | `12288` | The size of the share on a card that is in use |
| `AI_ADMIN_SLOTS_FULL` / `AI_ADMIN_SLOTS_SHARED` | `8` / `2` | Frames checked at the same time, on a whole card and on a share |
| `AI_ADMIN_QWEN_MAX_MODEL_LEN` / `AI_ADMIN_QWEN_MAX_MODEL_LEN_SHARED` | `16384` / `8192` | The longest conversation in tokens, on a whole card and on a share |
| `AI_ADMIN_SIMILAR_BITS` | `5` | How alike two pictures must be to copy a verdict (lower = stricter) |
| `AI_ADMIN_AUDIT_SHARE` | `0.02` | Share of similar frames that the judge checks anyway |
| `AI_ADMIN_TRACK_DOUBT_POLICY` | `recheck` | `trust_judge` lets the judge overrule a track doubt |
| `AI_ADMIN_MAX_ROUNDS` | `2` | Flags by the AI admin on one image before it asks for a human |

## Tables

| Table | Model | Holds |
| --- | --- | --- |
| `ai_admin_state` | `AIAdminState` | One row: the switch, the judge's state and GPU, the worker's heartbeat |
| `ai_frame_nodes` | `FrameNode` | The place of each image in its sequence, and its fingerprint |
| `ai_box_tracks` | `BoxTrack` | Which track each box belongs to |
| `ai_review_decisions` | `ReviewDecision` | Every decision, with its checks and the judge's steps |
| `ai_admin_events` | `AIAdminEvent` | The steps for the live view. Rows older than 30 minutes are deleted. |

The project table has three new columns: `ai_review_mode`, `ai_review_rules`, `ai_review_paused`.
