#!/usr/bin/env python3
"""Piece 85 phone proof on a real API 35 emulator at about 390x844 dp.

Installs the real release APK, seeds channels and the same bot's facts into the real
SQLite DB (the schema the app itself creates), then drives the UI: top-bar channel list,
switch to Court case, Memory screen, switch to Finances, Memory screen, command palette
channel rows and jump. Captures real screenshots and checks width / overlap limits.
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
OUT = os.path.join(ROOT, "docs", "proof-p85", "phone", "shots")
DIR = os.path.join(ROOT, "docs", "proof-p85", "phone")
RESULT = os.path.join(DIR, "phone-result.json")
APK = os.path.join(ROOT, "app", "build", "outputs", "apk", "release", "app-release.apk")
SHOTS = []
FACTS = {
    1: "Main fact: release notes live in CHANGELOG.md.",
    2: "Court fact: the hearing is on Tuesday at 9:30.",
    3: "Finances fact: the savings account ends in 4411.",
}
ABOUT = {
    1: "Rook build: releases, version codes and signing.",
    2: "Only the contract and the hearing dates.",
    3: "Invoices, savings and tax dates.",
}
WIDTH = 1072
HEIGHT = 2321
DENSITY = 440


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


def find_desc(substr, exact=False, ns=None):
    for n in (ns if ns is not None else current_nodes()):
        d = n["desc"]
        if (d == substr if exact else substr in d):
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
        time.sleep(0.4)
    raise RuntimeError("timed out waiting for description: " + substr)


def wait_id(res_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        n = find_id(res_id)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.35)
    raise RuntimeError("timed out waiting for id: " + res_id)


def wait_gone(substr, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if not find_text(substr):
                return True
        except Exception:
            pass
        time.sleep(0.35)
    raise RuntimeError("timed out waiting for text to go away: " + substr)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.7)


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
    time.sleep(0.9)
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


def seed_database():
    """Seed the app's own SQLite DB after one real launch created it."""
    launch_main()
    close_whats_new()
    time.sleep(0.6)
    adb("shell", "am", "force-stop", PKG)
    time.sleep(0.4)
    local = "/tmp/p85_phone_fixer_memory.db"
    remote = "/data/data/" + PKG + "/databases/fixer_memory.db"
    adb("root", check=False)
    adb("wait-for-device")
    adb("pull", remote, local)
    c = sqlite3.connect(local)
    now = int(time.time() * 1000)
    c.execute("UPDATE channels SET instructions = ?, updated_at = ? WHERE id = 1", (ABOUT[1], now))
    for cid, name in ((2, "Court case"), (3, "Finances")):
        c.execute("INSERT OR REPLACE INTO channels(id,name,instructions,created_at,updated_at,last_used_at) VALUES(?,?,?,?,?,?)",
                  (cid, name, ABOUT[cid], now - 4000 + cid, now - 4000 + cid, 0))
    for cid, text in FACTS.items():
        c.execute("INSERT INTO facts(text,learned_at,source,bot_id,channel_id) VALUES(?,?,?,?,?)",
                  (text, now - 100 + cid, "chat", 1, cid))
    c.commit()
    seeded = {
        "channels": c.execute("SELECT id,name,instructions,last_used_at FROM channels ORDER BY id").fetchall(),
        "facts": c.execute("SELECT id,text,bot_id,channel_id FROM facts ORDER BY id").fetchall(),
        "sessions": c.execute("SELECT id,bot_id,title,channel_id FROM chat_sessions ORDER BY id").fetchall(),
    }
    c.close()
    adb("push", local, remote)
    adb("shell", "U=$(stat -c %u /data/data/" + PKG + "); chown $U:$U " + remote +
        "; chmod 660 " + remote + "; rm -f " + remote + "-wal " + remote + "-shm " + remote + "-journal")
    return seeded


def layout_overflow(ns):
    return [{"text": n["text"], "desc": n["desc"], "bounds": [n["x1"], n["y1"], n["x2"], n["y2"]]}
            for n in ns if n["x1"] < -1 or n["x2"] > WIDTH + 1]


