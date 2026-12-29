#!/usr/bin/env python3
"""Fails the Piece 81 phone proof workflow if required shots are missing or not 1080x2340."""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DIR = os.path.join(ROOT, "docs", "proof-p81", "phone")
SHOTS = os.path.join(DIR, "shots")
REQUIRED = ["email-draft-card", "email-edited", "email-receipt", "slack-draft-card", "calendar-draft-card"]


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
        sends = (result.get("checks") or {}).get("localSends") or []
        if len(sends) != 1:
            bad.append("expected exactly one local send (the email tap), got %d" % len(sends))
        elif "See you Saturday." not in str(sends[0].get("body", "")):
            bad.append("the edited email body was not what got sent")
        elif sends[0].get("target") != "michael@mareinandbradley.com":
            bad.append("the email was sent to the wrong target")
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
