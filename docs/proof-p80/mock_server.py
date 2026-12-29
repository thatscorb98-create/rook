#!/usr/bin/env python3
"""Piece 80 phone proof: scripted local model + image server. No live keys or network."""
import json
import re
import struct
import sys
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def make_png(width=640, height=360):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    rows = []
    for y in range(height):
        row = bytearray([0])
        for x in range(width):
            # Dark blue board with a soft glow and a simple white rook shape.
            r = int(10 + 16 * y / height)
            g = int(24 + 40 * y / height)
            b = int(46 + 70 * y / height)
            cx, cy = abs(x - 320), abs(y - 180)
            in_rook = (260 <= x <= 380 and 250 <= y <= 315) or (275 <= x <= 365 and 150 <= y <= 250) or (285 <= x <= 355 and 95 <= y <= 150) or (285 <= x <= 305 and 80 <= y <= 100) or (317 <= x <= 337 and 80 <= y <= 100) or (348 <= x <= 368 and 80 <= y <= 100)
            if in_rook:
                r, g, b = 235, 244, 255
            elif cx * cx // 2 + cy * cy // 2 < 3200:
                r, g, b = min(255, r + 26), min(255, g + 44), min(255, b + 70)
            row.extend((r, g, b))
        rows.append(bytes(row))
    raw = b"".join(rows)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")


PNG = make_png()


def final(text):
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": json.dumps({"final": text})}}]})


def tool(name, args, note=""):
    body = {"tool": name, "args": args}
    if note:
        body["note"] = note
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": json.dumps(body)}}]} )


def peer_result(last):
    m = re.search(r"TOOL RESULT[^\n]*:\s*\n?(.*?)(?:\n\nIf the task|$)", last, re.S | re.I)
    return m.group(1).strip() if m else ""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stdout.write("mock " + (fmt % args) + "\n")
        sys.stdout.flush()

    def do_GET(self):
        if self.path.startswith("/v1/image"):
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(PNG)))
            self.end_headers()
            self.wfile.write(PNG)
            return
        if self.path in ("/", "/health"):
            body = b"ok"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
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
        msgs = req.get("messages", [])
        user_texts = [str(m.get("content", "")) for m in msgs if m.get("role") == "user"]
        last = user_texts[-1] if user_texts else ""
        low = last.lower()
        sys.stdout.write("mock chat last=" + low[:400].replace("\n", " ") + "\n")
        sys.stdout.flush()
        joined = " ".join(user_texts).lower()
        peer_q = None
        for phrase in ("what is two doing", "what did three find", "what is scout doing"):
            if phrase in joined:
                peer_q = phrase
        calendar_q = "add standup to my calendar" in joined
        inbox_q = "check my inbox" in joined or "check my email" in joined
        if "tool result" in low and inbox_q:
            if "not signed in" in low:
                content = final("That inbox is not signed in on this phone yet. Open Options, Connectors and tap Sign in.")
            else:
                content = final("I checked that inbox.")
        elif inbox_q:
            content = tool("gmail_search", {"query": "inbox", "max": 3}, "checking your inbox")
        elif "tool result" in low and calendar_q:
            content = final("Standup is on your calendar.")
        elif calendar_q:
            content = tool("calendar_create", {"title": "Standup", "start": "2026-12-30 09:00", "end": "2026-12-30 09:30", "location": "", "description": ""}, "putting that on your calendar")
        elif "tool result" in low and peer_q:
            content = final(peer_result(last) or "I checked on the other bot.")
        elif peer_q == "what is two doing":
            content = tool("peer_bot", {"action": "read", "bot": "Two"}, "checking on Two")
        elif peer_q == "what did three find":
            content = tool("peer_bot", {"action": "read", "bot": "Three"}, "checking on Three")
        elif peer_q == "what is scout doing":
            content = tool("peer_bot", {"action": "read", "bot": "Scout"}, "checking on Scout")
        elif "tool result" in low and "peer_bot" in joined:
            content = final(peer_result(last) or "I checked on the other bot.")
        elif "tool result" in low and "morning plan" in joined:
            content = final("Your morning plan is ready. Call at 9, errand at 2, walk at 5.")
        elif "use my morning plan" in low:
            content = tool("use_skill", {"name": "Morning plan"}, "loading the morning plan")
        elif "tool result" in low and ("proof-rook" in " ".join(user_texts).lower() or "picture" in low):
            content = final("Here is the picture.")
        elif "draw a rook on a blue board" in low:
            content = tool("make_image", {"prompt": "a bold rook chess piece on a dark blue board", "name": "proof-rook"}, "drawing that for you")
        elif "hello from the phone proof" in low:
            content = final("Proof reply from the local scripted model. The chat screen works on this emulator.")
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
