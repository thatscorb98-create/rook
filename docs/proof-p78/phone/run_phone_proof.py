#!/usr/bin/env python3
"""Piece 78 phone proof: real release APK on a real Android emulator.

Drives the real UI with adb/uiautomator: approval card with Always allow this,
chat plain line, Options Always allowed list with Remove, then the card comes back.
"""
import json
import os
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "docs", "proof-p78", "phone", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p78", "phone", "phone-result.json")
SHOTS = []
LINE_CARD = "always allow Writer to create calendar events in Phone calendar"
LINE_OPTIONS = "Writer can create calendar events in Phone calendar"
LINE_CHAT = "Writer can create calendar events in Phone calendar without asking now. Change that in Options."
PROMPT = "Add standup to my calendar"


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
    end = time.time() + 25
    while time.time() < end:
        for n in nodes(dump()):
            if n["id"].endswith(":id/" + res_id):
                tap_node(n)
                return
        dismiss_anr()
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for id: " + res_id)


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


def scroll_to_text(target, max_swipes=40, down=True):
    for _ in range(max_swipes):
        if find_text(target):
            return True
        if down:
            adb("shell", "input", "swipe", "540", "1750", "540", "800", "260")
        else:
            adb("shell", "input", "swipe", "540", "800", "540", "1750", "260")
        time.sleep(0.55)
    return find_text(target) is not None


def send_prompt(prompt):
    tap_id("input")
    adb("shell", "input", "text", prompt.replace(" ", "%s"))
    time.sleep(0.7)
    tap_desc("Send", exact=True)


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
    adb("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS", check=False)
    adb("shell", "pm", "grant", PKG, "android.permission.READ_CALENDAR", check=False)
    adb("shell", "pm", "grant", PKG, "android.permission.WRITE_CALENDAR", check=False)

    time.sleep(4.0)
    launch_main_bot(3, fresh=True)
    try:
        wait_text("What's new in Rook", timeout=30)
        if find_text("Close"):
            tap_text("Close", exact=True)
    except RuntimeError:
        pass
    time.sleep(1.0)

    # Open Writer's chat and ask for a calendar event.
    launch_main_bot(3)
    wait_text("Writer", timeout=30)
    send_prompt(PROMPT)
    wait_text("Always allow this", timeout=90)
    wait_text(LINE_CARD, timeout=20)
    time.sleep(0.8)
    hide_keyboard()
    if not find_text(LINE_CARD):
        raise RuntimeError("approval card missing plain always line")
    screenshot("approval-card-always")

    # Third choice: approves this one and remembers the narrow rule.
    tap_text("Always allow this", exact=True)
    wait_text(LINE_CHAT, timeout=40)
    time.sleep(1.0)
    hide_keyboard()
    screenshot("chat-always-line")
    try:
        wait_text("Standup is on your calendar.", timeout=60)
    except RuntimeError:
        pass

    # Options: always allowed list with the rule and Remove.
    adb("shell", "am", "start", "-W", "-n", PKG + "/.BotSettingsActivity", "--el", "bot_id", "3", "--es", "mode", "NORMAL")
    wait_text("Bot settings", timeout=30)
    if not scroll_to_text("Always allowed", max_swipes=50):
        raise RuntimeError("options has no Always allowed card")
    if not scroll_to_text(LINE_OPTIONS, max_swipes=15):
        raise RuntimeError("options list missing rule line")
    time.sleep(0.8)
    screenshot("options-always-rule")
    tap_text("Remove", exact=True)
    time.sleep(1.0)
    if not scroll_to_text("Removed. Writer will ask again from the next step.", max_swipes=30, down=False):
        raise RuntimeError("remove confirmation missing")
    if not scroll_to_text("No always-allowed rules yet.", max_swipes=12):
        raise RuntimeError("options list did not empty after Remove")
    time.sleep(0.7)
    screenshot("options-after-remove")

    # Back to chat: the same prompt shows the card again.
    launch_main_bot(3)
    wait_text("Writer", timeout=30)
    send_prompt(PROMPT)
    wait_text("Always allow this", timeout=90)
    wait_text(LINE_CARD, timeout=20)
    time.sleep(0.8)
    hide_keyboard()
    if not find_text(LINE_CARD):
        raise RuntimeError("card did not come back with plain line")
    screenshot("approval-card-back")

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator (google_apis, x86_64, KVM) driven by adb/uiautomator. Local scripted model server only.",
        "checks": {"cardLine": LINE_CARD, "chatLine": LINE_CHAT, "optionsLine": LINE_OPTIONS},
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
            with open(os.path.join(ROOT, "docs", "proof-p78", "phone", "failure-window.xml"), "w") as f:
                f.write(raw)
        except Exception:
            pass
        sys.exit(1)
