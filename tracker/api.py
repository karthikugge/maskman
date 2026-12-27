"""MaskMan tracker API. Run with python -m uvicorn tracker.api:app."""
import asyncio
import json
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from .engine import ROOT, build_index, check, save, search

log = logging.getLogger("uvicorn.error")
path = Path(os.getenv("MASKMAN_STATE", Path.home()/".maskman"/"prices.json"))
snapshot = json.loads((path if path.exists() else ROOT/"prices.json").read_bytes())
refresh_lock = threading.Lock()
inference = threading.BoundedSemaphore(2)
last_attempt = 0.0
checked = []
indexed = True


def refresh():
    global snapshot, last_attempt, checked, indexed
    with refresh_lock:
        if time.monotonic() - last_attempt < 60:
            return
        last_attempt = time.monotonic()
        checked = []
        try:
            latest = check(snapshot)
        except Exception:
            log.exception("Store refresh unavailable, keeping last prices")
            return
        try:
            latest = build_index(latest)
            indexed = True
        except Exception:
            indexed = False
            log.exception("Keeping prices without a complete AI index")
        save(latest, path)
        snapshot = latest
        checked = latest["checked"]


async def poll():
    while True:
        try:
            await asyncio.to_thread(refresh)
        except Exception:
            log.exception("Refresh failed")
        await asyncio.sleep(900)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(poll())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="MaskMan price tracker", lifespan=lifespan)


@app.get("/api/tracker/prices")
def prices():
    refresh()
    return dict(snapshot, checked=checked)


@app.get("/api/tracker/history/{item}")
def history(item: str):
    if item not in snapshot["history"]:
        raise HTTPException(404, "Unknown variant")
    return {"id":item, "observations":snapshot["history"][item]}


@app.get("/api/tracker/search")
def matches(q: str = Query(min_length=1, max_length=512),
            budget: float | None = Query(None, ge=0, allow_inf_nan=False),
            store: str | None = None, exclude: str | None = None):
    if not q.strip():
        raise HTTPException(422, "Enter a search term")
    if not indexed or not inference.acquire(blocking=False):
        raise HTTPException(503, "AI search busy or unavailable")
    try:
        current = snapshot
        items = search(current, q.strip(), budget, store, exclude)
        return {"items":items, "updated":current["updated"]}
    except Exception as exc:
        log.exception("Search unavailable")
        raise HTTPException(503, "Model unavailable") from exc
    finally:
        inference.release()


# Serve only the public shopping files, never the repository or its configuration.
PUBLIC = {"index.html","ai.js","shop.js","markets.js","marketplace.js","feeds.js","links.js","shop.css",
          "maskmannn.png","prices.json","fonts/InterVariable.woff2","fonts/GeistMono-latin.woff2"}


@app.get("/{file:path}", include_in_schema=False)
def frontend(file: str):
    file = file or "index.html"
    if file not in PUBLIC:
        raise HTTPException(404)
    return FileResponse(ROOT/file, headers={"Cache-Control":"no-cache"})
