#!/usr/bin/env python3
"""Piece 83 two-instance proof server.

One local HTTP server supplies:
  * a GitHub Contents API subset at /github (used by the real Rook sync engines
    on both the phone APK and the Electron desktop app, with real encrypted sync files);
  * local scripted model endpoints at /v1, /gemini and /nvidia (no live provider);
  * /health and /state for the proof scripts.

No new Rook server or account is involved. Production Rook still uses GitHub sync.
"""
import base64
import hashlib
import json
import re
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

LOCK = threading.RLock()
REPO_EXISTS = False
FILES = {}          # remote path -> plain stored text (the encrypted sync blob string)
EVENTS = []
MODEL_CALLS = []
CHATS = []


def now_ms():
    return int(time.time() * 1000)


def iso(at=None):
    at = now_ms() if at is None else at
    return datetime.fromtimestamp(at / 1000.0, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + ("%03dZ" % (at % 1000))


def log_event(kind, detail):
    at = now_ms()
    row = {"at": at, "iso": iso(at), "kind": kind, "detail": detail}
    with LOCK:
        EVENTS.append(row)
        if len(EVENTS) > 1200:
            del EVENTS[:200]
    sys.stdout.write("event %s %s %s\n" % (iso(at), kind, detail))
    sys.stdout.flush()
    return row


def sha_of(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def b64(text):
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def messages_user_text(req, gemini=False):
    if gemini:
        contents = req.get("contents") if isinstance(req, dict) else None
        if not isinstance(contents, list):
            return ""
        for item in reversed(contents):
            if not isinstance(item, dict) or item.get("role") not in (None, "user"):
                continue
            parts = item.get("parts") or []
            texts = [str(p.get("text") or "") for p in parts if isinstance(p, dict)]
            joined = "\n".join(texts).strip()
            if joined:
                return joined
        return ""
    msgs = req.get("messages") if isinstance(req, dict) else None
    if not isinstance(msgs, list):
        return ""
    for m in reversed(msgs):
        if not isinstance(m, dict) or m.get("role") != "user":
            continue
        c = m.get("content")
        if isinstance(c, list):
            c = "\n".join(str(x.get("text") or "") for x in c if isinstance(x, dict))
        text = str(c or "").strip()
        if text:
            return text
    return ""


def handoff_reply(user_text, channel):
    """Returns (answer_json_text, delay_ms). Only the desktop model makes the file."""
    low = user_text.lower()
    is_tool_result = "tool result" in low or "wrote handoff-proof.txt" in low
    if channel == "phone":
        if is_tool_result:
            return json.dumps({"final": "Handoff queued from the phone."}), 0
        if "handoff-proof" in low or ("laptop files" in low and "corbin laptop" in low):
            # The phone should only enqueue/sync the handoff. If the phone ever ran this job
            # itself, this reply would show on the phone card and the proof checks fail.
            return json.dumps({"final": "Handoff queued. Waiting for Corbin laptop."}), 0
        return json.dumps({"final": "Local scripted reply. Nothing left this machine."}), 0
    # Desktop / Gemini / NVIDIA scripted model.
    if is_tool_result:
        return json.dumps({"final": "Saved handoff-proof.txt on Corbin laptop."}), 7000
    if "handoff-proof" in low or ("laptop files" in low and "corbin laptop" in low):
        return json.dumps({
            "tool": "write_file",
            "args": {
                "name": "handoff-proof.txt",
                "text": "Made on the laptop by the handoff job.",
            },
            "note": "Saving the handoff note on the laptop.",
        }), 1200
    return json.dumps({"final": "Done on Corbin laptop."}), 200


class Handler(BaseHTTPRequestHandler):
    server_version = "RookProof83/1.0"

    def log_message(self, fmt, *args):
        sys.stdout.write("http " + (fmt % args) + "\n")
        sys.stdout.flush()

    def send_bytes(self, code, body, content_type="application/json"):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def send_json(self, obj, code=200):
        self.send_bytes(code, json.dumps(obj), "application/json")

    def read_json(self):
        n = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(n) if n > 0 else b""
        try:
            return json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            return {}

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path in ("/", "/health"):
            return self.send_bytes(200, "ok", "text/plain")
        if path == "/state":
            with LOCK:
                return self.send_json({
                    "ok": True,
                    "now": now_ms(),
                    "repoExists": REPO_EXISTS,
                    "files": sorted(FILES.keys()),
                    "events": list(EVENTS[-800:]),
                    "modelCalls": list(MODEL_CALLS[-200:]),
                    "chats": list(CHATS[-200:]),
                })
        if path == "/github/user":
            return self.send_json({"login": "proof-local", "id": 83, "type": "User"})
        if re.fullmatch(r"/github/repos/[^/]+/pocket-agent-sync", path):
            owner = path.split("/")[3]
            with LOCK:
                if REPO_EXISTS:
                    return self.send_json({"id": 8301, "name": "pocket-agent-sync", "full_name": owner + "/pocket-agent-sync", "private": True})
            return self.send_json({"message": "Not Found"}, 404)
        m = re.match(r"^/github/repos/[^/]+/pocket-agent-sync/contents/(.+)$", path)
        if m:
            rel = m.group(1)
            with LOCK:
                if rel not in FILES:
                    log_event("sync_get", {"path": rel, "status": 404})
                    return self.send_json({"message": "Not Found"}, 404)
                text = FILES[rel]
                sha = sha_of(text)
                log_event("sync_get", {"path": rel, "status": 200, "sha": sha[:12], "bytes": len(text)})
            return self.send_json({
                "type": "file", "encoding": "base64", "size": len(text.encode("utf-8")),
                "name": rel.split("/")[-1], "path": rel, "content": b64(text) + "\n", "sha": sha,
            })
        self.send_json({"message": "Not Found", "path": path}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/github/user/repos":
            req = self.read_json()
            with LOCK:
                global REPO_EXISTS
                REPO_EXISTS = True
                log_event("repo_create", {"name": str(req.get("name") or "pocket-agent-sync"), "private": bool(req.get("private"))})
            return self.send_json({"id": 8301, "name": "pocket-agent-sync", "full_name": "proof-local/pocket-agent-sync", "private": True}, 201)
        # Local scripted model endpoints.
        req = self.read_json()
        if "/gemini/" in path:
            user = messages_user_text(req, gemini=True)
            answer, delay = handoff_reply(user, "desktop-gemini")
            started = now_ms()
            call = {"at": started, "iso": iso(started), "channel": "desktop-gemini", "prompt": user[:220].replace("\n", " "), "delayMs": delay}
            with LOCK:
                MODEL_CALLS.append(call)
            log_event("model_call", {"channel": "desktop-gemini", "prompt": user[:120].replace("\n", " "), "delayMs": delay})
            if delay:
                time.sleep(delay / 1000.0)
            return self.send_json({"candidates": [{"content": {"role": "model", "parts": [{"text": answer}]}, "finishReason": "STOP"}]})
        if "/nvidia/" in path or path.startswith("/v1/"):
            channel = "desktop-nvidia" if "/nvidia/" in path else "phone"
            user = messages_user_text(req, gemini=False)
            answer, delay = handoff_reply(user, channel)
            started = now_ms()
            call = {"at": started, "iso": iso(started), "channel": channel, "prompt": user[:220].replace("\n", " "), "delayMs": delay}
            with LOCK:
                MODEL_CALLS.append(call)
            log_event("model_call", {"channel": channel, "prompt": user[:120].replace("\n", " "), "delayMs": delay})
            if delay:
                time.sleep(delay / 1000.0)
            if "/nvidia/" in path:
                return self.send_json({"choices": [{"delta": {"content": answer}, "finish_reason": "stop"}]})
            return self.send_json({"choices": [{"message": {"role": "assistant", "content": answer}}]})
        self.send_json({"message": "Not Found", "path": path}, 404)

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = parsed.path
        m = re.match(r"^/github/repos/[^/]+/pocket-agent-sync/contents/(.+)$", path)
        if not m:
            return self.send_json({"message": "Not Found"}, 404)
        rel = m.group(1)
        req = self.read_json()
        try:
            text = base64.b64decode(str(req.get("content") or "")).decode("utf-8")
        except Exception:
            log_event("sync_put", {"path": rel, "status": 400, "reason": "bad base64"})
            return self.send_json({"message": "Invalid base64 content"}, 400)
        with LOCK:
            old = FILES.get(rel)
            given_sha = req.get("sha")
            if old is not None:
                old_sha = sha_of(old)
                if not given_sha or str(given_sha) != old_sha:
                    log_event("sync_put", {"path": rel, "status": 409, "reason": "sha mismatch"})
                    return self.send_json({"message": "sha does not match current file (conflict)"}, 409)
            elif given_sha:
                log_event("sync_put", {"path": rel, "status": 409, "reason": "sha given for missing file"})
                return self.send_json({"message": "sha given for a file that does not exist"}, 409)
            FILES[rel] = text
            sha = sha_of(text)
            log_event("sync_put", {"path": rel, "status": 200, "sha": sha[:12], "bytes": len(text), "created": old is None})
        return self.send_json({
            "content": {"name": rel.split("/")[-1], "path": rel, "sha": sha, "size": len(text.encode("utf-8"))},
            "commit": {"sha": sha, "message": str(req.get("message") or "sync")},
        }, 201 if old is None else 200)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    srv.daemon_threads = True
    sys.stdout.write("proof83 server listening on %d\n" % port)
    sys.stdout.flush()
    srv.serve_forever()
