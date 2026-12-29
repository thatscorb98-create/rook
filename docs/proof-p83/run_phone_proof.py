#!/usr/bin/env python3
"""Piece 83 phone side of the real two-instance proof (Android API 35 emulator).

Driven by docs/proof-p83/desktop_peer.js after the real Electron desktop app is up,
synced through the local GitHub-contents sync channel, and renamed to Corbin laptop.
The phone sends a real handoff; the desktop app takes it and runs the file job.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p83", "phone", "shots")
DIR = os.path.join(ROOT, "docs", "proof-p83", "phone")
RESULT = os.path.join(DIR, "phone-result.json")
STATE_LOG = os.path.join(DIR, "phone-state.log")
SHOTS = []
BASE = "http://127.0.0.1:8765"
PROMPT = "Save handoff-proof.txt in my laptop files on Corbin laptop with the message Made on the laptop by the handoff job"
FINAL_ANSWER = "Saved handoff-proof.txt on Corbin laptop."
FILE_PREFIX = "File on Corbin laptop:"
WAITING_NEEDLES = ("Waiting for Corbin laptop", "waiting for Corbin laptop", "Queued for Corbin laptop", "queued for Corbin laptop", "Queued at", "queued at")
PROGRESS_WORDS = ("running", "saving", "writing", "working", "step", "starting", "started", "write", "wrote", "preparing")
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
            "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "enabled": n.attrib.get("enabled", "true") == "true",
        })
    return out


def current_nodes():
    return nodes(dump())


def texts_now():
    ts = [n["text"] for n in current_nodes() if n["text"]]
    RECENT_TEXTS.append({"at": int(time.time() * 1000), "texts": ts[-80:]})
    if len(RECENT_TEXTS) > 300:
        del RECENT_TEXTS[:100]
    return ts


def find_text(substr, exact=False, ns=None):
    for n in (ns if ns is not None else current_nodes()):
        t = n["text"]
        if (t == substr if exact else substr in t):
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


def wait_id(res_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        n = find_id(res_id)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.4)
    raise RuntimeError("timed out waiting for id: " + res_id)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.7)


def tap_text(substr, exact=False):
    tap_node(wait_text(substr, timeout=25, exact=exact))


def tap_desc(substr, exact=False):
    end = time.time() + 25
    while time.time() < end:
        for n in current_nodes():
            d = n["desc"]
            if (d == substr if exact else substr in d):
                tap_node(n)
                return
        dismiss_anr()
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for description: " + substr)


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


def launch_main(fresh=False, proof_machines=False, open_bot=False):
    if fresh:
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    elif proof_machines:
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity", "--ez", "proof_machines", "true")
    elif open_bot:
        adb("shell", "am", "start", "-W", "-a", "com.corbin.pocketagent.OPEN_BOT", "-n", PKG + "/.MainActivity", "--el", "bot_id", "1")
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


def scroll_to_text(target, max_swipes=21, down=True):
    for _ in range(max_swipes):
        if find_text(target):
            return True
        if down:
            adb("shell", "input", "swipe", "540", "1750", "540", "850", "240")
        else:
            adb("shell", "input", "swipe", "540", "850", "540", "1750", "240")
        time.sleep(0.45)
    return find_text(target) is not None


def input_node_text():
    for n in current_nodes():
        if n["id"].endswith(":id/input"):
            return n["text"]
    return ""


def send_prompt(prompt):
    tap_id("input")
    time.sleep(0.8)
    # Long single adb input text calls drop the tail on some emulators. Type in small chunks.
    i = 0
    while i < len(prompt):
        chunk = prompt[i:i + 32]
        adb("shell", "input", "text", chunk.replace(" ", "%s"))
        i += len(chunk)
        time.sleep(0.25)
    time.sleep(0.8)
    typed = input_node_text().strip()
    if typed != prompt:
        raise RuntimeError("prompt text in input field is not exact: got " + repr(typed))
    tap_desc("Send", exact=True)
    time.sleep(0.5)
    # Bring the newest handoff card into view if the chat was scrolled up.
    for _ in range(3):
        adb("shell", "input", "swipe", "540", "1750", "540", "650", "220", check=False)
        time.sleep(0.25)


def get_json(path):
    with urllib.request.urlopen(BASE + path, timeout=6) as r:
        return json.loads(r.read().decode("utf-8"))


def state_log_lines():
    raw = adb("logcat", "-d", timeout=60, check=False)
    with open(os.path.join(DIR, "logcat.txt"), "w") as f:
        f.write(raw)
    lines = []
    for line in raw.splitlines():
        if "RookHandoff" in line or ("HANDOFF" in line and "state" in line.lower()):
            lines.append(line.strip())
    with open(STATE_LOG, "w") as f:
        f.write("\n".join(lines) + ("\n" if lines else ""))
    return lines


def wait_for_machine_in_list():
    """Waits until the real desktop machine record (pushed through sync) shows in Machines."""
    for attempt in range(1, 7):
        print("PHONE wait desktop machine attempt", attempt, flush=True)
        launch_main(fresh=(attempt > 1), proof_machines=True)
        try:
            wait_text("Machines", timeout=20)
        except RuntimeError:
            launch_main(fresh=True)
            maybe_close_whats_new()
            time.sleep(3.0)
            continue
        end = time.time() + 28
        while time.time() < end:
            try:
                ns = current_nodes()
                ts = [n["text"] for n in ns if n["text"]]
                if any("Corbin laptop" in t for t in ts):
                    if any("Reachable now" in t for t in ts):
                        return ns
            except Exception:
                pass
            dismiss_anr()
            time.sleep(0.8)
        # Pull again by cycling the app, then retry the machines screen.
        adb("shell", "input", "keyevent", "4", check=False)
        time.sleep(0.8)
        launch_main(fresh=True)
        maybe_close_whats_new()
        wait_text("Rook", timeout=25)
        time.sleep(4.0)
    raise RuntimeError("Corbin laptop machine record did not arrive through real sync")


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(DIR, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".png"):
            os.remove(os.path.join(OUT, f))
    adb("wait-for-device")
    boot = adb("shell", "getprop", "sys.boot_completed").strip()
    if boot != "1":
        raise RuntimeError("emulator did not boot, sys.boot_completed=" + boot)
    adb("root", check=False)
    adb("wait-for-device")
    adb("shell", "wm", "size", "1080x2340")
    adb("shell", "wm", "density", "440")
    size = adb("shell", "wm", "size").strip()
    density = adb("shell", "wm", "density").strip()
    print("PHONE env", size, density, flush=True)

    # First launch seeds the proof-only GitHub token (MOCK_BASE_URL is set) and creates DB 36.
    launch_main(fresh=True)
    maybe_close_whats_new()
    try:
        wait_text("Rook", timeout=30)
    except RuntimeError:
        pass
    time.sleep(2.0)
    maybe_close_whats_new()

    ns = wait_for_machine_in_list()
    machine_texts = [n["text"] for n in ns if n["text"]]
    screenshot("machine-list")
    print("PHONE machine list has real Corbin laptop", flush=True)

    # Back to the chat with the real app open.
    adb("shell", "input", "keyevent", "4", check=False)
    time.sleep(1.0)
    launch_main(open_bot=True)
    maybe_close_whats_new()
    wait_text("Rook", timeout=30)
    time.sleep(1.5)
    hide_keyboard()

    send_prompt(PROMPT)
    hide_keyboard()
    send_at = int(time.time() * 1000)
    print("PHONE sent handoff prompt", flush=True)

    waiting_text = ""
    queued_line = ""
    progress_texts = []
    final_texts = []
    waiting_seen = False
    progress_shot = False
    progress_at = 0
    final_at = 0
    final_answer_node = None
    file_line_node = None
    machine_line_node = None
    end = time.time() + 150
    last_swipe = 0
    while time.time() < end:
        try:
            ns = current_nodes()
            ts = [n["text"] for n in ns if n["text"]]
            RECENT_TEXTS.append({"at": int(time.time() * 1000), "texts": ts[-80:]})
            if len(RECENT_TEXTS) > 300:
                del RECENT_TEXTS[:100]
            joined = "\n".join(ts)
            low = joined.lower()
            # Waiting state card with queued time.
            if not waiting_seen:
                for t in ts:
                    tl = t.lower()
                    if "corbin laptop" in tl and ("waiting" in tl or "queued" in tl):
                        waiting_seen = True
                        waiting_text = t
                        for t2 in ts:
                            if "queued at" in t2.lower() or "queued " in t2.lower() and ":" in t2:
                                queued_line = t2
                                break
                        screenshot("handoff-waiting")
                        break
            # Live progress from the desktop while it runs.
            if waiting_seen and not progress_shot and FINAL_ANSWER not in joined:
                still_waiting = any("corbin laptop" in t.lower() and ("waiting" in t.lower() or "queued at" in t.lower()) for t in ts)
                for t in ts:
                    tl = t.lower()
                    if FILE_PREFIX in t or FINAL_ANSWER in t:
                        continue
                    is_prog = any(w in tl for w in PROGRESS_WORDS) and ("corbin laptop" in tl or "laptop" in tl or "handoff" in tl or "file" in tl)
                    on_running = ("on corbin laptop" in tl or "running on corbin laptop" in tl) and "waiting" not in tl and "queued" not in tl and not still_waiting
                    if is_prog or on_running:
                        progress_shot = True
                        progress_at = int(time.time() * 1000)
                        progress_texts = [x for x in ts if x.strip()]
                        screenshot("handoff-progress")
                        print("PHONE progress seen:", t[:120], flush=True)
                        break
            # Final answer and real file path came back over sync.
            if FINAL_ANSWER in joined and any(FILE_PREFIX in t for t in ts):
                final_at = int(time.time() * 1000)
                final_texts = ts[:]
                for n in ns:
                    if FINAL_ANSWER in n["text"]:
                        final_answer_node = n
                    if FILE_PREFIX in n["text"]:
                        file_line_node = n
                    if "On Corbin laptop" in n["text"]:
                        machine_line_node = n
                if not file_line_node or not machine_line_node:
                    # Scroll just in case parts of the card are below the fold.
                    if time.time() - last_swipe > 1.5:
                        adb("shell", "input", "swipe", "540", "1750", "540", "900", "220")
                        last_swipe = time.time()
                    time.sleep(0.4)
                    last_swipe = time.time()
                    continue
                break
            # Gently scroll toward the newest card if the waiting/final lines are off screen.
            if not waiting_seen and time.time() - send_at > 1500 and time.time() - last_swipe > 2.0:
                adb("shell", "input", "swipe", "540", "1750", "540", "950", "220")
                last_swipe = time.time()
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.42)
    if not waiting_seen:
        raise RuntimeError("phone card never showed waiting/queued state for Corbin laptop; recent=" + json.dumps(RECENT_TEXTS[-8:])[:1200])
    if not progress_shot:
        raise RuntimeError("phone card never showed live progress while desktop ran; recent=" + json.dumps(RECENT_TEXTS[-8:])[:1200])
    if not final_answer_node or not file_line_node or not machine_line_node:
        raise RuntimeError("phone card never showed final answer + real file path + machine; recent=" + json.dumps(RECENT_TEXTS[-8:])[:1500])

    hide_keyboard()
    time.sleep(0.5)
    screenshot("handoff-done-filepath")
    final_answer = final_answer_node["text"]
    file_line = file_line_node["text"]
    machine_line = machine_line_node["text"]
    m = re.search(r"(/[^\s\"']*handoff-proof\.txt)", "\n".join(final_texts) + "\n" + file_line)
    if not m:
        m = re.search(r"(/[^\s\"']*handoff-proof[^\s\"']*)", "\n".join(final_texts))
    if not m:
        raise RuntimeError("no real absolute file path on the phone card; file line=" + file_line)
    real_path = m.group(1)
    if not real_path.startswith("/"):
        raise RuntimeError("phone file path is not a real absolute path: " + real_path)

    lines = state_log_lines()
    state = get_json("/state")
    state_events = state.get("events") or []
    sync_events = [e for e in state_events if e.get("kind") in ("sync_put", "sync_get", "repo_create") and ("handoffs" in str(e.get("detail")) or "machines" in str(e.get("detail")) or e.get("kind") == "repo_create")]
    handoff_sync = [e for e in state_events if e.get("kind") in ("sync_put", "sync_get") and "handoffs" in str(e.get("detail"))]
    if len(lines) < 1:
        raise RuntimeError("phone RookHandoff state log lines missing (got %d); logcat saved" % len(lines))
    if len(handoff_sync) < 2:
        raise RuntimeError("handoffs sync file was not written/read through local GitHub sync channel: %s" % json.dumps(handoff_sync)[:600])
    desktop_calls = [c for c in (state.get("modelCalls") or []) if str(c.get("channel", "")).startswith("desktop")]
    if len(desktop_calls) < 2:
        raise RuntimeError("desktop model did not run the two handoff steps: " + json.dumps(desktop_calls)[:600])

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size,
        "wmDensity": density,
        "note": "Real release APK on Android API 35 emulator. One real Electron desktop app ran at the same time, claimed the handoff through the local encrypted GitHub-contents sync channel, and executed the file job with its own tools. No live provider was called; the model was local scripted HTTP.",
        "sentAt": send_at,
        "checks": {
            "prompt": PROMPT,
            "machinesShown": machine_texts,
            "waitingText": waiting_text,
            "queuedLine": queued_line,
            "progressTexts": progress_texts[:12],
            "progressAt": progress_at,
            "finalAnswer": final_answer,
            "fileLine": file_line,
            "machineLine": machine_line,
            "realFilePath": real_path,
            "finalAt": final_at,
            "stateLogLines": lines,
            "handoffSyncEvents": handoff_sync,
            "syncEvents": sync_events[-80:],
            "desktopModelCalls": desktop_calls,
            "phoneModelCalls": [c for c in (state.get("modelCalls") or []) if c.get("channel") == "phone"],
            "desktopTarget": "Corbin laptop",
        },
    }
    with open(RESULT, "w") as f:
        json.dump(result, f, indent=2)
    print("PHONE PROOF OK", len(SHOTS), "shots", "file", real_path, "stateLines", len(lines), flush=True)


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
            try:
                st = get_json("/state")
            except Exception:
                st = {}
            with open(os.path.join(DIR, "failure-state.json"), "w") as f:
                f.write(json.dumps({"error": str(e), "recentTexts": RECENT_TEXTS[-12:], "state": {"events": st.get("events", [])[-100:], "modelCalls": st.get("modelCalls", [])[-30:]}}, indent=2))
            try:
                state_log_lines()
            except Exception:
                pass
        except Exception as e2:
            print("phone failure capture also failed:", e2, flush=True)
        sys.exit(1)
