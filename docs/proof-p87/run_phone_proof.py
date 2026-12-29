#!/usr/bin/env python3
"""Piece 87 phone proof on a real API 35 emulator at about 390x844 dp.

Installs the real release APK, seeds one taught routine into the real SQLite DB
(the schema the app itself creates) in Main plus a second channel Court case, then
drives the real UI: Record/Stop on chat, the Routines screen with steps and honest
limits, and the empty Routines screen in Court case. Captures screenshots and checks
width and overlap limits. No live provider is called.
"""
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p87", "phone", "shots")
DIR = os.path.join(ROOT, "docs", "proof-p87", "phone")
RESULT = os.path.join(DIR, "phone-result.json")
APK = os.path.join(ROOT, "app", "build", "outputs", "apk", "release", "app-release.apk")
WIDTH = 1072
HEIGHT = 2321
DENSITY = 440
SHOTS = []
BTN_TEXTS = {"Move up", "Move down", "Delete step", "Save changes", "Run routine", "Delete routine"}


def sh(args, timeout=40, check=True):
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if check and p.returncode != 0:
        raise RuntimeError("command failed: %s\n%s" % (" ".join(args), p.stderr.decode("utf-8", "replace")[:800]))
    return p.stdout.decode("utf-8", "replace")


def adb(*args, timeout=40, check=True):
    return sh(["adb", *args], timeout=timeout, check=check)


def dump():
    last = ""
    for _ in range(8):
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
        time.sleep(0.6)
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
            "w": x2 - x1, "h": y2 - y1,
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


def find_id(res_id, ns=None):
    for n in (ns if ns is not None else current_nodes()):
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


def wait_text(substr, timeout=35, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        try:
            n = find_text(substr, exact=exact)
            if n:
                return n
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.4)
    raise RuntimeError("timed out waiting for text: " + substr)


def wait_id_text(res_id, substr, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            n = find_id(res_id)
            if n and substr in n["text"]:
                return n
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.35)
    raise RuntimeError("timed out waiting for id %s text %s" % (res_id, substr))


def wait_id(res_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        n = find_id(res_id)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.35)
    raise RuntimeError("timed out waiting for id: " + res_id)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.8)


def screenshot(name):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + ".png")
    data = subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=subprocess.PIPE, timeout=30).stdout
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 5000:
        raise RuntimeError("bad screenshot " + name)
    with open(path, "wb") as f:
        f.write(data)
    w = int.from_bytes(data[16:20], "big")
    h = int.from_bytes(data[20:24], "big")
    SHOTS.append({"name": name + ".png", "w": w, "h": h})
    print("PHONE SHOT", name, w, h, len(data), flush=True)


def launch_main():
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
    time.sleep(1.1)
    dismiss_anr()


def close_whats_new():
    for _ in range(3):
        try:
            ns = current_nodes()
            if any("What's new in Rook" in n["text"] for n in ns):
                for n in ns:
                    if n["text"] == "Close":
                        tap_node(n)
                        time.sleep(0.5)
                        return True
            return False
        except Exception:
            time.sleep(0.4)
    return False


def overlap(a, b):
    return not (a["x2"] <= b["x1"] + 1 or a["x1"] >= b["x2"] - 1 or a["y2"] <= b["y1"] + 1 or a["y1"] >= b["y2"] - 1)


def layout_overflow(ns):
    return [{"text": n["text"], "desc": n["desc"], "bounds": [n["x1"], n["y1"], n["x2"], n["y2"]]}
            for n in ns if n["x1"] < -1 or n["x2"] > WIDTH + 1]


def check_chat_tools(ns, dp):
    rb = find_id("recordButton", ns)
    rtb = find_id("routinesButton", ns)
    ib = find_id("inputBar", ns)
    problems = []
    if not rb or not rtb or not ib:
        return {"record": rb and rb["text"], "routines": rtb and rtb["text"], "problems": ["missing button or input bar"], "overflow": layout_overflow(ns)}
    if overlap(rb, rtb):
        problems.append("record and routines overlap")
    if overlap(rb, ib) or overlap(rtb, ib):
        problems.append("tools row overlaps input bar")
    for name, n in (("record", rb), ("routines", rtb)):
        if n["x1"] < -1 or n["x2"] > WIDTH + 1:
            problems.append(name + " outside width")
    return {
        "record": rb["text"], "recordDesc": rb["desc"], "routines": rtb["text"],
        "recordSizeDp": [round(rb["w"] / dp, 1), round(rb["h"] / dp, 1)],
        "routinesSizeDp": [round(rtb["w"] / dp, 1), round(rtb["h"] / dp, 1)],
        "bounds": {"record": [rb["x1"], rb["y1"], rb["x2"], rb["y2"]], "routines": [rtb["x1"], rtb["y1"], rtb["x2"], rtb["y2"]], "inputBar": [ib["x1"], ib["y1"], ib["x2"], ib["y2"]]},
        "overlapButtons": overlap(rb, rtb),
        "overlapInputBar": overlap(rb, ib) or overlap(rtb, ib),
        "problems": problems,
        "overflow": layout_overflow(ns),
    }


