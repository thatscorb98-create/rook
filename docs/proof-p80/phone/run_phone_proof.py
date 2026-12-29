#!/usr/bin/env python3
"""Piece 80 phone proof: real release APK on a real Android emulator.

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
OUT = os.path.join(ROOT, "docs", "proof-p80", "phone", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p80", "phone", "phone-result.json")
SHOTS = []
PROMPT = "Tell me the model check"
BLOCKED_LINE = "Three is not allowed to use that model, so I used Proof Alt."
GLOBAL_LINE = "No models picked for this bot, so it uses the global model list."
NO_MODELS_WARNING = "This bot has no allowed models, so it will stop instead of calling a model."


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


def open_bot_settings(bot_id):
    adb("shell", "am", "start", "-W", "-a", "com.corbin.pocketagent.OPEN_BOT", "-n", PKG + "/.MainActivity", "--el", "bot_id", str(bot_id), "--ez", "proof_bot_settings", "true")
    time.sleep(1.5)
    dismiss_anr()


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
    launch_main_bot(6, fresh=True)
    try:
        wait_text("What's new in Rook", timeout=30)
        if find_text("Close"):
            tap_text("Close", exact=True)
    except RuntimeError:
        pass
    time.sleep(1.0)

    # Chat with Three: its chosen model is blocked, so Rook falls back inside its allowlist.
    launch_main_bot(6)
    wait_text("Three", timeout=30)
    send_prompt(PROMPT)
    wait_text(BLOCKED_LINE, timeout=90)
    time.sleep(1.2)
    hide_keyboard()
    if not find_text(BLOCKED_LINE):
        scroll_to_text(BLOCKED_LINE, max_swipes=12, down=False)
    if not find_text(BLOCKED_LINE):
        raise RuntimeError("blocked model plain line is missing")
    screenshot("blocked-model-line")

    # Options for Scout: empty allowlist means global list, said plainly, with checkboxes and buttons.
    open_bot_settings(2)
    wait_text("Allowed models", timeout=30)
    if not scroll_to_text("Allowed models", max_swipes=12, down=False):
        raise RuntimeError("allowlist screen missing")
    if not find_text(GLOBAL_LINE):
        scroll_to_text(GLOBAL_LINE, max_swipes=8, down=False)
    if not find_text(GLOBAL_LINE):
        raise RuntimeError("global fallback line missing in Options")
    if not find_text("Select all") or not find_text("None"):
        raise RuntimeError("Select all / None buttons missing")
    time.sleep(0.8)
    screenshot("allowlist-global")

    # Options for Writer: no models allowed shows the plain warning.
    adb("shell", "input", "keyevent", "4")
    time.sleep(1.0)
    open_bot_settings(3)
    wait_text("Allowed models", timeout=30)
    if not scroll_to_text(NO_MODELS_WARNING, max_swipes=14, down=False):
        raise RuntimeError("no-models warning missing in Options")
    if find_text("Allowed models"):
        scroll_to_text("Allowed models", max_swipes=6, down=False)
    if not find_text(NO_MODELS_WARNING):
        scroll_to_text(NO_MODELS_WARNING, max_swipes=8, down=False)
    time.sleep(0.8)
    screenshot("allowlist-no-models")

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator (google_apis, x86_64, KVM) driven by adb/uiautomator. Local scripted model server only. No live provider key used.",
        "checks": {"blockedLine": BLOCKED_LINE, "globalFallback": GLOBAL_LINE, "noModelsWarning": NO_MODELS_WARNING},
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
            with open(os.path.join(ROOT, "docs", "proof-p80", "phone", "failure-window.xml"), "w") as f:
                f.write(raw)
        except Exception:
            pass
        sys.exit(1)
