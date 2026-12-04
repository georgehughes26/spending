"""Run once on your Mac to connect Monzo:

  garmin-sync/.venv/bin/python money-sync/monzo_login.py

It opens Monzo's own login in your browser, then asks you to approve in the
Monzo app. Then it fetches your payments back to the date you choose. Monzo
only allows that for 5 minutes after you approve, so it does it straight away.
After that, the 30-minute sync keeps it up to date by itself.
"""

import secrets
import sys
import threading
import time
import webbrowser
from datetime import date
from getpass import getpass
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

import requests

sys.path.insert(0, str(Path(__file__).parent.parent / "garmin-sync"))
from store import Store  # noqa: E402

import money  # noqa: E402
import monzo as monzo_api  # noqa: E402
from monzo import Monzo  # noqa: E402

PORT = 8765
REDIRECT = f"http://localhost:{PORT}/monzo"


def supabase_url():
    for line in (Path(__file__).parent.parent / ".env").read_text().splitlines():
        if line.startswith("VITE_SUPABASE_URL="):
            return line.split("=", 1)[1].strip().strip("\"'")
    raise SystemExit("VITE_SUPABASE_URL isn't in .env")


def wait_for_code(state):
    """A tiny web page on your Mac that Monzo sends you back to."""
    got = {}

    class Back(BaseHTTPRequestHandler):
        def do_GET(self):
            q = parse_qs(urlparse(self.path).query)
            ok = urlparse(self.path).path == "/monzo" and q.get("state") == [state] and "code" in q
            if ok:
                got["code"] = q["code"][0]
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(("Done. Go back to the Terminal." if ok else "That didn't work. Try again.").encode())

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", PORT), Back)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for _ in range(600):
            if "code" in got:
                return got["code"]
            time.sleep(0.5)
    finally:
        server.shutdown()
    raise SystemExit("Didn't hear back from Monzo within 5 minutes. Run this again.")


def ask_since():
    first = date.today().replace(day=1)
    default = (first.replace(year=first.year - 1, month=12) if first.month == 1 else first.replace(month=first.month - 1)).isoformat()
    answer = input(f"Fetch payments from which date? (YYYY-MM-DD, Enter for {default}): ").strip() or default
    date.fromisoformat(answer)
    return answer + "T00:00:00Z"


def main():
    print("Nothing shows on screen while you type or paste secrets. That's normal.\n")
    store = Store(supabase_url(), getpass("Supabase secret key: ").strip())
    user_id = store.user_id("George")
    client_id = input("Monzo client ID: ").strip()
    client_secret = getpass("Monzo client secret: ").strip()
    since = ask_since()

    state = secrets.token_urlsafe(24)
    url = "https://auth.monzo.com/?" + urlencode({"client_id": client_id, "redirect_uri": REDIRECT, "response_type": "code", "state": state})
    print("\nOpening Monzo in your browser. Enter your email, then tap the link Monzo emails you.")
    print(f"If nothing opens, go to:\n{url}\n")
    webbrowser.open(url)
    code = wait_for_code(state)

    r = requests.post(f"{monzo_api.API}/oauth2/token", timeout=30, data={
        "grant_type": "authorization_code", "client_id": client_id, "client_secret": client_secret,
        "redirect_uri": REDIRECT, "code": code,
    })
    if not r.ok:
        raise SystemExit(f"Monzo said {r.status_code}. Check the client ID and secret, and that the redirect URL is {REDIRECT}.")
    if "refresh_token" not in r.json():
        raise SystemExit("Monzo didn't give a reusable login. Make the client Confidential, then try again.")

    monzo = Monzo(store, user_id, client_id, client_secret, answer=r.json())

    print("\nNow open the Monzo app on your phone and approve access.")
    print("There may be no notification: the request usually shows when you open the app, on the home screen.")
    print("Waiting up to 5 minutes. Leave this window open.")
    for n in range(150):
        try:
            monzo.accounts()
            break
        except PermissionError:
            if n and n % 15 == 0:
                print(f"Still waiting for you to approve in the Monzo app ({n * 2 // 60} min {n * 2 % 60} s so far)…")
            time.sleep(2)
    else:
        raise SystemExit("Not approved in the Monzo app within 5 minutes. Run this again.")

    print("Approved. Fetching your payments…")
    added = money.sync_monzo(monzo, store, user_id, since)
    money.status(store, user_id, monzo_ok_at=money.now(), monzo_error=None)
    print(f"\nConnected. {added} payments added to sort. Monzo will now update by itself.")


if __name__ == "__main__":
    main()
