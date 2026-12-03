# Setting up the Health tab

Do these in order. It takes about 30 minutes, and you only do it once.

## 1. Set up the database

In Supabase, open **SQL Editor** and run these three files, one after the other:

1. `supabase/migration_health.sql`
2. `supabase/private/health_history.sql` (your history up to 1 Dec)
3. `supabase/migration_health_garmin_extra.sql` (more Garmin numbers)

The second file stays on your Mac. It's never sent to GitHub.

## 2. Connect Garmin

Get your secret key: Supabase → **Project Settings → API Keys → Secret keys**.
Don't share it or put it in `.env`. It can read and change everything.

In Terminal, from this folder, run these one at a time:

```
python3 -m venv garmin-sync/.venv
garmin-sync/.venv/bin/pip install -r garmin-sync/requirements.txt
garmin-sync/.venv/bin/python garmin-sync/login.py
```

It asks for the secret key, then your Garmin email and password. Nothing shows
while you type the key and password. If Garmin sends you a code, it asks for that too.

If Garmin says there were too many tries, wait an hour before trying again.

## 3. Make Garmin update by itself

On GitHub, open this repo's **Settings → Secrets and variables → Actions**.
Add two repository secrets:

| Name | Value |
|---|---|
| `SUPABASE_URL` | the `VITE_SUPABASE_URL` value from `.env` |
| `SUPABASE_SECRET_KEY` | the secret key from step 2 |

Commit and push this code to `main`. Then go to **Actions → Garmin sync → Run
workflow**. After a green tick, it runs every 30 minutes from about 5am to midnight.
Your watch has to sync to your phone first.

## 4. Connect MyFitnessPal (iPhone)

1. On your Mac, run `python3 mfp-shortcut/build.py`. In Supabase, open **SQL Editor**
   and run `supabase/private/lockdown.sql`, which it makes. (Needs your login to exist
   first: **Authentication → Users → Add user**.)
   Then run `supabase/migration_health_macros.sql`.
2. AirDrop `supabase/private/Send MFP.shortcut` to your iPhone. Don't share this file:
   it holds the code that lets it send.
3. On your iPhone, tap **Add Shortcut**.
4. Open **Send MFP**, press play, and allow everything it asks.
5. Check the Health tab says **MyFitnessPal: updated just now**.

To make it automatic: Shortcuts → **Automation → + → App → MyFitnessPal → Is
Closed → Run Immediately → Send MFP**.

If it says no samples were found, that part had nothing to send. Anything before it
was still sent.

## 5. Log your lifts on your watch

In a Strength activity, after each set, check the exercise, reps and weight. For
dumbbells, enter the weight of **one** dumbbell.

If the app doesn't recognise an exercise, the Lifts card asks which one it is, once.
If the watch gets something wrong, fix it in Garmin Connect within a week and the
app picks it up.
