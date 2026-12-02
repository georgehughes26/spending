"""Run once on your own computer to connect Garmin.

Your password goes straight to Garmin and isn't saved. What's saved is a login
pass, in a table the app's public key can't read.
"""

from getpass import getpass
from pathlib import Path

from garminconnect import Garmin

from store import Store


def supabase_url():
    for line in (Path(__file__).parent.parent / ".env").read_text().splitlines():
        if line.startswith("VITE_SUPABASE_URL="):
            return line.split("=", 1)[1].strip().strip("\"'")
    raise SystemExit("VITE_SUPABASE_URL isn't in .env")


def main():
    print("Nothing shows on screen while you type or paste passwords. That's normal.\n")
    store = Store(supabase_url(), getpass("Supabase secret key: ").strip())
    user_id = store.user_id("George")  # checks the key before asking for Garmin

    garmin = Garmin(
        email=input("Garmin email: ").strip(),
        password=getpass("Garmin password: "),
        prompt_mfa=lambda: input("Code Garmin sent you: ").strip(),
    )
    garmin.login()
    if not garmin.client.di_refresh_token:
        raise SystemExit("Garmin logged in but didn't give a reusable login. Try again in an hour.")
    store.upsert("health_garmin_tokens", {"user_id": user_id, "tokens": garmin.client.dumps()}, "user_id")
    print("\nConnected. Garmin will now update by itself.")


if __name__ == "__main__":
    main()
