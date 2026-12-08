#!/home/hatch/workspace/scrapling-poc/venv/bin/python
"""Render the staged scenes from shots.json in headless Chromium and save
them to screenshots/. Requires `node serve.ts` running.
  python tools/capture-shots.py [baseUrl] [outDir]
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080/"
OUT_DIR = sys.argv[2] if len(sys.argv) > 2 else "screenshots"

cfg = json.loads(Path("shots.json").read_text())
os.makedirs(OUT_DIR, exist_ok=True)
errors = []
external = []

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport=cfg["viewport"], device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on(
        "request",
        # Anything not served from our own server would break the
        # offline rule, so record it instead of failing silently.
        lambda r: external.append(r.url)
        if not r.url.startswith(BASE.rstrip("/"))
        else None,
    )
    for shot in cfg["shots"]:
        page.goto(BASE + shot["query"])
        page.wait_for_function("window.__shotReady === true", timeout=30000)
        path = os.path.join(OUT_DIR, shot["file"])
        page.locator("#game").screenshot(
            path=path, type=cfg["format"], quality=cfg["quality"]
        )
        print(path, os.path.getsize(path), "bytes")
    browser.close()

print("page errors:", errors if errors else "none")
print("non-local requests:", external if external else "none")
