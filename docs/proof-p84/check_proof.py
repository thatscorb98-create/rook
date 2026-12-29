#!/usr/bin/env python3
"""Checks Piece 84 proof results and real screenshot sizes."""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p84")
PHONE_DIR = os.path.join(OUT, "phone")
PHONE_SHOTS = os.path.join(PHONE_DIR, "shots")
DESKTOP_SHOTS = os.path.join(OUT, "shots")
REQUIRED_PHONE = ["palette-open", "palette-search-alarms", "after-jump", "side-menu-entry", "back-closed"]
REQUIRED_DESKTOP = [
    "palette-open-640x800", "after-jump-640x800",
    "palette-open-1280x800", "after-jump-1280x800",
]


def check_png(path, expected=None):
    if not os.path.isfile(path):
        return "missing shot: " + path
    with open(path, "rb") as f:
        head = f.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n":
        return "not a PNG: " + path
    w, h = struct.unpack(">II", head[16:24])
    if expected and (w, h) != expected:
        return "%s is %dx%d, expected %dx%d" % (os.path.basename(path), w, h, expected[0], expected[1])
    return None


def main():
    bad = []
    phone_path = os.path.join(PHONE_DIR, "phone-result.json")
    desktop_path = os.path.join(OUT, "desktop-result.json")
    if not os.path.isfile(phone_path):
        bad.append("phone-result.json is missing")
    else:
        with open(phone_path) as f:
            phone = json.load(f)
        if not phone.get("ok"):
            bad.append("phone-result.json does not say ok")
        c = phone.get("checks") or {}
        if not c.get("topBarEntryOpened") or not c.get("sideMenuEntryOpened"):
            bad.append("phone entry points missing")
        if not c.get("hardwareBackClosed"):
            bad.append("phone hardware Back did not close palette")
        if float(c.get("minRowDp") or 0) < 44.0:
            bad.append("phone rows below 44dp: " + str(c.get("minRowDp")))
        if c.get("paletteOverflow") or c.get("overflowNodes"):
            bad.append("phone sideways overflow: " + json.dumps((c.get("paletteOverflow") or []) + (c.get("overflowNodes") or []))[:300])
        if "Alarms" not in " ".join(c.get("afterJumpTexts") or []):
            bad.append("phone after-jump screen does not show Alarms")
    if not os.path.isfile(desktop_path):
        bad.append("desktop-result.json is missing")
    else:
        with open(desktop_path) as f:
            desktop = json.load(f)
        if not desktop.get("ok"):
            bad.append("desktop-result.json does not say ok")
        c = desktop.get("checks") or {}
        if desktop.get("layoutProblems"):
            bad.append("desktop layoutProblems: " + json.dumps(desktop.get("layoutProblems"))[:400])
        if not c.get("ctrlKOpened"):
            bad.append("desktop Ctrl+K did not open palette")
        if not c.get("arrowMoved"):
            bad.append("desktop arrow key did not move selection")
        if not c.get("hiddenBotExcluded"):
            bad.append("desktop hidden bot appeared in palette")
        if not c.get("escClosed"):
            bad.append("desktop Esc did not close palette")
        if not (c.get("jump1") or {}).get("heading"):
            bad.append("desktop jump 1 heading missing")
        if not (c.get("jump2") or {}).get("heading"):
            bad.append("desktop jump 2 heading missing")
    for name in REQUIRED_PHONE:
        err = check_png(os.path.join(PHONE_SHOTS, name + ".png"), (1080, 2340))
        if err:
            bad.append(err)
    for name in REQUIRED_DESKTOP:
        expected = (640, 800) if "640x800" in name else (1280, 800)
        err = check_png(os.path.join(DESKTOP_SHOTS, name + ".png"), expected)
        if err:
            bad.append(err)
    print("phone shots:", len([f for f in os.listdir(PHONE_SHOTS) if f.endswith(".png")]) if os.path.isdir(PHONE_SHOTS) else 0)
    print("desktop shots:", len([f for f in os.listdir(DESKTOP_SHOTS) if f.endswith(".png")]) if os.path.isdir(DESKTOP_SHOTS) else 0)
    if bad:
        print("PIECE 84 PROOF CHECK FAILED:")
        for b in bad:
            print(" -", b)
        sys.exit(1)
    print("PIECE 84 PROOF CHECK OK")


if __name__ == "__main__":
    main()
