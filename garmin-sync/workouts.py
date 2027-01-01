"""Makes the gym workouts from the app in Garmin Connect and sends them to the watch.

Run by hand: GitHub, Actions, Garmin workouts, Run workflow. Running it again
updates the same workouts with the latest exercises, sets and reps. Weights are
left for you to put in on the watch. It only ever changes workouts it made
itself, which carry MARKER in their notes.

With a running plan week typed in (RUN_WEEK, 0 to 12), it makes that week's runs
instead (runs.py), puts each on the Garmin calendar on its day, the next one from
today, and sends them to the watch.
"""

import os
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

import runs
from session import NotConnected, garmin_session
from store import Store

MARKER = runs.MARKER
SESSIONS = ["Push", "Pull", "Legs", "Upper"]
SPORT = {"sportTypeId": 5, "sportTypeKey": "strength_training", "displayOrder": 5}
NO_TARGET = {"workoutTargetTypeId": 1, "workoutTargetTypeKey": "no.target", "displayOrder": 1}
LAP_BUTTON = {"conditionTypeId": 1, "conditionTypeKey": "lap.button", "displayOrder": 1, "displayable": True}
REPS = {"conditionTypeId": 10, "conditionTypeKey": "reps", "displayOrder": 10, "displayable": True}
ITERATIONS = {"conditionTypeId": 7, "conditionTypeKey": "iterations", "displayOrder": 7, "displayable": False}


def category_of(key):
    """Garmin's group for an exercise name. Some names are also listed under
    banded or suspension work, which isn't what's meant here."""
    from garminconnect.exercises import EXERCISES

    groups = [e["category"] for e in EXERCISES if e["exercise"] == key]
    normal = [g for g in groups if g not in ("BANDED_EXERCISES", "SUSPENSION")]
    return (normal or groups or [None])[0]


def set_group(exercise, order):
    """One exercise: its sets, each followed by a rest that ends when you press lap."""
    key = exercise["garmin_keys"][0]
    amrap = exercise["target_reps"] == 0
    work = {
        "type": "ExecutableStepDTO",
        "stepOrder": order + 1,
        "stepType": {"stepTypeId": 3, "stepTypeKey": "interval", "displayOrder": 3},
        "endCondition": LAP_BUTTON if amrap else REPS,
        "targetType": NO_TARGET,
        "category": category_of(key),
        "exerciseName": key,
    }
    if not amrap:
        work["endConditionValue"] = float(exercise["target_reps"])
    rest = {
        "type": "ExecutableStepDTO",
        "stepOrder": order + 2,
        "stepType": {"stepTypeId": 5, "stepTypeKey": "rest", "displayOrder": 5},
        "endCondition": LAP_BUTTON,
        "targetType": NO_TARGET,
    }
    return {
        "type": "RepeatGroupDTO",
        "stepOrder": order,
        "stepType": {"stepTypeId": 6, "stepTypeKey": "repeat", "displayOrder": 6},
        "numberOfIterations": exercise["target_sets"],
        "workoutSteps": [work, rest],
        "endCondition": ITERATIONS,
        "endConditionValue": float(exercise["target_sets"]),
        "smartRepeat": False,
    }


def build(name, exercises):
    steps = [set_group(e, 1 + 3 * i) for i, e in enumerate(exercises)]
    return {
        "workoutName": name,
        "description": MARKER,
        "sportType": SPORT,
        "estimatedDurationInSecs": 0,
        "author": {},
        "workoutSegments": [{"segmentOrder": 1, "sportType": SPORT, "workoutSteps": steps}],
    }


def mine_by_name(garmin, names=SESSIONS):
    """Workouts this script made before, checked one by one so the user's own
    workouts are never touched."""
    found, start = {}, 0
    while True:
        page = garmin.get_workouts(start, 100) or []
        for w in page:
            if w.get("workoutName") in names and w["workoutName"] not in found:
                full = garmin.get_workout_by_id(w["workoutId"]) or {}
                if (full.get("description") or "").startswith(MARKER):
                    found[w["workoutName"]] = w["workoutId"]
        if len(page) < 100:
            return found
        start += 100


def make_workouts(garmin, store, user_id):
    exercises = store.get("health_exercises", select="*", user_id=f"eq.{user_id}", order="sort_order")
    before = mine_by_name(garmin)
    made = {}
    for name in SESSIONS:
        rows, skipped = [], []
        for e in exercises:
            if e["session"] == name:
                known = bool(e["garmin_keys"]) and category_of(e["garmin_keys"][0])
                (rows if known else skipped).append(e)
        for e in skipped:
            print(f"{name}: left out {e['name']}, Garmin has no match for it.")
        if not rows:
            continue
        workout = build(name, rows)
        if name in before:
            # Garmin replaces the whole workout, so keep its own details.
            garmin.update_workout(before[name], {**garmin.get_workout_by_id(before[name]), **workout})
            made[name] = before[name]
            print(f"{name}: updated, {len(rows)} exercises.")
        else:
            made[name] = garmin.upload_workout(workout)["workoutId"]
            print(f"{name}: made, {len(rows)} exercises.")
    return made


def make_runs(garmin, week, today):
    """The running plan week's runs: made (or updated), and each on the calendar on its day."""
    planned = runs.week_runs(runs.load_plan(), week)
    before = mine_by_name(garmin, {w["workoutName"] for w, _ in planned})
    made = {}
    for workout, days in planned:
        name = workout["workoutName"]
        if name in before:
            garmin.update_workout(before[name], {**garmin.get_workout_by_id(before[name]), **workout})
            made[name] = before[name]
            print(f"{name}: updated.")
        else:
            made[name] = garmin.upload_workout(workout)["workoutId"]
            print(f"{name}: made.")
        day = runs.next_day(today, days)
        try:
            on = garmin.get_scheduled_workouts_by_period(day.isoformat(), day.isoformat())
        except Exception:
            on = None
        if runs.has_workout(on, made[name]):
            print(f"{name}: already on your calendar for {day:%a %-d %b}.")
        else:
            try:
                garmin.schedule_workout(made[name], day.isoformat())
                print(f"{name}: on your calendar for {day:%a %-d %b}.")
            except Exception as err:
                print(f"{name}: couldn't go on your calendar ({type(err).__name__}). It's still in your workouts.")
    return made


def send_to_watch(garmin, made):
    for name, workout_id in made.items():
        try:
            garmin.push_workout_to_device(workout_id)
            print(f"{name}: sent to your watch. It arrives at its next sync.")
        except Exception as err:
            print(f"{name}: couldn't send to your watch ({type(err).__name__}). Send it from the Garmin Connect app.")


def run_week():
    """RUN_WEEK as a plan week, or None when it's empty (the gym workouts)."""
    typed = os.environ.get("RUN_WEEK", "").strip()
    if not typed:
        return None
    if not typed.isdigit() or int(typed) >= len(runs.load_plan()["weeks"]):
        sys.exit("The running week must be a number from 0 to %d." % (len(runs.load_plan()["weeks"]) - 1))
    return int(typed)


def main():
    week = run_week()
    store = Store(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
    user_id = store.user_id(os.environ.get("APP_USER", "George"))
    try:
        with garmin_session(store, user_id) as garmin:
            if week is None:
                made = make_workouts(garmin, store, user_id)
            else:
                made = make_runs(garmin, week, datetime.now(ZoneInfo("Europe/London")).date())
            send_to_watch(garmin, made)
    except NotConnected:
        sys.exit("No saved Garmin login. Run login.py once.")
    except Exception as err:
        sys.exit(f"Couldn't finish: {type(err).__name__}")


if __name__ == "__main__":
    main()
