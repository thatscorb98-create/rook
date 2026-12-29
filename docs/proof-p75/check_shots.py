#!/usr/bin/env python3
"""Fails the phone proof workflow if the emulator result is missing or any required screen is missing."""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.path.join(ROOT, "docs", "proof-p75")
SHOTS = os.path.join(DIR, "shots")
REQUIRED = [
    "whats-new", "start", "chat-keyboard", "chat-reply", "image-card", "skill-chip",
    "side-menu", "chats-list", "find-chat", "bots-list",
    "options-model", "options-apps", "options-skills", "options-routines", "options-memory",
    "options-permissions", "options-vault", "options-advanced",
    "marketplace", "teams", "teams-history", "team-run", "approvals", "vault", "library",
    "settings", "about",
    "followups-card", "followups-buttons", "followups-list", "followups-snooze", "followups-drop", "followups-cap",
    "peer-live", "peer-finished", "peer-waiting", "peer-switch-off",
]


def main():
    bad = []
    result_path = os.path.join(DIR, "phone-result.json")
    if not os.path.isfile(result_path):
        bad.append("phone-result.json is missing (emulator run did not finish)")
        result = {}
    else:
        with open(result_path) as f:
            result = json.load(f)
        if not result.get("ok"):
            bad.append("phone-result.json does not say ok")
    for name in REQUIRED:
        p = os.path.join(SHOTS, name + ".png")
        if not os.path.isfile(p):
            bad.append("missing shot: " + name + ".png")
            continue
        with open(p, "rb") as f:
            head = f.read(24)
        if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n":
            bad.append("not a PNG: " + name + ".png")
            continue
        w, h = struct.unpack(">II", head[16:24])
        if (w, h) != (1080, 2340):
            bad.append("%s.png is %dx%d, expected 1080x2340" % (name, w, h))
    extra = [f for f in os.listdir(SHOTS) if f.endswith(".png")] if os.path.isdir(SHOTS) else []
    print("required shots:", len(REQUIRED), "present PNGs:", len(extra))
    if bad:
        print("PHONE PROOF SHOT CHECK FAILED:")
        for b in bad:
            print(" -", b)
        sys.exit(1)
    print("PHONE PROOF SHOT CHECK OK")


if __name__ == "__main__":
    main()
