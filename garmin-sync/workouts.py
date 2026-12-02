"""Makes the gym workouts from the app in Garmin Connect and sends them to the watch.

Run by hand: GitHub, Actions, Garmin workouts, Run workflow. Running it again
updates the same workouts with the latest weights and reps. It only ever
changes workouts it made itself, which carry MARKER in their notes.
"""

import os
import sys

from session import NotConnected, garmin_session
from store import Store

MARKER = "Made by my app."
SESSIONS = ["Push", "Pull", "Legs", "Upper"]
SPORT = {"sportTypeId": 5, "sportTypeKey": "strength_training", "displayOrder": 5}
NO_TARGET = {"workoutTargetTypeId": 1, "workoutTargetTypeKey": "no.target", "displayOrder": 1}
LAP_BUTTON = {"conditionTypeId": 1, "conditionTypeKey": "lap.button", "displayOrder": 1, "displayable": True}
REPS = {"conditionTypeId": 10, "conditionTypeKey": "reps", "displayOrder": 10, "displayable": True}
ITERATIONS = {"conditionTypeId": 7, "conditionTypeKey": "iterations", "displayOrder": 7, "displayable": False}
KILOGRAM = {"unitId": 8, "unitKey": "kilogram", "factor": 1000.0}


def category_of(key):
    """Garmin's group for an exercise name. Some names are also listed under
    banded or suspension work, which isn't what's meant here."""
    from garminconnect.exercises import EXERCISES

    groups = [e["category"] for e in EXERCISES if e["exercise"] == key]
    normal = [g for g in groups if g not in ("BANDED_EXERCISES", "SUSPENSION")]
    return (normal or groups or [None])[0]


def working_sets(sets):
    """Heaviest weight and the reps done at it, the same rule the app uses."""
    done = [(s.get("kg"), s["reps"]) for s in sets or [] if s.get("reps")]
    weights = [kg for kg, _ in done if kg]
    kg = max(weights) if weights else None
    return kg, [reps for k, reps in done if kg is None or k == kg]


def latest_sets(exercise, lifts):
    mine = [
        l for l in lifts
        if l["exercise_id"] == exercise["id"] or (not l["exercise_id"] and l["garmin_key"] in (exercise["garmin_keys"] or []))
    ]
    return max(mine, key=lambda l: l["date"])["sets"] if mine else []


def plan(exercise, lifts):
    """Weight and a short note for next time, matching the app's Lifts card."""
    kg, reps = working_sets(latest_sets(exercise, lifts))
    if not reps:
        return None, None
    last = f"Last: {', '.join(str(r) for r in reps)}"
    target, sets, step = exercise["target_reps"], exercise["target_sets"], exercise["step_kg"]
    if kg is None or target == 0:
        return kg, f"{last}. Beat {sum(reps)} total."
    best = sorted(reps, reverse=True)[:sets]
    if len(best) >= sets and min(best) >= target:
        return (kg + float(step), f"Up from {kg:g} kg.") if step else (kg, f"{last}. Go up a weight.")
    return kg, f"{last}."


def set_group(exercise, lifts, order):
    """One exercise: its sets, each followed by a rest that ends when you press lap."""
    key = exercise["garmin_keys"][0]
    kg, note = plan(exercise, lifts)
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
    if kg:
        work["weightValue"] = kg * 1000.0
        work["weightUnit"] = KILOGRAM
    if note:
        work["description"] = note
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


def build(name, exercises, lifts):
    steps = [set_group(e, lifts, 1 + 3 * i) for i, e in enumerate(exercises)]
    return {
        "workoutName": name,
        "description": MARKER,
        "sportType": SPORT,
        "estimatedDurationInSecs": 0,
        "author": {},
        "workoutSegments": [{"segmentOrder": 1, "sportType": SPORT, "workoutSteps": steps}],
    }


def mine_by_name(garmin):
    """Workouts this script made before, checked one by one so the user's own
    workouts are never touched."""
    found, start = {}, 0
    while True:
        page = garmin.get_workouts(start, 100) or []
        for w in page:
            if w.get("workoutName") in SESSIONS and w["workoutName"] not in found:
                full = garmin.get_workout_by_id(w["workoutId"]) or {}
                if (full.get("description") or "").startswith(MARKER):
                    found[w["workoutName"]] = w["workoutId"]
        if len(page) < 100:
            return found
        start += 100


def make_workouts(garmin, store, user_id):
    exercises = store.get("health_exercises", select="*", user_id=f"eq.{user_id}", order="sort_order")
    lifts = store.get("health_lifts", select="*", user_id=f"eq.{user_id}", order="date.desc", limit="1000")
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
        workout = build(name, rows, lifts)
        if name in before:
            # Garmin replaces the whole workout, so keep its own details.
            garmin.update_workout(before[name], {**garmin.get_workout_by_id(before[name]), **workout})
            made[name] = before[name]
            print(f"{name}: updated, {len(rows)} exercises.")
        else:
            made[name] = garmin.upload_workout(workout)["workoutId"]
            print(f"{name}: made, {len(rows)} exercises.")
    return made


def send_to_watch(garmin, made):
    for name, workout_id in made.items():
        try:
            garmin.push_workout_to_device(workout_id)
            print(f"{name}: sent to your watch. It arrives at its next sync.")
        except Exception as err:
            print(f"{name}: couldn't send to your watch ({type(err).__name__}). Send it from the Garmin Connect app.")


def main():
    store = Store(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
    user_id = store.user_id(os.environ.get("APP_USER", "George"))
    try:
        with garmin_session(store, user_id) as garmin:
            send_to_watch(garmin, make_workouts(garmin, store, user_id))
    except NotConnected:
        sys.exit("No saved Garmin login. Run login.py once.")
    except Exception as err:
        sys.exit(f"Couldn't finish: {type(err).__name__}")


if __name__ == "__main__":
    main()
