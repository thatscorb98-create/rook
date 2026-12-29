#!/usr/bin/env python3
"""Verifies the Piece 83 real two-instance proof outputs (phone + desktop)."""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p83")
PHONE_DIR = os.path.join(OUT, "phone")
PHONE_SHOTS = os.path.join(PHONE_DIR, "shots")
DESKTOP_SHOTS = os.path.join(OUT, "shots")

REQUIRED_PHONE = ["handoff-waiting", "handoff-progress", "handoff-done-filepath"]
REQUIRED_DESKTOP = [
    "handoff-taken-390x844", "handoff-taken-1280x800",
    "handoff-done-390x844", "handoff-done-1280x800",
]
FINAL_ANSWER = "Saved handoff-proof.txt on Corbin laptop."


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
        phone = {}
    else:
        with open(phone_path) as f:
            phone = json.load(f)
        if not phone.get("ok"):
            bad.append("phone-result.json does not say ok")
        checks = phone.get("checks") or {}
        if FINAL_ANSWER not in str(checks.get("finalAnswer", "")):
            bad.append("phone final answer missing")
        if not str(checks.get("machineLine", "")).find("On Corbin laptop") >= 0:
            bad.append("phone machine line missing On Corbin laptop")
        if "File on Corbin laptop:" not in str(checks.get("fileLine", "")):
            bad.append("phone file line missing File on Corbin laptop")
        if not str(checks.get("realFilePath", "")).startswith("/") or "handoff-proof.txt" not in str(checks.get("realFilePath", "")):
            bad.append("phone real file path missing or not absolute: " + str(checks.get("realFilePath")))
        if len(checks.get("stateLogLines") or []) < 1:
            bad.append("phone state log lines missing")
        if not any("waiting" in str(checks.get("waitingText", "")).lower() or "queued" in str(checks.get("waitingText", "")).lower() for _ in [0]):
            bad.append("phone waiting/queued text missing")
        if not checks.get("progressTexts"):
            bad.append("phone progress text missing")
        if not checks.get("desktopModelCalls"):
            bad.append("desktop model calls missing from phone state")
        handoff_sync = checks.get("handoffSyncEvents") or []
        if len(handoff_sync) < 2:
            bad.append("handoffs sync channel events missing")
    if not os.path.isfile(desktop_path):
        bad.append("desktop-result.json is missing")
        desktop = {}
    else:
        with open(desktop_path) as f:
            desktop = json.load(f)
        if not desktop.get("ok"):
            bad.append("desktop-result.json does not say ok")
        checks = desktop.get("checks") or {}
        card = str(checks.get("cardText", ""))
        if "Taken from This phone" not in card:
            bad.append("desktop card does not show it was taken from This phone")
        if FINAL_ANSWER not in card:
            bad.append("desktop card final answer missing")
        real = str(checks.get("realFilePath", ""))
        if not real.startswith("/") or "handoff-proof.txt" not in real:
            bad.append("desktop real file path missing: " + real)
        if checks.get("fileContent") != "Made on the laptop by the handoff job.":
            bad.append("desktop file content mismatch")
        if checks.get("phoneRealFilePath") != real:
            bad.append("phone and desktop real file path differ")
        if checks.get("layoutProblems"):
            bad.append("desktop layoutProblems not empty: " + json.dumps(checks.get("layoutProblems"))[:400])
        if desktop.get("layoutProblems"):
            bad.append("desktop top-level layoutProblems not empty")
        if len(checks.get("stateLogLines") or []) < 2:
            bad.append("desktop state log lines missing")
        if not checks.get("desktopModelCalls"):
            bad.append("desktop model calls missing")
    combined_log = "\n".join(list(((phone.get("checks") or {}).get("stateLogLines") or [])) + list(((desktop.get("checks") or {}).get("stateLogLines") or []))).lower()
    for state in ("state=queued", "state=taken", "state=running", "state=done"):
        if state not in combined_log:
            bad.append("combined state log missing " + state)

    for name in REQUIRED_PHONE:
        err = check_png(os.path.join(PHONE_SHOTS, name + ".png"), (1080, 2340))
        if err:
            bad.append(err)
    for name in REQUIRED_DESKTOP:
        expected = (390, 844) if name.endswith("390x844") else (1280, 800)
        err = check_png(os.path.join(DESKTOP_SHOTS, name + ".png"), expected)
        if err:
            bad.append(err)

    print("phone shots:", len([f for f in os.listdir(PHONE_SHOTS) if f.endswith(".png")]) if os.path.isdir(PHONE_SHOTS) else 0)
    print("desktop shots:", len([f for f in os.listdir(DESKTOP_SHOTS) if f.endswith(".png")]) if os.path.isdir(DESKTOP_SHOTS) else 0)
    if bad:
        print("PIECE 83 PROOF CHECK FAILED:")
        for b in bad:
            print(" -", b)
        sys.exit(1)
    print("PIECE 83 PROOF CHECK OK")
    print("phone real file path:", (phone.get("checks") or {}).get("realFilePath"))
    print("desktop card sample:", str((desktop.get("checks") or {}).get("cardText", ""))[:300])
    print("phone state lines:", len((phone.get("checks") or {}).get("stateLogLines") or []))
    print("desktop state lines:", len((desktop.get("checks") or {}).get("stateLogLines") or []))


if __name__ == "__main__":
    main()
