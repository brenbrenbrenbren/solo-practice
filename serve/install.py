#!/usr/bin/env python3
"""Hands the practice app from this Mac to an iPad on the same Wi-Fi.

An iPad only allows the microphone and offline use on a trusted, encrypted page. This script makes
a certificate authority that can vouch for this Mac and nothing else, then serves the app with it.
It uses only what macOS already has: Python 3 and openssl.
"""
import argparse
import functools
import http.server
import plistlib
import re
import socket
import ssl
import subprocess
import sys
import threading
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATE = Path.home() / "Library" / "Application Support" / "Solo practice"


def find_app() -> Path:
    for folder in (HERE / "app", HERE.parent / "dist"):
        if (folder / "index.html").exists():
            return folder
    sys.exit("The app files are missing. Unzip the whole download again.")


def host_name() -> str:
    try:
        name = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        name = socket.gethostname().split(".")[0]
    name = re.sub(r"[^A-Za-z0-9-]", "-", name).strip("-").lower()
    return f"{name or 'mac'}.local"


def openssl(*args) -> None:
    done = subprocess.run(["openssl", *map(str, args)], capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"openssl failed:\n{done.stderr}")


def make_authority(folder: Path, host: str) -> None:
    """The name constraint means a leaked key could still only vouch for this one Mac."""
    config = folder / "authority.cnf"
    config.write_text(
        "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n"
        f"[dn]\nCN=Solo practice on {host}\n"
        "[ext]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n"
        f"subjectKeyIdentifier=hash\nnameConstraints=critical,permitted;DNS:{host}\n"
    )
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", 3650,
            "-config", config, "-keyout", folder / "authority.key", "-out", folder / "authority.pem")
    (folder / "authority.key").chmod(0o600)
    openssl("x509", "-in", folder / "authority.pem", "-outform", "der", "-out", folder / "authority.cer")


def make_certificate(folder: Path, host: str) -> None:
    request = folder / "server.cnf"
    request.write_text(f"[req]\nprompt=no\ndistinguished_name=dn\n[dn]\nCN={host}\n")
    extensions = folder / "server.ext"
    extensions.write_text(
        "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
        f"extendedKeyUsage=serverAuth\nsubjectAltName=DNS:{host}\n"
    )
    openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-config", request,
            "-keyout", folder / "server.key", "-out", folder / "server.csr")
    (folder / "server.key").chmod(0o600)
    # Apple devices refuse certificates that last longer than 825 days.
    openssl("x509", "-req", "-sha256", "-days", 800, "-in", folder / "server.csr", "-extfile", extensions,
            "-CA", folder / "authority.pem", "-CAkey", folder / "authority.key",
            "-set_serial", uuid.uuid4().int >> 8, "-out", folder / "server.pem")


def prepare(state: Path, host: str) -> Path:
    folder = state / host
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not (folder / "authority.cer").exists():
        make_authority(folder, host)
    server = folder / "server.pem"
    month = 60 * 60 * 24 * 30
    fresh = server.exists() and subprocess.run(
        ["openssl", "x509", "-checkend", str(month), "-noout", "-in", str(server)], capture_output=True).returncode == 0
    if not fresh:
        make_certificate(folder, host)
    return folder


def profile(folder: Path, host: str) -> bytes:
    def ident(part: str) -> str:
        return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{part}.{host}")).upper()

    return plistlib.dumps({
        "PayloadType": "Configuration", "PayloadVersion": 1, "PayloadIdentifier": f"solo-practice.{host}",
        "PayloadUUID": ident("profile"), "PayloadDisplayName": "Solo practice",
        "PayloadDescription": f"Lets this iPad trust {host}, and nothing else.",
        "PayloadContent": [{
            "PayloadType": "com.apple.security.root", "PayloadVersion": 1,
            "PayloadIdentifier": f"solo-practice.{host}.authority", "PayloadUUID": ident("authority"),
            "PayloadDisplayName": f"Solo practice on {host}", "PayloadContent": (folder / "authority.cer").read_bytes(),
        }],
    })


def welcome(host: str, port: int) -> bytes:
    app = f"https://{host}:{port}/"
    return f"""<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Install Solo practice</title><style>
:root{{color-scheme:light dark}}body{{margin:0;background:light-dark(#fff,#17110f);color:light-dark(#1b1210,#f7eee6);font:19px/1.5 system-ui}}
header{{background:#c8371f;color:#fff;padding:32px max(24px,8vw)}}h1{{margin:0;font-size:38px;line-height:1.1}}
ol{{margin:0;padding:28px max(24px,8vw) 28px calc(max(24px,8vw) + 24px);max-width:900px}}li{{margin-bottom:22px;padding-left:8px}}
a.b{{display:inline-block;background:#c8371f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;margin-top:8px}}
</style><header><h1>Install Solo practice</h1></header><ol>
<li>Download the trust profile, and tap Allow.<br><a class="b" href="/solo-practice.mobileconfig">Download profile</a></li>
<li>Open the Settings app, tap <b>Profile Downloaded</b> near the top, and tap Install. The iPad says it is not verified, because your own Mac made it.</li>
<li>Still in Settings, go to <b>General, About, Certificate Trust Settings</b>, and turn on <b>Solo practice on {host}</b>.</li>
<li>Come back here and open the app.<br><a class="b" href="{app}">Open Solo practice</a></li>
<li>In Safari, tap the Share button, then <b>Add to Home Screen</b>. Open it from the Home Screen once while the Mac is still running this. After that, it works without the Mac.</li>
</ol></html>""".encode()


class App(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".woff2": "font/woff2"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *_):
        pass


class Welcome(http.server.BaseHTTPRequestHandler):
    pages: dict = {}

    def do_GET(self):
        body, kind = self.pages.get(self.path.split("?")[0], self.pages["/"])
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class Secure(http.server.ThreadingHTTPServer):
    """Shakes hands in each request's own thread, so one stalled visitor can't block the rest."""
    context: ssl.SSLContext

    def finish_request(self, request, client_address):
        request.settimeout(20)
        with self.context.wrap_socket(request, server_side=True) as secured:
            super().finish_request(secured, client_address)

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (OSError, ssl.SSLError)):
            super().handle_error(request, client_address)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--port", type=int, default=8443)
    p.add_argument("--welcome-port", type=int, default=8080)
    p.add_argument("--state", type=Path, default=STATE)
    p.add_argument("--host", default=None, help="this Mac's .local name, if it is guessed wrongly")
    a = p.parse_args()
    host = a.host or host_name()
    app = find_app()
    folder = prepare(a.state, host)

    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(folder / "server.pem", folder / "server.key")
    Welcome.pages = {
        "/": (welcome(host, a.port), "text/html; charset=utf-8"),
        "/solo-practice.mobileconfig": (profile(folder, host), "application/x-apple-aspen-config"),
    }
    try:
        secure = Secure(("", a.port), functools.partial(App, directory=str(app)))
        plain = http.server.ThreadingHTTPServer(("", a.welcome_port), Welcome)
    except OSError as e:
        sys.exit(f"Port {a.port} or {a.welcome_port} is busy ({e.strerror}). Close the other window running this, and try again.")
    secure.context = context
    threading.Thread(target=plain.serve_forever, daemon=True).start()
    print(f"\nOn your iPad, on the same Wi-Fi, open Safari and go to:\n\n    http://{host}:{a.welcome_port}\n\n"
          f"On this Mac, the app is at https://{host}:{a.port}\nLeave this window open until the iPad is done. Press Control-C to stop.\n", flush=True)
    try:
        secure.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. The app on your iPad keeps working.")


if __name__ == "__main__":
    main()
