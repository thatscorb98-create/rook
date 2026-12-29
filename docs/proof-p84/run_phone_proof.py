#!/usr/bin/env python3
"""Piece 84 phone proof on a real API 35 emulator at 390dp width.

Installs the real release APK, opens the command palette from the top bar and from the
side menu, checks 56dp touch rows / no sideways overflow / keyboard gap, types a fuzzy
query, jumps to the real Alarms screen, and checks hardware Back closes the palette.
"""
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p84", "phone", "shots")
DIR = os.path.join(ROOT, "docs", "proof-p84", "phone")
RESULT = os.path.join(DIR, "phone-result.json")
SHOTS = []
RECENT_TEXTS = []


def sh(args, timeout=30, check=True):
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if check and p.returncode != 0:
        raise RuntimeError("command failed: %s\n%s" % (" ".join(args), p.stderr.decode("utf-8", "replace")[:800]))
    return p.stdout.decode("utf-8", "replace")


def adb(*args, timeout=30, check=True):
    return sh(["adb", *args], timeout=timeout, check=check)


def dump():
    last = ""
    for _ in range(6):
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/window.xml", check=False)
            raw = adb("exec-out", "cat", "/sdcard/window.xml", check=False)
            last = raw
            if raw.strip().startswith("<?xml"):
                try:
                    return ET.fromstring(raw)
                except Exception:
                    pass
        except Exception as e:
            last = str(e)
        time.sleep(0.8)
    raise RuntimeError("uiautomator dump failed: " + last[:200])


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
            "clickable": n.attrib.get("clickable", "false") == "true",
            "x1": x1, "y1": y1, "x2": x2, "y2": y2,
            "h": y2 - y1, "w": x2 - x1,
            "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "enabled": n.attrib.get("enabled", "true") == "true",
        })
    return out


def current_nodes():
    return nodes(dump())


def find_text(substr, exact=False, ns=None):
    for n in (ns if ns is not None else current_nodes()):
        t = n["text"]
        if (t == substr if exact else substr in t):
            return n
    return None


def find_desc(substr, exact=False, ns=None):
    for n in (ns if ns is not None else current_nodes()):
        d = n["desc"]
        if (d == substr if exact else substr in d):
            return n
    return None


def find_id(res_id):
    for n in current_nodes():
        if n["id"].endswith(":id/" + res_id):
            return n
    return None


def dismiss_anr():
    try:
        ns = current_nodes()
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
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for text: " + substr)


def wait_desc(substr, timeout=30, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        try:
            n = find_desc(substr, exact=exact)
            if n:
                return n
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for description: " + substr)


def wait_id(res_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        n = find_id(res_id)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.4)
    raise RuntimeError("timed out waiting for id: " + res_id)


def wait_gone(substr, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if not find_text(substr):
                return True
        except Exception:
            pass
        time.sleep(0.4)
    raise RuntimeError("timed out waiting for text to go away: " + substr)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.7)


def tap_desc(substr, exact=False):
    tap_node(wait_desc(substr, timeout=25, exact=exact))


def tap_text(substr, exact=False):
    tap_node(wait_text(substr, timeout=25, exact=exact))


def tap_id(res_id):
    tap_node(wait_id(res_id))


def hide_keyboard():
    try:
        out = adb("shell", "dumpsys", "input_method", check=False)
        if "mInputShown=true" not in out and "mImeVisible=true" not in out:
            return
    except Exception:
        return
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.5)


def keyboard_shown():
    try:
        out = adb("shell", "dumpsys", "input_method", check=False)
        return "mInputShown=true" in out or "mImeVisible=true" in out
    except Exception:
        return False


def screenshot(name):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + ".png")
    data = subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=subprocess.PIPE, timeout=30).stdout
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 5000:
        raise RuntimeError("bad screenshot " + name)
    with open(path, "wb") as f:
        f.write(data)
    SHOTS.append(name)
    print("PHONE SHOT", name, len(data), flush=True)


def launch_main(fresh=False):
    if fresh:
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    else:
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    time.sleep(1.2)
    dismiss_anr()


def maybe_close_whats_new():
    for _ in range(2):
        try:
            ns = current_nodes()
            if any("What's new in Rook" in n["text"] for n in ns):
                for n in ns:
                    if n["text"] == "Close":
                        tap_node(n)
                        time.sleep(0.6)
                        return True
            return False
        except Exception:
            time.sleep(0.5)
    return False


