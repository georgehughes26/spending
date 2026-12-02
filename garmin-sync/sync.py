"""Copies Garmin sleep, heart rate, HRV, workouts and gym sets into the app.

Run every 30 minutes by .github/workflows/garmin-sync.yml. Needs login.py to
have been run once. Prints counts only, never health numbers.
"""

import os
import sys
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from store import Store

HEALTH_DAYS = 3      # re-read recent days, since Garmin updates them late
WORKOUT_DAYS = 7     # long enough to pick up edits made in Garmin Connect
FIRST_RUN_DAYS = 45


def today():
    return datetime.now(ZoneInfo("Europe/London")).date()


def positive(value):
    return value if isinstance(value, (int, float)) and value > 0 else None


def health_row(garmin, day):
    """One day's numbers, leaving out anything Garmin doesn't have."""
    d = day.isoformat()
    row = {}

    sleep = garmin.get_sleep_data(d) or {}
    dto = sleep.get("dailySleepDTO") or {}
    row["sleep_score"] = positive(((dto.get("sleepScores") or {}).get("overall") or {}).get("value"))
    seconds = positive(dto.get("sleepTimeSeconds"))
    row["sleep_hours"] = round(seconds / 3600, 2) if seconds else None

    hrv = garmin.get_hrv_data(d) or {}
    row["hrv_ms"] = positive((hrv.get("hrvSummary") or {}).get("lastNightAvg")) or positive(sleep.get("avgOvernightHrv"))

    summary = garmin.get_user_summary(d) or {}
    row["rhr"] = positive(summary.get("restingHeartRate")) or positive(sleep.get("restingHeartRate"))
    row["steps"] = positive(summary.get("totalSteps"))

    return {k: v for k, v in row.items() if v is not None}


def workout_row(a):
    start = a.get("startTimeLocal") or ""
    return {
        "activity_id": a["activityId"],
        "date": start[:10],
        "start_time": start[11:16],
        "type": (a.get("activityType") or {}).get("typeKey"),
        "name": a.get("activityName"),
        "duration_s": positive(a.get("duration")),
        "distance_m": positive(a.get("distance")),
        "avg_hr": positive(a.get("averageHR")),
        "max_hr": positive(a.get("maxHR")),
        "calories": positive(a.get("calories")),
    }


def lift_sets(exercise_sets):
    """Groups a gym session's sets by exercise: {"LAT_PULLDOWN": [{kg, reps}]}.

    Rest, sets with no reps, and sets the watch couldn't name are left out.
    Garmin stores weight in grams, and 0 or less means bodyweight.
    """
    grouped = {}
    for s in exercise_sets or []:
        if s.get("setType") != "ACTIVE" or not positive(s.get("repetitionCount")):
            continue
        guesses = [e for e in s.get("exercises") or [] if e.get("category") not in (None, "UNKNOWN")]
        if not guesses:
            continue
        best = max(guesses, key=lambda e: e.get("probability") or 0)
        key = best.get("name") or best["category"]
        grams = positive(s.get("weight"))
        grouped.setdefault(key, []).append(
            {"kg": round(grams / 1000, 3) if grams else None, "reps": int(s["repetitionCount"])}
        )
    return grouped


def sync(garmin, store, user_id, run_date):
    for back in range(HEALTH_DAYS):
        day = run_date - timedelta(days=back)
        row = health_row(garmin, day)
        if row:
            store.upsert("health_days", {"user_id": user_id, "date": day.isoformat(), **row}, "user_id,date")

    settings = store.get("health_settings", select="lifts_from", user_id=f"eq.{user_id}")
    lifts_from = date.fromisoformat(settings[0]["lifts_from"]) if settings else run_date
    seen = store.get("health_workouts", select="activity_id", user_id=f"eq.{user_id}", limit="1")
    start = run_date - timedelta(days=WORKOUT_DAYS if seen else FIRST_RUN_DAYS)

    activities = garmin.get_activities_by_date(start.isoformat(), run_date.isoformat()) or []
    lifts = 0
    for a in activities:
        row = workout_row(a)
        if not row["date"]:
            continue
        store.upsert("health_workouts", {"user_id": user_id, **row}, "activity_id")
        if row["type"] != "strength_training" or date.fromisoformat(row["date"]) < lifts_from:
            continue
        sets = lift_sets((garmin.get_activity_exercise_sets(row["activity_id"]) or {}).get("exerciseSets"))
        if not sets:
            continue
        for key, values in sets.items():
            store.upsert(
                "health_lifts",
                {"user_id": user_id, "date": row["date"], "activity_id": row["activity_id"], "garmin_key": key, "sets": values},
                "activity_id,garmin_key",
            )
            lifts += 1
        # An exercise renamed in Garmin Connect leaves its old name behind.
        names = ",".join(f'"{k}"' for k in sets)
        store.delete("health_lifts", activity_id=f"eq.{row['activity_id']}", garmin_key=f"not.in.({names})")
    return len(activities), lifts


def main():
    from garminconnect import Garmin, GarminConnectAuthenticationError

    store = Store(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
    user_id = store.user_id(os.environ.get("APP_USER", "George"))

    def report(ok, error=None):
        row = {"user_id": user_id, "garmin_error": error}
        if ok:
            row["garmin_ok_at"] = datetime.now(timezone.utc).isoformat()
        store.upsert("health_sync", row, "user_id")

    saved = store.get("health_garmin_tokens", select="tokens", user_id=f"eq.{user_id}")
    if not saved:
        report(False, "Not connected yet. Run the Garmin login step once.")
        sys.exit("No saved Garmin login. Run login.py once.")

    garmin = Garmin()

    def keep_login():
        # Garmin swaps the login for a new one now and then. Losing the new
        # one would mean logging in again.
        tokens = garmin.client.dumps()
        if garmin.client.di_refresh_token and tokens != saved[0]["tokens"]:
            store.upsert(
                "health_garmin_tokens",
                {"user_id": user_id, "tokens": tokens, "updated_at": datetime.now(timezone.utc).isoformat()},
                "user_id",
            )
            saved[0]["tokens"] = tokens

    try:
        try:
            garmin.login(saved[0]["tokens"])
            keep_login()
            workouts, lifts = sync(garmin, store, user_id, today())
        finally:
            keep_login()
    except GarminConnectAuthenticationError:
        report(False, "Couldn't log in to Garmin. If this is still here tomorrow, do the Garmin login step again.")
        sys.exit("Garmin rejected the saved login. Run login.py again.")
    except Exception as err:
        report(False, "The last Garmin update failed. It will try again soon.")
        sys.exit(f"Sync failed: {type(err).__name__}")
    report(True)
    print(f"Done: {workouts} workouts and {lifts} exercises checked.")


if __name__ == "__main__":
    main()
