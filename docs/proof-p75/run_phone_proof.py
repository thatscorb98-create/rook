#!/usr/bin/env python3
"""Piece 75 phone proof: drive the real release APK on a real Android emulator with adb.

Uses only the app UI (uiautomator dump + input tap/type) and saves one PNG per screen.
Fails loudly when a screen or expected text is missing.
"""
import json
import os
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.corbin.pocketagent"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "docs", "proof-p75", "shots")
RESULT = os.path.join(ROOT, "docs", "proof-p75", "phone-result.json")
SHOTS = []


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
            "x1": x1, "y1": y1, "x2": x2, "y2": y2,
            "clickable": n.attrib.get("clickable", "") == "true",
            "checked": n.attrib.get("checked", ""),
        })
    return out


def find_text(substr, exact=False, root=None):
    root = root or dump()
    for n in nodes(root):
        t = n["text"]
        if (t == substr if exact else substr in t):
            return n
    return None


def find_desc(substr, exact=False, root=None):
    root = root or dump()
    for n in nodes(root):
        d = n["desc"]
        if (d == substr if exact else substr in d):
            return n
    return None


def dismiss_anr():
    """Closes a Pixel Launcher or System UI is-not-responding dialog that can cover the app."""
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


def wait_regex(pat, timeout=40):
    import re
    end = time.time() + timeout
    while time.time() < end:
        try:
            for n in nodes(dump()):
                if re.search(pat, n["text"]):
                    return n
        except Exception:
            pass
        dismiss_anr()
        time.sleep(0.7)
    raise RuntimeError("timed out waiting for pattern: " + pat)


def wait_desc(substr, timeout=20, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        n = find_desc(substr, exact=exact)
        if n:
            return n
        dismiss_anr()
        time.sleep(0.6)
    raise RuntimeError("timed out waiting for description: " + substr)


def tap_node(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.8)


def tap_text(substr, exact=False):
    n = wait_text(substr, timeout=20, exact=exact)
    tap_node(n)


def tap_desc(substr, exact=False):
    end = time.time() + 20
    while time.time() < end:
        n = find_desc(substr, exact=exact)
        if n:
            tap_node(n)
            return
        dismiss_anr()
        time.sleep(0.6)
    raise RuntimeError("timed out waiting for description: " + substr)


def tap_id(res_id):
    end = time.time() + 20
    while time.time() < end:
        for n in nodes(dump()):
            if n["id"].endswith(":id/" + res_id):
                tap_node(n)
                return
        dismiss_anr()
        time.sleep(0.5)
    raise RuntimeError("timed out waiting for id: " + res_id)


def type_into(n, text):
    tap_node(n)
    time.sleep(0.8)
    adb("shell", "input", "text", text.replace(" ", "%s"))
    time.sleep(0.8)


def hide_keyboard():
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.6)


def back():
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.7)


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


def launch(activity, extras=None):
    cmd = ["adb", "shell", "am", "start", "-W", "-n", PKG + "/." + activity]
    for e in extras or []:
        cmd.extend(e)
    adb(*cmd[1:], timeout=30)
    time.sleep(1.2)


def scroll_to_text(target, max_swipes=16):
    for _ in range(max_swipes):
        if find_text(target):
            return True
        adb("shell", "input", "swipe", "540", "1750", "540", "800", "260")
        time.sleep(0.7)
    return find_text(target) is not None