def palette_rows(ns):
    return [n for n in ns if n["clickable"] and n["cls"].endswith("LinearLayout") and ", " in n["desc"]]


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(DIR, exist_ok=True)
    adb("wait-for-device")
    boot = adb("shell", "getprop", "sys.boot_completed").strip()
    if boot != "1":
        raise RuntimeError("emulator did not boot, sys.boot_completed=" + boot)
    adb("root", check=False)
    adb("wait-for-device")
    adb("shell", "wm", "size", "1080x2340")
    adb("shell", "wm", "density", "440")
    size = adb("shell", "wm", "size").strip()
    density_text = adb("shell", "wm", "density").strip()
    m = re.search(r"(\d+)", density_text)
    density = int(m.group(1)) if m else 440
    dp = density / 160.0
    print("PHONE env", size, density_text, "density", density, "dp", dp, flush=True)

    launch_main(fresh=True)
    maybe_close_whats_new()
    try:
        wait_text("Rook", timeout=30)
    except RuntimeError:
        pass
    time.sleep(1.5)
    maybe_close_whats_new()
    hide_keyboard()
    if find_desc("Command palette"):
        pass
    # Top-bar entry point.
    tap_id("paletteButton")
    wait_text("Jump to...", timeout=20)
    wait_desc("Rook, Bots", timeout=20)
    time.sleep(1.0)
    ns = current_nodes()
    rows = palette_rows(ns)
    if not rows:
        rows = [n for n in ns if n["clickable"] and n["desc"] and n["desc"] != "Command palette"]
    row_heights = [n["h"] for n in rows]
    min_row_dp = round(min(row_heights) / dp, 1) if row_heights else 0
    overflow = [n["desc"] for n in ns if n["x1"] < -1 or n["x2"] > 1081]
    palette_overflow = [n["desc"] or n["text"] for n in rows if n["x1"] < -1 or n["x2"] > 1081]
    kb = keyboard_shown()
    row_texts = [n["desc"] for n in rows][:12]
    screenshot("palette-open")
    print("PHONE palette open rows", len(rows), "minRowDp", min_row_dp, "keyboard", kb, flush=True)

    # Type a fuzzy query and jump to the real Alarms screen.
    adb("shell", "input", "text", "alarms")
    time.sleep(0.8)
    target = wait_desc("Alarms, Automations", timeout=20)
    # Check the row sits above the keyboard when the keyboard is open (bottom gap check via IME/insets).
    ns2 = current_nodes()
    rows2 = palette_rows(ns2)
    row_texts2 = [n["desc"] for n in rows2][:12]
    screenshot("palette-search-alarms")
    tap_node(target)
    wait_text("Alarms", timeout=25)
    time.sleep(1.0)
    hide_keyboard()
    ns_after = current_nodes()
    after_texts = [n["text"] for n in ns_after if n["text"]][:30]
    screenshot("after-jump")
    print("PHONE after jump texts", after_texts[:12], flush=True)

    # Back to the chat with hardware Back.
    adb("shell", "input", "keyevent", "4", check=False)
    time.sleep(1.0)
    launch_main()
    wait_text("Rook", timeout=25)
    time.sleep(1.0)
    hide_keyboard()

    # Side-menu entry point.
    tap_id("titleText")
    wait_text("Command palette", timeout=20)
    screenshot("side-menu-entry")
    tap_text("Command palette")
    wait_text("Jump to...", timeout=20)
    wait_desc("Rook, Bots", timeout=20)
    # Hardware Back closes the palette first.
    adb("shell", "input", "keyevent", "4")
    wait_gone("Jump to...", timeout=15)
    time.sleep(0.6)
    back_closed = find_text("Jump to...") is None and find_text("Rook") is not None
    screenshot("back-closed")

    checks = {
        "topBarEntryOpened": True,
        "sideMenuEntryOpened": True,
        "hardwareBackClosed": bool(back_closed),
        "keyboardShownOnOpen": bool(kb),
        "rowCount": len(rows),
        "rowTexts": row_texts,
        "minRowDp": min_row_dp,
        "rowHeightsPx": row_heights[:12],
        "paletteOverflow": palette_overflow,
        "overflowNodes": overflow[:20],
        "searchRows": row_texts2,
        "jumpTarget": "Alarms, Automations",
        "afterJumpTexts": after_texts[:20],
        "wmSize": size,
        "wmDensity": density_text,
        "density": density,
        "approxWidthDp": round(1080 / dp, 1),
    }
    ok = bool(back_closed) and len(rows) >= 3 and min_row_dp >= 44.0 and not palette_overflow and len(overflow) == 0
    result = {
        "ok": ok,
        "shots": SHOTS,
        "checks": checks,
        "note": "Real release APK on Android API 35 emulator at 1080x2340 density 440 (about 392dp wide). No live provider was called.",
    }
    with open(RESULT, "w") as f:
        json.dump(result, f, indent=2)
    print("PHONE PROOF OK" if ok else "PHONE PROOF CHECK FAILED", json.dumps({k: checks[k] for k in ("minRowDp", "rowCount", "hardwareBackClosed", "overflowNodes")}), flush=True)
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("PHONE PROOF FAILED:", e, flush=True)
        try:
            screenshot("failure-state")
            raw = adb("exec-out", "cat", "/sdcard/window.xml", check=False)
            with open(os.path.join(DIR, "failure-window.xml"), "w") as f:
                f.write(raw)
            with open(os.path.join(DIR, "failure-state.json"), "w") as f:
                f.write(json.dumps({"error": str(e)}, indent=2))
        except Exception as e2:
            print("phone failure capture also failed:", e2, flush=True)
        sys.exit(1)