def channel_rows(ns):
    return [n for n in ns if n["desc"].startswith("Channel ") and n["clickable"]]


def check_rows(rows, dp):
    rows = sorted(rows, key=lambda n: n["y1"])
    overlap = []
    prev = None
    for r in rows:
        if prev is not None and r["y1"] < prev["y2"] - 1:
            overlap.append([prev["desc"], r["desc"]])
        prev = r
    return {
        "count": len(rows),
        "minHeightDp": round(min([r["h"] for r in rows]) / dp, 1) if rows else 0,
        "overlap": overlap,
        "bounds": [[r["desc"], r["x1"], r["y1"], r["x2"], r["y2"]] for r in rows],
    }


def open_memory_via_palette():
    tap_node(wait_id("paletteButton"))
    wait_text("Jump to...", timeout=20)
    adb("shell", "input", "text", "remember")
    time.sleep(0.7)
    tap_node(wait_desc("What I remember, Bots", timeout=20))
    wait_text("What I remember", timeout=20)
    time.sleep(0.8)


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
    wait_id("channelButton", timeout=25)
    time.sleep(0.8)
    ns0 = current_nodes()
    btn0 = find_id("channelButton", ns0)
    channel_btn0 = {"text": btn0["text"], "desc": btn0["desc"]}
    overflow0 = layout_overflow(ns0)
    screenshot("main-chat")

    # 1. Channel list from the top bar.
    tap_node(btn0)
    wait_text("Channels", timeout=20)
    wait_desc("Channel Court case", timeout=20)
    time.sleep(0.7)
    ns = current_nodes()
    rows = channel_rows(ns)
    channel_check = check_rows(rows, dp)
    vis = next((n["text"] for n in ns if n["text"].startswith("Active: Main.")), "")
    overflow_list = layout_overflow(ns)
    row_texts = [n["text"] for n in ns if n["text"] in ("Main", "Court case", "Finances")]
    about_texts = [n["text"] for n in ns if n["text"] in ABOUT.values()]
    screenshot("channel-list")

    # 2. Switch to Court case and show Rook's memory there.
    tap_node(wait_desc("Channel Court case", timeout=20))
    wait_desc("Channel: Court case.", timeout=20)
    time.sleep(0.9)
    court_btn = find_id("channelButton")["text"]
    screenshot("switched-court")
    open_memory_via_palette()
    wait_text("Facts Rook keeps in channel Court case only.", timeout=20)
    time.sleep(0.5)
    ns_court = current_nodes()
    texts_court = [n["text"] for n in ns_court if n["text"]]
    court_mem = {
        "hasCourt": FACTS[2] in texts_court,
        "hasFinances": FACTS[3] in texts_court,
        "hasMain": FACTS[1] in texts_court,
        "help": next((t for t in texts_court if t.startswith("Facts Rook keeps in channel Court case only.")), ""),
    }
    overflow_mem_court = layout_overflow(ns_court)
    screenshot("memory-court")
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.8)

    # 3. Switch to Finances and show Rook's memory there.
    launch_main()
    tap_node(wait_id("channelButton"))
    wait_desc("Channel Finances", timeout=20)
    time.sleep(0.5)
    tap_node(wait_desc("Channel Finances", timeout=20))
    wait_desc("Channel: Finances.", timeout=20)
    time.sleep(0.9)
    fin_btn = find_id("channelButton")["text"]
    open_memory_via_palette()
    wait_text("Facts Rook keeps in channel Finances only.", timeout=20)
    time.sleep(0.5)
    ns_fin = current_nodes()
    texts_fin = [n["text"] for n in ns_fin if n["text"]]
    fin_mem = {
        "hasCourt": FACTS[2] in texts_fin,
        "hasFinances": FACTS[3] in texts_fin,
        "hasMain": FACTS[1] in texts_fin,
        "help": next((t for t in texts_fin if t.startswith("Facts Rook keeps in channel Finances only.")), ""),
    }
    overflow_mem_fin = layout_overflow(ns_fin)
    screenshot("memory-finances")
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.8)

    # 4. Command palette channel rows (recent first) and jump to a channel.
    launch_main()
    wait_desc("Channel: Finances.", timeout=20)
    tap_node(wait_id("paletteButton"))
    wait_text("Jump to...", timeout=20)
    wait_desc("Finances, Channels", timeout=20)
    time.sleep(0.8)
    ns_pal = current_nodes()
    pal_rows = [n for n in ns_pal if n["clickable"] and n["cls"].endswith("LinearLayout") and n["desc"] and "," in n["desc"]]
    channel_pal = [n["desc"] for n in pal_rows if n["desc"].endswith(", Channels")]
    pal_rows_sorted = sorted(pal_rows, key=lambda n: n["y1"])
    pal_check = check_rows(pal_rows_sorted, dp)
    overflow_pal = layout_overflow(ns_pal)
    screenshot("palette-channels")
    adb("shell", "input", "text", "court")
    time.sleep(0.7)
    target = wait_desc("Court case, Channels", timeout=20)
    ns_pal_court = current_nodes()
    screenshot("palette-channel-search")
    tap_node(target)
    wait_desc("Channel: Court case.", timeout=20)
    time.sleep(0.9)
    pal_btn = find_id("channelButton")["text"]
    screenshot("palette-switched-court")

    checks = {
        "seeded": seeded,
        "wmSize": "%dx%d" % (WIDTH, HEIGHT),
        "wmDensity": density_text,
        "density": density,
        "widthDp": round(WIDTH / dp, 1),
        "heightDp": round(HEIGHT / dp, 1),
        "initialChannelButton": channel_btn0,
        "channelList": {
            "visibility": vis,
            "names": row_texts,
            "about": about_texts,
            "rows": channel_check,
        },
        "overflowMain": overflow0,
        "overflowChannelList": overflow_list,
        "switchedCourtButton": court_btn,
        "memoryCourt": court_mem,
        "overflowMemoryCourt": overflow_mem_court,
        "switchedFinancesButton": fin_btn,
        "memoryFinances": fin_mem,
        "overflowMemoryFinances": overflow_mem_fin,
        "palette": {
            "channelRows": channel_pal,
            "rows": pal_check,
            "overflow": overflow_pal,
        },
        "paletteSwitchedCourtButton": pal_btn,
    }
    ok = (
        "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden." in vis
        and channel_check["count"] >= 3
        and channel_check["minHeightDp"] >= 44.0
        and not channel_check["overlap"]
        and court_btn.startswith("Court case")
        and court_mem["hasCourt"] and not court_mem["hasFinances"] and not court_mem["hasMain"]
        and "In this channel, bots see only this channel's chats" in court_mem["help"]
        and fin_btn.startswith("Finances")
        and fin_mem["hasFinances"] and not fin_mem["hasCourt"] and not fin_mem["hasMain"]
        and len(channel_pal) >= 3
        and channel_pal[0].startswith("Finances,")
        and pal_btn.startswith("Court case")
        and not overflow0 and not overflow_list and not overflow_mem_court and not overflow_mem_fin
        and not overflow_pal and not pal_check["overlap"]
        and pal_check["minHeightDp"] >= 44.0
    )
    result = {
        "ok": ok,
        "shots": SHOTS,
        "checks": checks,
        "note": "Real release APK on Android API 35 emulator at 1072x2321 density 440 (about 389.8 x 844 dp). Same Rook bot (id 1) has one fact in each channel. Channels and facts were seeded into the real SQLite DB after the app created schema 37; the UI was driven by real taps. No live provider was called.",
    }
    with open(RESULT, "w") as f:
        json.dump(result, f, indent=2)
    print("PHONE PROOF", "OK" if ok else "CHECK FAILED", json.dumps({
        "rows": channel_check["count"], "minRowDp": channel_check["minHeightDp"],
        "channelOrder": channel_pal, "court": court_mem, "finances": fin_mem,
        "overflow": [len(overflow0), len(overflow_list), len(overflow_mem_court), len(overflow_mem_fin), len(overflow_pal)],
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