def check_routine_buttons(ns):
    btns = [n for n in ns if n["text"] in BTN_TEXTS]
    pairs = []
    for i in range(len(btns)):
        for j in range(i + 1, len(btns)):
            if overlap(btns[i], btns[j]):
                pairs.append([btns[i]["text"], btns[j]["text"]])
    return {
        "buttonCount": len(btns),
        "buttonMinHeightDp": round(min([b["h"] for b in btns]) / (DENSITY / 160.0), 1) if btns else 0,
        "overlapToOtherButtons": pairs,
        "overflow": layout_overflow(ns),
    }


def seed_database():
    launch_main()
    close_whats_new()
    time.sleep(0.7)
    adb("shell", "am", "force-stop", PKG)
    time.sleep(0.4)
    local = "/tmp/p87_phone_fixer_memory.db"
    remote = "/data/data/" + PKG + "/databases/fixer_memory.db"
    adb("root", check=False)
    adb("wait-for-device")
    adb("pull", remote, local)
    c = sqlite3.connect(local)
    now = int(time.time() * 1000)
    c.execute("UPDATE channels SET instructions = ?, updated_at = ? WHERE id = 1", ("Rook build: releases, version codes and signing.", now))
    c.execute("INSERT OR REPLACE INTO channels(id,name,instructions,created_at,updated_at,last_used_at) VALUES(?,?,?,?,?,?)",
              (2, "Court case", "Only the contract and the hearing dates.", now - 3998, now - 3998, 0))
    edit = json.load(open(os.path.join(ROOT, "docs", "proof-p87", "edit-step.json")))
    steps = edit["routine"]["steps"]
    c.execute("INSERT INTO taught_routines(id,bot_id,channel_id,name,description,steps_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
              (1, 1, 1, "Read my notes file", "Lists the files and reads the notes file", json.dumps(steps), now - 5000, now - 1000))
    c.commit()
    seeded = {
        "channels": c.execute("SELECT id,name FROM channels ORDER BY id").fetchall(),
        "mainRoutines": c.execute("SELECT id,name,channel_id,steps_json FROM taught_routines WHERE channel_id = 1").fetchall(),
        "courtRoutines": c.execute("SELECT COUNT(*) FROM taught_routines WHERE channel_id = 2").fetchone()[0],
    }
    c.close()
    adb("push", local, remote)
    adb("shell", "U=$(stat -c %u /data/data/" + PKG + "); chown $U:$U " + remote +
        "; chmod 660 " + remote + "; rm -f " + remote + "-wal " + remote + "-shm " + remote + "-journal")
    return {"channels": [list(x) for x in seeded["channels"]], "mainRoutineNames": [x[1] for x in seeded["mainRoutines"]], "courtRoutines": seeded["courtRoutines"]}


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(DIR, exist_ok=True)
    adb("wait-for-device")
    if adb("shell", "getprop", "sys.boot_completed").strip() != "1":
        raise RuntimeError("emulator did not boot")
    adb("root", check=False)
    adb("wait-for-device")
    adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
    adb("shell", "settings", "put", "global", "window_animation_scale", "0")
    adb("shell", "settings", "put", "global", "transition_animation_scale", "0")
    adb("shell", "settings", "put", "global", "animator_duration_scale", "0")
    adb("shell", "wm", "size", "%dx%d" % (WIDTH, HEIGHT))
    adb("shell", "wm", "density", str(DENSITY))
    density_text = adb("shell", "wm", "density").strip()
    m = re.search(r"(\d+)", density_text)
    density = int(m.group(1)) if m else DENSITY
    dp = density / 160.0
    adb("install", "-r", APK)
    adb("shell", "pm", "clear", PKG)
    seeded = seed_database()

    launch_main()
    close_whats_new()
    wait_id("recordButton", timeout=30)
    wait_id("routinesButton", timeout=20)
    time.sleep(0.8)
    ns0 = current_nodes()
    chat0 = check_chat_tools(ns0, dp)
    screenshot("chat-record-button")

    # Real Record button: tap starts recording and shows Stop; tap again with no actions shows no routine to save.
    tap_node(find_id("recordButton", ns0))
    wait_id_text("recordButton", "Stop", timeout=10)
    time.sleep(0.4)
    ns_rec = current_nodes()
    chat_rec = check_chat_tools(ns_rec, dp)
    screenshot("chat-recording-active")
    tap_node(find_id("recordButton", ns_rec))
    wait_id_text("recordButton", "Record", timeout=10)
    time.sleep(0.5)

    # Open Routines in Main and verify every step, asked-for input, limit and approval note render at 390 dp wide.
    tap_node(wait_id("routinesButton"))
    wait_text("Recorded routines for Rook in Main", timeout=20)
    wait_text("Read my notes file", timeout=20)
    wait_text("Step 1 of 2", timeout=20)
    time.sleep(0.6)
    ns_routine = current_nodes()
    texts = [n["text"] for n in ns_routine if n["text"]]
    joined = "\n".join(texts)
    routine_check = {
        "hasTitle": any("Recorded routines for Rook in Main" in t for t in texts),
        "hasRoutineName": "Read my notes file" in joined,
        "hasStep1": "Step 1 of 2" in joined,
        "hasStep2": "Step 2 of 2" in joined,
        "hasStep2Line": "reading the file notes2.txt" in joined,
        "hasLimit": "A recorded routine is a fixed list of steps with fixed inputs" in joined,
        "hasApproval": "always need a fresh approval on replay" in joined,
        "hasEditedInput": any(n["cls"].endswith("EditText") and n["text"] == "notes2.txt" for n in ns_routine),
        "hasAsk": "Ask at run time" in joined,
        "hasAskPrompt": any(n["cls"].endswith("EditText") and "Which file should I read?" in n["text"] for n in ns_routine),
    }
    buttons_main = check_routine_buttons(ns_routine)
    screenshot("routine-screen")

    # Channel fence: Court case has no routine. Back to chat, switch channel, open Routines.
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.9)
    wait_id("channelButton", timeout=20)
    tap_node(wait_id("channelButton"))
    wait_text("Channels", timeout=20)
    wait_text("Court case", timeout=20)
    time.sleep(0.5)
    court_row = next((n for n in current_nodes() if "Court case" in n["desc"] or n["text"] == "Court case"), None)
    if not court_row:
        raise RuntimeError("Court case row not found in channel dialog")
    tap_node(court_row)
    time.sleep(0.8)
    tap_node(wait_id("routinesButton"))
    wait_text("Recorded routines for Rook in Court case", timeout=20)
    wait_text("No recorded routines in this channel yet", timeout=20)
    time.sleep(0.5)
    ns_court = current_nodes()
    texts_c = [n["text"] for n in ns_court if n["text"]]
    joined_c = "\n".join(texts_c)
    court_check = {
        "hasEmptyState": "No recorded routines in this channel yet" in joined_c,
        "hasMainRoutine": "Read my notes file" in joined_c,
        "hasLimit": "A recorded routine is a fixed list of steps with fixed inputs" in joined_c,
        "overflow": layout_overflow(ns_court),
    }
    screenshot("routine-screen-second-channel")

    ok = (
        seeded["courtRoutines"] == 0 and seeded["mainRoutineNames"] == ["Read my notes file"]
        and not chat0["problems"] and not chat0["overflow"]
        and "Record" in chat0["record"] and "Routines" in chat0["routines"]
        and not chat_rec["problems"] and not chat_rec["overflow"]
        and "Stop" in chat_rec["record"]
        and routine_check["hasTitle"] and routine_check["hasRoutineName"]
        and routine_check["hasStep1"] and routine_check["hasStep2"] and routine_check["hasStep2Line"]
        and routine_check["hasLimit"] and routine_check["hasApproval"]
        and routine_check["hasEditedInput"] and routine_check["hasAsk"] and routine_check["hasAskPrompt"]
        and not buttons_main["overflow"] and not buttons_main["overlapToOtherButtons"]
        and court_check["hasEmptyState"] and not court_check["hasMainRoutine"]
        and not court_check["overflow"]
    )
    result = {
        "ok": ok,
        "shots": SHOTS,
        "checks": {
            "seeded": seeded,
            "chatInitial": chat0,
            "chatRecording": chat_rec,
            "routineScreen": routine_check,
            "routineButtons": buttons_main,
            "courtScreen": court_check,
        },
        "note": "Real proof APK on Android API 35 emulator at 1072x2321 density 440 (about 389.8 x 844 dp). One real taught routine with the same live-recorded steps was seeded into the real SQLite DB after the app created schema 38; the Record/Stop and Routines UI was driven by real taps. No live model provider was called.",
    }
    with open(RESULT, "w") as f:
        json.dump(result, f, indent=2)
    print("PHONE PROOF", "OK" if ok else "CHECK FAILED", json.dumps({
        "chatProblems": chat0["problems"], "recProblems": chat_rec["problems"],
        "routine": routine_check, "buttons": buttons_main, "court": court_check,
    }), flush=True)
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("PHONE PROOF FAILED:", e, flush=True)
        try:
            os.makedirs(DIR, exist_ok=True)
            screenshot("failure-state")
            raw = adb("exec-out", "cat", "/sdcard/window.xml", check=False)
            with open(os.path.join(DIR, "failure-window.xml"), "w") as f:
                f.write(raw)
            with open(os.path.join(DIR, "failure-state.json"), "w") as f:
                f.write(json.dumps({"error": str(e)}, indent=2))
        except Exception as e2:
            print("phone failure capture also failed:", e2, flush=True)
        sys.exit(1)
