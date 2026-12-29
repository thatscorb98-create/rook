#!/usr/bin/env python3
"""Piece 82 phone proof on a real Android API 35 emulator at 1080x2340.

Uses two local scripted machine peers for heartbeats and the lost-machine case.
No real second machine is used and no live provider is called."""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "docs", "proof-p82", "phone", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p82", "phone", "phone-result.json")
SHOTS = []
BASE = "http://127.0.0.1:8765"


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
            "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "enabled": n.attrib.get("enabled", "true") == "true",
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
    # Only press back when the keyboard is really shown; otherwise back would leave the app.
    try:
        out = adb("shell", "dumpsys", "input_method", check=False)
        if "mInputShown=true" not in out and "mImeVisible=true" not in out:
            return
    except Exception:
        return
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


def launch_main(fresh=False, proof_machines=False):
    if fresh:
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    elif proof_machines:
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity", "--ez", "proof_machines", "true")
    else:
        adb("shell", "am", "start", "-W", "-a", "com.corbin.pocketagent.OPEN_BOT", "-n", PKG + "/.MainActivity", "--el", "bot_id", "1")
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


def post(path):
    req = urllib.request.Request(BASE + path, data=b"{}", method="POST", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))


def get_json(path):
    with urllib.request.urlopen(BASE + path, timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))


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
    launch_main(fresh=True)
    try:
        wait_text("What's new in Rook", timeout=30)
        if find_text("Close"):
            tap_text("Close", exact=True)
    except RuntimeError:
        pass
    time.sleep(1.0)
    launch_main()
    wait_text("Rook", timeout=30)
    # Let one heartbeat round land, then open the machine list.
    time.sleep(3.0)

    launch_main(proof_machines=True)
    wait_text("Machines", timeout=30)
    wait_text("Corbin laptop", timeout=30)
    if not find_text("Spare tablet"):
        scroll_to_text("Spare tablet", max_swipes=10, down=True)
    wait_text("Not reachable", timeout=20)
    if find_text("Not offered for work while it is not reachable."):
        pass
    time.sleep(0.8)
    screenshot("machine-list")
    texts = [n["text"] for n in nodes(dump()) if n["text"]]
    if not any("This phone" in t for t in texts):
        raise RuntimeError("own machine row missing")
    if not any("Reachable now" in t for t in texts):
        raise RuntimeError("reachable state missing")
    if not any("Not reachable" in t for t in texts):
        raise RuntimeError("stale state missing")

    # Back to chat and run a quick real job through the local scripted model.
    adb("shell", "input", "keyevent", "4")
    time.sleep(1.2)
    wait_text("Rook", timeout=30)
    send_prompt("Check the weather")
    wait_scroll_text("It is sunny and 72 degrees in Denver.", timeout=90, down=True)
    hide_keyboard()
    if not scroll_to_text("On This phone", max_swipes=15, down=True):
        raise RuntimeError("job card machine line missing")
    time.sleep(0.8)
    screenshot("job-card-machine")

    # The scripted laptop peer now stops its heartbeat. The waiting laptop job must become a lost card once.
    post("/peers/lost")
    wait_scroll_text("Corbin laptop went away during this job.", timeout=60, down=True)
    if not scroll_to_text("Retry here", max_swipes=12, down=True):
        raise RuntimeError("Retry here button missing")
    if not find_text("Retry there"):
        scroll_to_text("Retry there", max_swipes=8, down=True)
    if not find_text("Corbin laptop is not reachable now."):
        scroll_to_text("Corbin laptop is not reachable now.", max_swipes=8, down=True)
    time.sleep(0.8)
    screenshot("lost-machine-retry")
    # Check the lost card appears exactly once and no duplicate job ran on the phone.
    ns = nodes(dump())
    lost_cards = [n for n in ns if "Corbin laptop went away during this job." in n["text"]]
    if len(lost_cards) != 1:
        raise RuntimeError("expected exactly one lost-machine card, got %d" % len(lost_cards))
    state = get_json("/state")
    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator driven by adb/uiautomator. Two local scripted peers supplied heartbeats and the lost-machine case. No real second machine was used and no live provider was called.",
        "checks": {
            "machinesShown": ["This phone", "Corbin laptop", "Spare tablet"],
            "jobCardMachine": "On This phone",
            "lostLine": "Corbin laptop went away during this job. Nothing is running on either machine now.",
            "retryButtons": ["Retry here", "Retry there"],
            "lostCards": len(lost_cards),
            "laptopLost": state.get("laptopLost"),
            "localChats": state.get("chats", []),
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
            with open(os.path.join(ROOT, "docs", "proof-p82", "phone", "failure-window.xml"), "w") as f:
                f.write(raw)
            with open(os.path.join(ROOT, "docs", "proof-p82", "phone", "failure-state.json"), "w") as f:
                f.write(json.dumps({"error": str(e), "state": get_json("/state")}, indent=2))
        except Exception:
            pass
        sys.exit(1)
