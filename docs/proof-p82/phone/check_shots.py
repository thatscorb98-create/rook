#!/usr/bin/env python3
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DIR = os.path.join(ROOT, "docs", "proof-p82", "phone")
SHOTS = os.path.join(DIR, "shots")
REQUIRED = ["machine-list", "job-card-machine", "lost-machine-retry"]


def main():
    bad = []
    result_path = os.path.join(DIR, "phone-result.json")
    if not os.path.isfile(result_path):
        bad.append("phone-result.json is missing")
    else:
        with open(result_path) as f:
            result = json.load(f)
        if not result.get("ok"):
            bad.append("phone-result.json does not say ok")
        checks = result.get("checks") or {}
        if checks.get("lostCards") != 1:
            bad.append("expected exactly one lost-machine card")
        if checks.get("laptopLost") is not True:
            bad.append("scripted lost peer was not recorded")
        if "On This phone" not in str(checks.get("jobCardMachine", "")):
            bad.append("job card machine missing")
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
    print("required shots:", len(REQUIRED), "present PNGs:", len([f for f in os.listdir(SHOTS) if f.endswith(".png")]) if os.path.isdir(SHOTS) else 0)
    if bad:
        print("PHONE PROOF SHOT CHECK FAILED:")
        for b in bad:
            print(" -", b)
        sys.exit(1)
    print("PHONE PROOF SHOT CHECK OK")


if __name__ == "__main__":
    main()
