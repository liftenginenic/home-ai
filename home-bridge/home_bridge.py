#!/usr/bin/env python3
"""Home bridge for the always-on mini PC.

Turns the gaming PC on with Wake-on-LAN when the Home AI app asks, so the power
button works from inside the app. It speaks the same small part of the Home
Assistant API that the app uses (POST /api/services/script/turn_on with
entity_id "script.start_pc"), so moving to Home Assistant later only means
pointing Tailscale Serve at Home Assistant instead. The app needs no change.

Only Python's standard library is used. Settings come from environment variables:

  PC_MAC            the gaming PC's network card address, e.g. 2C:F0:5D:12:34:56 (required)
  HOME_KEY          a long random secret the app must send (required); paste the same
                    value into Home AI → Settings → Home server key
  BROADCAST         where to send the wake packet (default 255.255.255.255)
  ALLOWED_ORIGINS   comma-separated app addresses (default https://liftenginenic.github.io)
  PORT              local port (default 8124; Home Assistant itself uses 8123)

Expose it to your devices with:  tailscale serve --bg --https=8445 http://localhost:8124
"""
import hmac
import json
import os
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PC_MAC = os.environ.get("PC_MAC", "").strip()
BROADCAST = [b.strip() for b in os.environ.get("BROADCAST", "255.255.255.255").split(",") if b.strip()]
ALLOWED_ORIGINS = {o.strip().rstrip("/") for o in os.environ.get("ALLOWED_ORIGINS", "https://liftenginenic.github.io").split(",") if o.strip()}
PORT = int(os.environ.get("PORT", "8124"))
HOME_KEY = os.environ.get("HOME_KEY", "").strip()


def magic_packet(mac):
    digits = "".join(c for c in mac if c.isalnum())
    if len(digits) != 12:
        raise ValueError("PC_MAC must look like 2C:F0:5D:12:34:56")
    return b"\xff" * 6 + bytes.fromhex(digits) * 16


def wake_pc():
    packet = magic_packet(PC_MAC)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for _ in range(3):
            for addr in BROADCAST:
                for port in (9, 7):
                    s.sendto(packet, (addr, port))


def start_pc():
    wake_pc()


ACTIONS = {"script.start_pc": start_pc}


class Handler(BaseHTTPRequestHandler):
    server_version = "HomeBridge/1"

    def _cors(self):
        origin = (self.headers.get("Origin") or "").rstrip("/")
        if origin and origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Requested-With")
            self.send_header("Access-Control-Max-Age", "600")

    def _send(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _origin_ok(self):
        origin = (self.headers.get("Origin") or "").rstrip("/")
        return not origin or origin in ALLOWED_ORIGINS

    def _key_ok(self):
        given = (self.headers.get("Authorization") or "").encode()
        return hmac.compare_digest(given, ("Bearer " + HOME_KEY).encode())

    def do_OPTIONS(self):
        if not self._origin_ok():
            return self._send(403, {"message": "origin not allowed"})
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if not self._origin_ok():
            return self._send(403, {"message": "origin not allowed"})
        if self.path.rstrip("/") in ("/api", ""):
            if not self._key_ok():
                return self._send(401, {"message": "wrong key"})
            return self._send(200, {"message": "API running.", "bridge": True})
        self._send(404, {"message": "not found"})

    def do_POST(self):
        if not self._origin_ok():
            return self._send(403, {"message": "origin not allowed"})
        # Only a page on an allowed address can send this header from a browser.
        if self.headers.get("X-Requested-With") != "HomeAI":
            return self._send(403, {"message": "missing X-Requested-With: HomeAI"})
        if not self._key_ok():
            return self._send(401, {"message": "wrong key"})
        if self.path.rstrip("/") != "/api/services/script/turn_on":
            return self._send(404, {"message": "not found"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            entity = json.loads(self.rfile.read(min(length, 4096)) or b"{}").get("entity_id")
        except (ValueError, AttributeError):
            return self._send(400, {"message": "bad request"})
        action = ACTIONS.get(entity)
        if not action:
            return self._send(400, {"message": "unknown script " + str(entity)})
        try:
            action()
        except Exception as e:  # report the reason to the app
            return self._send(500, {"message": str(e)})
        self._send(200, [])

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))


def main():
    if not PC_MAC:
        sys.exit("Set PC_MAC to the gaming PC's network card address first.")
    if len(HOME_KEY) < 16:
        sys.exit("Set HOME_KEY to a long random secret (at least 16 characters), e.g. from: python3 -c \"import secrets; print(secrets.token_urlsafe(32))\"")
    magic_packet(PC_MAC)  # check the format at startup
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("Home bridge listening on http://127.0.0.1:%d" % PORT, flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
