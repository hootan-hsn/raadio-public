#!/usr/bin/env python3
"""Builds the web player, web/script.js, from its parts in player/ (in file-name order).

The parts are the inside of one function (they share its variables), so they're joined as
they are and wrapped once here. web/script.js stays in the repo: the deploy and the relays
use it as it is. Edit the parts, then run this and commit both:

    python3 tools/build-player.py          # writes web/script.js
    python3 tools/build-player.py --check  # CI: fails if web/script.js isn't the parts' build
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PARTS = ROOT / "player"
OUT = ROOT / "web" / "script.js"

HEAD = """/* =====================================================================
   Raadio front end, built from player/*.js by tools/build-player.py:
   edit those files, not this one, then run the tool and commit both.
   - Gapless two-element player that keeps playing with the screen off
   - Hardware / headset buttons through the Media Session API
   - Lite mode for old Android (real version read via UA Client Hints)
   - Studio: login, upload, recording and a shared calendar (controller /api/...)
   What's in each part: player/README.md
   ===================================================================== */
(function () {
  "use strict";
"""
TAIL = "})();\n"


def build():
    parts = sorted(PARTS.glob("*.js"))
    if not parts:
        sys.exit("No parts in player/")
    body = ""
    for p in parts:
        text = p.read_text(encoding="utf-8")
        body += text if text.endswith("\n") else text + "\n"
    return HEAD + body + TAIL


def main():
    out = build()
    if "--check" in sys.argv:
        if OUT.read_text(encoding="utf-8") != out:
            sys.exit("web/script.js isn't the build of player/*.js: run python3 tools/build-player.py and commit it")
        print("web/script.js matches player/*.js")
        return
    OUT.write_text(out, encoding="utf-8")
    print(f"Built web/script.js from {len(sorted(PARTS.glob('*.js')))} parts ({len(out.splitlines())} lines)")


if __name__ == "__main__":
    main()
