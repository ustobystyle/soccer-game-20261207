#!/home/hatch/workspace/scrapling-poc/venv/bin/python
"""Play a full match in headless Chromium with a simple keyboard bot
(real key presses, real time), logging what happens:
title -> help -> kick off -> goals -> half time -> full time -> restart.
  python tools/playtest.py [baseUrl] [outDir]
"""
import json
import os
import sys
import time

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "playtest"
os.makedirs(OUT, exist_ok=True)
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:5.1f}s]", *a)


STATE_JS = """() => {
  const g = window.__game; const w = g.world; const c = w.controlled; const b = w.ball;
  return { screen: g.screen, phase: w.phase, score: [...w.score], clock: w.clock, half: w.half,
    c: c && { x: c.x, y: c.y, stamina: c.stamina, number: c.number }, ball: { x: b.x, y: b.y }, mine: b.owner === c,
    oppHas: !!b.owner && b.owner.team === 1,
    gkY: w.players.find((p) => p.team === 1 && p.isKeeper).y,
    near: c && w.players.filter((p) => p.team === 1 && !p.isKeeper).map((p) => ({ x: p.x, y: p.y, d: Math.hypot(p.x - c.x, p.y - c.y) })).sort((a, b) => a.d - b.d)[0],
    restartTaker: !!(w.restart && w.restart.taker === c && w.restart.ready),
    stats: w.stats };
}"""

errors = []

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    page.goto(BASE + "?debug=1")
    page.wait_for_timeout(800)
    page.screenshot(path=f"{OUT}/a-title.png")
    log("screen:", page.evaluate("window.__game.screen"))
    page.keyboard.press("h")
    page.wait_for_timeout(300)
    page.screenshot(path=f"{OUT}/b-help.png")
    log("after H:", page.evaluate("window.__game.screen"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    log("after Enter:", page.evaluate("window.__game.screen"))

    # The bot: chase the ball, press the carrier, shoot when close with
    # the keeper's far corner picked. Same policy as the earlier version.
    held = set()

    def hold(keys):
        for k in list(held):
            if k not in keys:
                page.keyboard.up(k)
                held.discard(k)
        for k in keys:
            if k not in held:
                page.keyboard.down(k)
                held.add(k)

    def state():
        return page.evaluate(STATE_JS)

    last_score = "0-0"
    last_phase = ""
    shots = 0
    saw_pause = False
    goal_shot = False
    charging = 0
    while True:
        s = state()
        if s["phase"] != last_phase:
            log("phase", s["phase"], "half", s["half"], "clock", f"{s['clock']:.1f}",
                "score", "-".join(map(str, s["score"])))
            last_phase = s["phase"]
        sc = "-".join(map(str, s["score"]))
        if sc != last_score:
            home_scored = s["score"][0] > int(last_score.split("-")[0])
            last_score = sc
            log("GOAL -> score", last_score,
                "(Ember City / human side)" if home_scored else "(Tide Rovers / AI)")
            if home_scored and not goal_shot:
                page.wait_for_timeout(400)
                page.screenshot(path=f"{OUT}/c-goal.png")
                goal_shot = True
        if s["screen"] == "fulltime":
            break
        if not saw_pause and s["half"] == 1 and s["clock"] < 60 and s["phase"] == "play":
            hold([])
            page.keyboard.press("p")
            page.wait_for_timeout(400)
            paused = page.evaluate("[window.__game.screen, window.__game.world.clock]")
            page.wait_for_timeout(600)
            still = page.evaluate("window.__game.world.clock")
            log("pause test: screen", paused[0], "clock frozen:", paused[1] == still)
            page.keyboard.press("p")
            saw_pause = True
            continue
        if not s["c"]:
            page.wait_for_timeout(40)
            continue
        if s["restartTaker"]:
            hold([])
            page.keyboard.press("x")
            continue
        keys = []

        def arrows(dx, dy):
            import math
            a = math.atan2(dy, dx)
            if math.cos(a) > 0.38:
                keys.append("ArrowRight")
            if math.cos(a) < -0.38:
                keys.append("ArrowLeft")
            if math.sin(a) > 0.38:
                keys.append("ArrowDown")
            if math.sin(a) < -0.38:
                keys.append("ArrowUp")

        if s["mine"]:
            import math
            d_goal = math.hypot(1040 - s["c"]["x"], 300 - s["c"]["y"])
            corner = "ArrowUp" if s["gkY"] > 300 else "ArrowDown"
            if charging > 0 or (d_goal < 240 and abs(s["c"]["y"] - 300) < 170):
                charging += 1
                if charging < 9:
                    hold(["k", corner])
                    page.wait_for_timeout(40)
                    continue
                hold([corner])
                charging = 0
                shots += 1
                page.wait_for_timeout(80)
                continue
            dy = (300 - s["c"]["y"]) * 0.6
            if s["near"] and s["near"]["d"] < 90 and s["near"]["x"] > s["c"]["x"] - 10:
                dy += (s["c"]["y"] - s["near"]["y"]) * 2.5
            arrows(1040 - s["c"]["x"], dy)
            if s["c"]["stamina"] > 0.5:
                keys.append("Shift")
        elif s["oppHas"]:
            import math
            gl = math.hypot(-s["ball"]["x"], 300 - s["ball"]["y"]) or 1
            arrows(s["ball"]["x"] + (-s["ball"]["x"] / gl) * 14 - s["c"]["x"],
                   s["ball"]["y"] + ((300 - s["ball"]["y"]) / gl) * 14 - s["c"]["y"])
            if s["c"]["stamina"] > 0.35:
                keys.append("Shift")
            if math.hypot(s["ball"]["x"] - s["c"]["x"], s["ball"]["y"] - s["c"]["y"]) < 26:
                page.keyboard.press("x")
        else:
            charging = 0
            arrows(s["ball"]["x"] - s["c"]["x"], s["ball"]["y"] - s["c"]["y"])
            if s["c"]["stamina"] > 0.4:
                keys.append("Shift")
        hold(keys)
        page.wait_for_timeout(40)

    hold([])
    end = state()
    log("FULL TIME screen reached. score", "-".join(map(str, end["score"])),
        "bot shots released", shots)
    log("stats", json.dumps(end["stats"]))
    page.screenshot(path=f"{OUT}/d-fulltime.png")
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    again = state()
    log("after Enter on full time: screen", again["screen"], "phase", again["phase"],
        "score", "-".join(map(str, again["score"])), "clock", f"{again['clock']:.1f}")
    page.wait_for_timeout(1500)
    again2 = state()
    log("1.5s later: phase", again2["phase"], "clock", f"{again2['clock']:.1f}")
    log("page errors:", errors if errors else "none")
    browser.close()