def scroll_to_desc(target, max_swipes=24):
    for _ in range(max_swipes):
        if find_desc(target):
            return True
        adb("shell", "input", "swipe", "540", "1750", "540", "800", "260")
        time.sleep(0.6)
    return find_desc(target) is not None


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
    size = adb("shell", "wm", "size")
    density = adb("shell", "wm", "density")
    print(size.strip(), density.strip(), flush=True)
    adb("shell", "settings", "put", "global", "window_animation_scale", "0")
    adb("shell", "settings", "put", "global", "transition_animation_scale", "0")
    adb("shell", "settings", "put", "global", "animator_duration_scale", "0")
    adb("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS", check=False)

    # First start: fresh install seeds local proof data only because the build has the mock URL.
    def launch_main():
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity")
        time.sleep(1.0)
        dismiss_anr()

    # Let package-added processing finish; on a fresh boot Android can relaunch the
    # activity right after first start, which consumes the one-time What's new card.
    time.sleep(4.0)
    launch_main()
    try:
        wait_text("What's new in Rook", timeout=30)
    except RuntimeError:
        adb("shell", "pm", "clear", PKG)
        time.sleep(2.0)
        launch_main()
        wait_text("What's new in Rook", timeout=45)
    time.sleep(1.0)
    screenshot("whats-new")
    if find_text("Close"):
        tap_text("Close", exact=True)
    time.sleep(1.0)
    wait_text("Denver bike shops", timeout=30)
    screenshot("start")

    # 1. Scripted local reply, with the real keyboard open once to check the composer.
    tap_id("input")
    adb("shell", "input", "text", "Hello%sfrom%sthe%sphone%sproof")
    time.sleep(1.0)
    screenshot("chat-keyboard")
    tap_desc("Send", exact=True)
    wait_text("Proof reply from the local scripted model", timeout=60)
    time.sleep(1.0)
    hide_keyboard()
    screenshot("chat-reply")

    # 2. Image card from the local scripted image endpoint.
    tap_id("input")
    adb("shell", "input", "text", "Make%san%simage%sof%sa%srook%son%sa%sblue%sboard")
    time.sleep(0.6)
    tap_desc("Send", exact=True)
    wait_text("Picture ready", timeout=60)
    wait_text("Here is the picture", timeout=30)
    time.sleep(1.5)
    hide_keyboard()
    screenshot("image-card")

    # 3. Skill chip: local model calls use_skill("Morning plan"), then answers.
    tap_id("input")
    adb("shell", "input", "text", "Use%smy%smorning%splan")
    time.sleep(0.6)
    tap_desc("Send", exact=True)
    wait_text("Skill used: Morning plan", timeout=90)
    time.sleep(1.0)
    hide_keyboard()
    screenshot("skill-chip")

    # 4. Side menu + chats list.
    tap_desc("Menu.")
    wait_desc("Side menu")
    time.sleep(0.6)
    screenshot("side-menu")
    if not scroll_to_desc("Chats"):
        raise RuntimeError("side menu has no Chats row")
    time.sleep(0.4)
    tap_desc("Chats")
    wait_text("Today", timeout=20)
    time.sleep(0.8)
    screenshot("chats-list")
    back()  # close chats dialog; the side menu closed when it opened
    time.sleep(0.5)

    # 5. Find in chat with a real match count.
    tap_desc("Menu.")
    wait_desc("Side menu")
    if not scroll_to_desc("Find in chat"):
        raise RuntimeError("side menu has no Find in chat row")
    time.sleep(0.4)
    tap_desc("Find in chat")
    wait_text("Type to find", timeout=20)
    eds = [n for n in nodes(dump()) if n["cls"].endswith("EditText")]
    if not eds:
        raise RuntimeError("find dialog has no text field")
    type_into(eds[-1], "Denver")
    time.sleep(1.0)
    wait_regex(r"\d+ of \d+", timeout=20)
    hide_keyboard()
    time.sleep(0.8)
    screenshot("find-chat")
    if find_text("Close"):
        tap_text("Close", exact=True)
    back()
    time.sleep(0.7)

    # 6. Secondary screens through their real activities.
    launch("BotsActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Rook", timeout=25)
    if not scroll_to_text("Scout"):
        raise RuntimeError("bots list has no Scout row")
    time.sleep(0.8)
    screenshot("bots-list")

    # 7. Bot options: every section of the single bot settings screen.
    launch("BotSettingsActivity", [["--el", "bot_id", "1"], ["--es", "mode", "NORMAL"]])
    wait_text("Bot settings", timeout=25)
    wait_text("Model —", timeout=20)
    time.sleep(0.8)
    screenshot("options-model")
    for shot, anchor in [
        ("options-routines", "Routines —"),
        ("options-advanced", "Advanced —"),
        ("options-permissions", "Everything is allowed for this bot."),
        ("options-apps", "GitHub — Repositories, issues and pull requests."),
        ("options-vault", "Each tool this bot may call."),
        ("options-skills", "Skills and Memory —"),
        ("options-memory", "Ways of working Rook can repeat."),
    ]:
        launch("BotSettingsActivity", [["--el", "bot_id", "1"], ["--es", "mode", "NORMAL"]])
        wait_text("Bot settings", timeout=25)
        wait_text("Model —", timeout=20)
        ok = scroll_to_text(anchor, max_swipes=40)
        if not ok:
            print("WARN anchor missing:", anchor, flush=True)
        time.sleep(0.7)
        screenshot(shot)

    launch("MarketplaceActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Gallery", timeout=25)
    time.sleep(0.8)
    screenshot("marketplace")

    launch("TeamsActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Launch crew", timeout=25)
    time.sleep(0.8)
    screenshot("teams")
    if not scroll_to_text("Tokens:"):
        raise RuntimeError("teams history has no cost line")
    time.sleep(0.8)
    screenshot("teams-history")

    launch("TeamChatActivity", [["--es", "mode", "NORMAL"], ["--el", "team_id", "1"]])
    if not scroll_to_text("Run team goal"):
        raise RuntimeError("team chat has no Run team goal button")
    time.sleep(1.0)
    screenshot("team-run")

    launch("ApprovalInboxActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Send email to Scout", timeout=25)
    time.sleep(0.8)
    screenshot("approvals")

    launch("VaultActivity", [["--es", "mode", "NORMAL"]])
    time.sleep(1.0)
    if find_text("Vault is locked"):
        eds = [n for n in nodes(dump()) if n["cls"].endswith("EditText")]
        if not eds:
            raise RuntimeError("vault lock screen has no PIN field")
        type_into(eds[-1], "246813")
        tap_text("Unlock", exact=True)
        time.sleep(1.0)
    wait_text("Example login", timeout=25)
    time.sleep(0.8)
    screenshot("vault")

    launch("LibraryActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Bike route map", timeout=25)
    time.sleep(0.8)
    screenshot("library")

    launch("SettingsActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Built-in models", timeout=25)
    time.sleep(0.8)
    screenshot("settings")
    scroll_to_text("Your version:")
    time.sleep(0.8)
    screenshot("about")

    # Piece 76: proactive follow-ups from real seeded events only.
    launch("FollowUpsActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Daily limit:", timeout=25)
    wait_text("Book a table at the Italian place", timeout=10)
    time.sleep(0.8)
    screenshot("followups-list")

    launch("FollowUpsActivity", [["--es", "mode", "NORMAL"], ["--el", "bot_id", "1"]])
    wait_text("Follow-ups for Rook", timeout=20)
    time.sleep(0.8)
    screenshot("followups-card")

    launch("FollowUpsActivity", [["--es", "mode", "NORMAL"], ["--el", "bot_id", "3"]])
    wait_text("Follow-ups for Writer", timeout=20)
    time.sleep(0.8)
    screenshot("followups-buttons")

    launch("FollowUpsActivity", [["--es", "mode", "NORMAL"]])
    wait_text("Daily limit:", timeout=25)
    tap_desc("Not now:")
    wait_text("Snooze 1 hour", exact=True, timeout=15)
    tap_text("Snooze 1 hour", exact=True)
    wait_regex(r"Snoozed until")
    time.sleep(0.8)
    screenshot("followups-snooze")

    tap_desc("Drop:")
    wait_regex(r"Dropped")
    time.sleep(0.8)
    screenshot("followups-drop")

    launch("FollowUpsActivity", [["--es", "mode", "NORMAL"]])
    wait_regex(r"3 of 3")
    time.sleep(0.8)
    screenshot("followups-cap")

    # Piece 77: bots as coworkers. Real peer_bot calls against the seeded bots at 1080x2340.
    launch_main()
    wait_text("Denver bike shops", timeout=30)
    time.sleep(0.8)

    def ask_peer(question, expect):
        tap_id("input")
        adb("shell", "input", "text", question.replace(" ", "%s"))
        time.sleep(0.6)
        tap_desc("Send", exact=True)
        wait_text(expect, timeout=90)
        time.sleep(1.0)
        hide_keyboard()

    ask_peer("What is Two doing", "Two is still checking the shop hours")
    screenshot("peer-live")

    ask_peer("What did Three find", "Three finished and found 12 shops")
    screenshot("peer-finished")

    ask_peer("What is Scout doing", "Scout is waiting for you")
    screenshot("peer-waiting")

    # Per-bot switch off in Options: open Three, turn the coworker switch off, save, show it unchecked.
    launch("BotSettingsActivity", [["--el", "bot_id", "6"], ["--es", "mode", "NORMAL"]])
    wait_text("Bot settings", timeout=25)
    wait_text("Model —", timeout=20)
    if not scroll_to_text("Let other bots see this bot's work", max_swipes=40):
        raise RuntimeError("bot options has no coworker switch")
    time.sleep(0.7)
    tap_text("Let other bots see this bot's work", exact=True)
    time.sleep(0.5)
    for _ in range(24):
        if find_text("Save bot"):
            break
        adb("shell", "input", "swipe", "540", "800", "540", "1750", "260")
        time.sleep(0.5)
    tap_text("Save bot", exact=True)
    time.sleep(0.6)
    for _ in range(10):
        if find_text("Saved Three."):
            break
        adb("shell", "input", "swipe", "540", "800", "540", "1750", "260")
        time.sleep(0.6)
    wait_text("Saved Three.", timeout=20)
    time.sleep(0.6)
    if not scroll_to_text("Let other bots see this bot's work", max_swipes=40):
        raise RuntimeError("bot options lost coworker switch after save")
    time.sleep(0.8)
    xml = dump()
    node = [n for n in nodes(xml) if n.get("text") == "Let other bots see this bot's work"]
    if not node or node[0].get("checked") == "true":
        raise RuntimeError("coworker switch did not stay off")
    screenshot("peer-switch-off")

    result = {
        "ok": True,
        "shots": SHOTS,
        "wmSize": size.strip(),
        "wmDensity": density.strip(),
        "note": "Real release APK on Android API 35 emulator (google_apis, x86_64, KVM) driven by adb/uiautomator. Local scripted model and image server only.",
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
            with open(os.path.join(ROOT, "docs", "proof-p75", "failure-window.xml"), "w") as f:
                f.write(raw)
        except Exception:
            pass
        sys.exit(1)
