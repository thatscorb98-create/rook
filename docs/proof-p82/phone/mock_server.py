#!/usr/bin/env python3
"""Piece 82 phone proof: local scripted model + two local scripted machine peers.
No live provider and no real second machine are used."""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LAPTOP_LOST = False
CHATS = []


def now_ms():
    return int(time.time() * 1000)


def peers():
    n = now_ms()
    laptop_seen = n - (10 * 60 * 1000) if LAPTOP_LOST else n - 2000
    laptop_updated = n
    return [
        {
            "id": "laptop-corbin",
            "name": "Corbin laptop",
            "platform": "desktop",
            "appVersion": "0.62.0",
            "lastSeen": laptop_seen,
            "canLong": True,
            "updatedAt": laptop_updated,
            "deleted": False,
            "nameUpdatedAt": 0,
        },
        {
            "id": "spare-tablet",
            "name": "Spare tablet",
            "platform": "phone",
            "appVersion": "1.78.0",
            "lastSeen": n - 12 * 60 * 1000,
            "canLong": False,
            "updatedAt": n,
            "deleted": False,
            "nameUpdatedAt": 0,
        },
    ]


def final(text):
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": json.dumps({"final": text})}}]})


def tool(name, args, note=""):
    body = {"tool": name, "args": args}
    if note:
        body["note"] = note
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": json.dumps(body)}}]})


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stdout.write("mock " + (fmt % args) + "\n")
        sys.stdout.flush()

    def send_json(self, obj, code=200):
        out = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def do_GET(self):
        if self.path in ("/", "/health"):
            body = b"ok"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith("/peers"):
            self.send_json({"ok": True, "now": now_ms(), "peers": peers()})
            return
        if self.path.startswith("/state"):
            self.send_json({"ok": True, "laptopLost": LAPTOP_LOST, "peers": peers(), "chats": CHATS})
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(n)
        try:
            req = json.loads(raw.decode("utf-8"))
        except Exception:
            req = {}
        if "peers/lost" in self.path:
            global LAPTOP_LOST
            LAPTOP_LOST = True
            self.send_json({"ok": True, "laptopLost": True, "peers": peers()})
            return
        msgs = req.get("messages", [])
        user_texts = [str(m.get("content", "")) for m in msgs if m.get("role") == "user"]
        last = user_texts[-1] if user_texts else ""
        low = last.lower()
        real_users = [t for t in user_texts if not t.strip().lower().startswith("tool result")]
        want = (real_users[-1] if real_users else "").lower()
        CHATS.append({"want": want[:160], "toolResult": "tool result" in low})
        sys.stdout.write("mock chat want=" + want[:120].replace("\n", " ") + "\n")
        sys.stdout.flush()
        if "which machine" in want:
            if "tool result" in low:
                content = final("This job is on This phone.")
            else:
                content = tool("which_machine", {})
        elif "weather" in want:
            content = final("It is sunny and 72 degrees in Denver.")
        else:
            content = final("Local scripted reply. Nothing left this machine.")
        out = content.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
