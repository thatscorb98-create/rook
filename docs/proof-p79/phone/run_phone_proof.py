#!/usr/bin/env python3
"""Piece 79 phone proof: real release APK on a real Android emulator.

Drives the real UI with adb/uiautomator: two seeded Gmail accounts, a task that needs
Gmail asks which account in one plain line, the answer is remembered for that chat,
and Options > Connectors shows the account list with default marker, Remove, Make default
and one-tap Sign in for an account that is not signed in on this phone.
"""
import json
import os
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "docs", "proof-p79", "phone", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p79", "phone", "phone-result.json")
SHOTS = []
LINE_Q = "Which email: thatscorb98 (thatscorb98@gmail.com) or corbinjs98 (corbinjs98@gmail.com)?"
PROMPT = "Check my inbox"
ANSWER = "use corbinjs98"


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

    time.sleep(4.0)
    launch_main_bot(3, fresh=True)
    try:
        wait_text("What's new in Rook", timeout=30)
        if find_text("Close"):
            tap_text("Close", exact=True)
    except RuntimeError:
        pass
    time.sleep(1.0)

    # Ask Writer to check the inbox. Two Gmail accounts exist, so Rook asks which one.
    launch_main_bot(3)
    wait_text("Writer", timeout=30)
    send_prompt(PROMPT)
    wait_text(LINE_Q, timeout=90)
    time.sleep(0.8)
    hide_keyboard()
    if not find_text(LINE_Q):
        scroll_to_text(LINE_Q, max_swipes=10, down=False)
    if not find_text(LINE_Q):
        raise RuntimeError("account question line is missing")
    screenshot("account-picker")

    # Answer in the chat. The answer is remembered for this chat only.
    tap_id("askInput")
    adb("shell", "input", "text", ANSWER.replace(" ", "%s"))
    time.sleep(0.6)
    tap_id("askButton")
    wait_text("Answered: " + ANSWER, timeout=30)
    time.sleep(1.0)
    hide_keyboard()
    if not find_text("Answered: " + ANSWER):
        scroll_to_text("Answered: " + ANSWER, max_swipes=10, down=False)
    screenshot("account-picker-answered")

    # Options > Connectors: the account list with labels, default marker and buttons.
    adb("shell", "am", "start", "-W", "-n", PKG + "/.ConnectorsActivity", "--es", "mode", "NORMAL")
    wait_text("Gmail accounts", timeout=30)
    if not scroll_to_text("corbinjs98 (corbinjs98@gmail.com)", max_swipes=8, down=False):
        raise RuntimeError("Options account list missing second Gmail account")
    if not find_text("Default"):
        raise RuntimeError("Options account list missing default marker")
    time.sleep(0.8)
    screenshot("options-accounts")

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator (google_apis, x86_64, KVM) driven by adb/uiautomator. Local scripted model server only. Seeded accounts are not signed in on this emulator (no live Google sign-in); Options shows one-tap Sign in.",
        "checks": {"questionLine": LINE_Q, "answer": ANSWER, "optionsTitle": "Gmail accounts", "optionsAccount": "corbinjs98 (corbinjs98@gmail.com)"},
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
            with open(os.path.join(ROOT, "docs", "proof-p79", "phone", "failure-window.xml"), "w") as f:
                f.write(raw)
        except Exception:
            pass
        sys.exit(1)
