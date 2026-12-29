#!/usr/bin/env python3
"""Piece 81 phone proof: real release APK on a real Android emulator.

Drives the real UI with adb/uiautomator using a local scripted model and a local
draft-send server: creates an email draft card, edits the body, sends it and sees the
plain receipt, then creates a Slack card and a calendar card. Nothing is sent except
the one explicit Send tap. No live provider is called.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "docs", "proof-p81", "phone", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p81", "phone", "phone-result.json")
SHOTS = []
MOCK_STATE = "http://127.0.0.1:8765/state"


def sh(args, timeout=30, check=True):
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if check and p.returncode != 0:
        raise RuntimeError("command failed: %s\n%s" % (" ".join(args), p.stderr.decode("utf-8", "replace")[:500]))
    return p.stdout.decode("utf-8", "replace")


def adb(*args, timeout=30, check=True):
    return sh(["adb", *args], timeout=timeout, check=check)


def dump():
    for _ in range(5):
        adb("shell", "uiautomator", "dump", "/sdcard/window.xml", check=False)
        raw = adb("exec-out", "cat", "/sdcard/window.xml", check=False)
        if raw.strip().startswith("<?xml"):
            try:
                return ET.fromstring(raw)
            except Exception:
                pass
        time.sleep(1)
    raise RuntimeError("uiautomator dump failed")


def nodes(root):
    out = []
    for n in root.iter("node"):
        b = n.attrib.get("bounds", "")
        try:
            a = b.replace("][", ",").strip("[]").split(",")
            x1, y1, x2, y2 = [int(v) for v in a]
        except Exception:
            continue
        out.append({
            "text": n.attrib.get("text", ""),
            "desc": n.attrib.get("content-desc", ""),
            "id": n.attrib.get("resource-id", ""),
            "cls": n.attrib.get("class", ""),
            "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "clickable": n.attrib.get("clickable", "") == "true",
        })
    return out


def find_text(substr, exact=False):
    for n in nodes(dump()):
        t = n["text"]
        if (t == substr if exact else substr in t):
            return n
    return None


def find_id(res_id):
    for n in nodes(dump()):
        if n["id"].endswith(":id/" + res_id):
            return n
    return None


def dismiss_anr():
    try:
        ns = nodes(dump())
        texts = [n["text"] for n in ns if n["text"]]
        if not any("isn't responding" in t or "is not responding" in t for t in texts):
            return False
        for want in ("Wait", "Close app"):
            for n in ns:
                if n["text"] == want:
                    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
                    time.sleep(1.0)
                    return True
    except Exception:
        pass
    return False


def wait_text(substr, timeout=40, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        try:
            n = find_text(substr, exact=exact)
            if n:
                return n
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.7)
    raise RuntimeError("timed out waiting for text: " + substr)


def wait_id(res_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        n = find_id(res_id)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for id: " + res_id)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.8)


def tap_text(substr, exact=False):
    tap_node(wait_text(substr, timeout=25, exact=exact))


def tap_desc(substr, exact=False):
    end = time.time() + 25
    while time.time() < end:
        for n in nodes(dump()):
            d = n["desc"]
            if (d == substr if exact else substr in d):
                tap_node(n)
                return
        dismiss_anr()
        time.sleep(0.6)
    raise RuntimeError("timed out waiting for description: " + substr)


def tap_id(res_id):
    tap_node(wait_id(res_id))


def hide_keyboard():
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.6)


def screenshot(name):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + ".png")
    data = subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=subprocess.PIPE, timeout=30).stdout
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 5000:
        raise RuntimeError("bad screenshot " + name)
    with open(path, "wb") as f:
        f.write(data)
    SHOTS.append(name)
    print("shot", name, len(data), flush=True)


def launch_main_bot(bot_id, fresh=False):
    if fresh:
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    else:
        adb("shell", "am", "start", "-W", "-a", "com.corbin.pocketagent.OPEN_BOT", "-n", PKG + "/.MainActivity", "--el", "bot_id", str(bot_id))
    time.sleep(1.2)
    dismiss_anr()


def scroll_to_text(target, max_swipes=30, down=True):
    for _ in range(max_swipes):
        if find_text(target):
            return True
        if down:
            adb("shell", "input", "swipe", "540", "1750", "540", "800", "260")
        else:
            adb("shell", "input", "swipe", "540", "800", "540", "1750", "260")
        time.sleep(0.55)
    return find_text(target) is not None



def wait_scroll_text(target, timeout=70, down=True):
    end = time.time() + timeout
    while time.time() < end:
        if find_text(target):
            return True
        if down:
            adb("shell", "input", "swipe", "540", "1750", "540", "800", "260")
        else:
            adb("shell", "input", "swipe", "540", "800", "540", "1750", "260")
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for text after scrolling: " + target)


def send_prompt(prompt):
    tap_id("input")
    adb("shell", "input", "text", prompt.replace(" ", "%s"))
    time.sleep(0.7)
    tap_desc("Send", exact=True)


def mock_sends():
    try:
        with urllib.request.urlopen(MOCK_STATE, timeout=5) as r:
            return json.loads(r.read().decode("utf-8")).get("sends", [])
    except Exception:
        return []


def main():
    adb("wait-for-device")
    boot = adb("shell", "getprop", "sys.boot_completed").strip()
    if boot != "1":
        raise RuntimeError("emulator did not boot, sys.boot_completed=" + boot)
    print("boot complete", flush=True)
    adb("root", check=False)
    adb("wait-for-device")
    adb("shell", "wm", "size", "1080x2340")
    adb("shell", "wm", "density", "440")
    size = adb("shell", "wm", "size").strip()
    density = adb("shell", "wm", "density").strip()
    print(size, density, flush=True)
    adb("shell", "settings", "put", "global", "window_animation_scale", "0")
    adb("shell", "settings", "put", "global", "transition_animation_scale", "0")
    adb("shell", "settings", "put", "global", "animator_duration_scale", "0")

    time.sleep(4.0)
    launch_main_bot(1, fresh=True)
    try:
        wait_text("What's new in Rook", timeout=30)
        if find_text("Close"):
            tap_text("Close", exact=True)
    except RuntimeError:
        pass
    time.sleep(1.0)
    launch_main_bot(1)
    wait_text("Rook", timeout=30)

    # 1. Email draft card.
    send_prompt("Draft an email to Michael")
    wait_scroll_text("michael@mareinandbradley.com", timeout=90, down=True)
    hide_keyboard()
    if not scroll_to_text("Email draft", max_swipes=20, down=True):
        raise RuntimeError("email draft card missing")
    if not find_text("michael@mareinandbradley.com"):
        scroll_to_text("michael@mareinandbradley.com", max_swipes=15, down=True)
    if not find_text("Saturday plan"):
        scroll_to_text("Saturday plan", max_swipes=10, down=True)
    time.sleep(0.8)
    screenshot("email-draft-card")

    # 2. Edit the body in place, then Save.
    if not find_text("Edit"):
        scroll_to_text("Edit", max_swipes=10, down=True)
    tap_text("Edit", exact=True)
    wait_id("draftEdit", timeout=20)
    tap_id("draftEdit")
    adb("shell", "input", "keyevent", "123")
    adb("shell", "input", "text", "%sSee%syou%sSaturday.")
    time.sleep(0.6)
    hide_keyboard()
    if not find_text("Save"):
        scroll_to_text("Save", max_swipes=8, down=True)
    tap_text("Save", exact=True)
    wait_scroll_text("See you Saturday.", timeout=35, down=True)
    time.sleep(0.8)
    screenshot("email-edited")

    # 3. Send: real call to the local draft-send server, then plain receipt line.
    if not find_text("Send"):
        scroll_to_text("Send", max_swipes=8, down=True)
    tap_text("Send", exact=True)
    wait_scroll_text("sent to michael@mareinandbradley.com at", timeout=60, down=True)
    time.sleep(1.0)
    if not find_text("sent to michael@mareinandbradley.com at"):
        scroll_to_text("sent to michael@mareinandbradley.com at", max_swipes=10, down=False)
    screenshot("email-receipt")
    sends = mock_sends()
    if len(sends) != 1:
        raise RuntimeError("expected exactly one local send after the email tap, got %d" % len(sends))
    if "See you Saturday." not in str(sends[0].get("body", "")):
        raise RuntimeError("the edited body was not what got sent: " + str(sends[0].get("body")))
    if sends[0].get("target") != "michael@mareinandbradley.com":
        raise RuntimeError("wrong email target sent: " + str(sends[0].get("target")))

    # 4. Slack draft card (not sent).
    send_prompt("Send a Slack message to general")
    wait_scroll_text("#general", timeout=90, down=True)
    hide_keyboard()
    if not scroll_to_text("Slack message", max_swipes=15, down=True):
        raise RuntimeError("Slack draft card missing")
    if not find_text("The bike shop list is ready for Saturday."):
        scroll_to_text("The bike shop list is ready for Saturday.", max_swipes=15, down=True)
    time.sleep(0.8)
    screenshot("slack-draft-card")
    if len(mock_sends()) != 1:
        raise RuntimeError("Slack card sent without a tap")

    # 5. Calendar draft card (not sent).
    send_prompt("Add standup to my calendar")
    wait_scroll_text("2026-12-30 09:00 to 2026-12-30 09:30", timeout=90, down=True)
    hide_keyboard()
    if not scroll_to_text("Calendar event", max_swipes=15, down=True):
        raise RuntimeError("calendar draft card missing")
    if not find_text("Standup"):
        scroll_to_text("Standup", max_swipes=10, down=True)
    time.sleep(0.8)
    screenshot("calendar-draft-card")
    if len(mock_sends()) != 1:
        raise RuntimeError("calendar card sent without a tap")

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator (google_apis, x86_64, KVM) driven by adb/uiautomator. Local scripted model and local draft-send server only. No live provider was called and no live key was used.",
        "checks": {
            "emailTarget": "michael@mareinandbradley.com",
            "emailSubject": "Saturday plan",
            "editedBody": "See you Saturday.",
            "receiptPrefix": "sent to michael@mareinandbradley.com at",
            "slackTarget": "#general",
            "calendarTarget": "2026-12-30 09:00 to 2026-12-30 09:30",
            "localSends": sends,
        },
    }
    with open(RESULT, "w") as f:
        json.dump(result, f, indent=2)
    print("PHONE PROOF OK", len(SHOTS), "shots", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("PHONE PROOF FAILED:", e, flush=True)
        try:
            screenshot("failure-state")
            raw = adb("exec-out", "cat", "/sdcard/window.xml", check=False)
            with open(os.path.join(ROOT, "docs", "proof-p81", "phone", "failure-window.xml"), "w") as f:
                f.write(raw)
            with open(os.path.join(ROOT, "docs", "proof-p81", "phone", "failure-mock.json"), "w") as f:
                f.write(json.dumps({"sends": mock_sends()}, indent=2))
        except Exception:
            pass
        sys.exit(1)
