#!/usr/bin/env python3
"""Piece 81 phone proof: local scripted model + local draft-send server. No live keys or network."""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SENDS = []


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
        if self.path.startswith("/state"):
            self.send_json({"ok": True, "sends": SENDS})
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
        if "draft-send" in self.path:
            SENDS.append(req)
            sys.stdout.write("mock draft-send kind=" + str(req.get("kind")) + " target=" + str(req.get("target")) + "\n")
            sys.stdout.flush()
            self.send_json({"ok": True, "line": "Sent"})
            return
        msgs = req.get("messages", [])
        user_texts = [str(m.get("content", "")) for m in msgs if m.get("role") == "user"]
        last = user_texts[-1] if user_texts else ""
        low = last.lower()
        real_users = [t for t in user_texts if not t.strip().lower().startswith("tool result")]
        want = (real_users[-1] if real_users else "").lower()
        sys.stdout.write("mock chat last=" + low[:200].replace("\n", " ") + " want=" + want[:120].replace("\n", " ") + "\n")
        sys.stdout.flush()
        tool_result = "tool result" in low
        email_q = "draft an email to michael" in want
        slack_q = "send a slack message to general" in want
        calendar_q = "add standup to my calendar" in want
        if email_q:
            if tool_result:
                content = final("The email draft card is waiting for your tap. Nothing was sent yet.")
            else:
                content = tool(
                    "gmail_send",
                    {
                        "to": "michael@mareinandbradley.com",
                        "subject": "Saturday plan",
                        "body": "Hi Michael,\nHere is the plan for Saturday.\nCorbin",
                    },
                    "writing the email draft",
                )
        elif slack_q:
            if tool_result:
                content = final("The Slack draft card is waiting for your tap. Nothing was sent yet.")
            else:
                content = tool(
                    "slack_send",
                    {"channel": "general", "text": "The bike shop list is ready for Saturday."},
                    "writing the Slack message draft",
                )
        elif calendar_q:
            if tool_result:
                content = final("The calendar draft card is waiting for your tap. Nothing was sent yet.")
            else:
                content = tool(
                    "calendar_create",
                    {
                        "title": "Standup",
                        "start": "2026-12-30 09:00",
                        "end": "2026-12-30 09:30",
                        "location": "",
                        "description": "Daily standup with the team",
                    },
                    "writing the calendar draft",
                )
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
