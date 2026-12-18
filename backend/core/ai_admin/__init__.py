"""The AI admin: checks annotated images by itself, the way a human data admin does.

It only judges. It never deletes an image and never changes a box.

    frames.py      plain data (Frame, Box), geometry, picture fingerprints, filename order
    checks.py      rule checks, tracks over frames, similar frames, and the final decision
    judge.py       the judge model (Qwen on vLLM) as a LangGraph agent with tools
    pipeline.py    the LangGraph flow for one group of frames
    store.py       reads frames from the database and writes decisions back
    controller.py  picks a GPU and starts or stops the judge model's container
    config.py      every threshold, from the environment

The worker is "manage.py ai_admin". The web API is in core/ai_admin_views.py.
See docs/ai-admin.md for how it all fits together.
"""
