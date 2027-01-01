"""The running plan's weeks as Garmin workouts, for workouts.py to make, put on the calendar and send to the watch.

The plan is src/lib/health/runningPlan.json, which the Health page's Running card reads too. Each week is two runs:
intervals on Tuesday (a 5 km time trial in weeks 6 and 12) and an easy run on Thursday. Week 0 is a time trial alone,
on the weekend.
- Intervals: a 10 minute warm-up, the reps (each hard rep with a pace alert, a jog or walk between), a 5 minute cool-down.
- Easy run: its minutes with a heart-rate alert.
- Time trial: 5 km, no alert. The warm-up is recorded on its own first, so the 5 km is the whole run.
"""

import json
import os
from datetime import timedelta

PLAN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "lib", "health", "runningPlan.json")
MARKER = "Made by my app."  # as workouts.py: only workouts carrying it are ever changed

RUNNING = {"sportTypeId": 1, "sportTypeKey": "running", "displayOrder": 1}
TIME = {"conditionTypeId": 2, "conditionTypeKey": "time", "displayOrder": 2, "displayable": True}
DISTANCE = {"conditionTypeId": 3, "conditionTypeKey": "distance", "displayOrder": 3, "displayable": True}
ITERATIONS = {"conditionTypeId": 7, "conditionTypeKey": "iterations", "displayOrder": 7, "displayable": False}
NO_TARGET = {"workoutTargetTypeId": 1, "workoutTargetTypeKey": "no.target", "displayOrder": 1}
PACE = {"workoutTargetTypeId": 6, "workoutTargetTypeKey": "pace.zone", "displayOrder": 6}
HEART_RATE = {"workoutTargetTypeId": 4, "workoutTargetTypeKey": "heart.rate.zone", "displayOrder": 4}
STEP_IDS = {"warmup": 1, "cooldown": 2, "interval": 3, "recovery": 4, "repeat": 6}

TUESDAY, THURSDAY, SATURDAY, SUNDAY = 1, 3, 5, 6


def load_plan():
    with open(PLAN_FILE, encoding="utf-8") as f:
        return json.load(f)


def clock(seconds):
    return "%d:%02d" % divmod(round(seconds), 60)


def gap(seconds):
    return "%d min" % (seconds // 60) if seconds % 60 == 0 else "%d s" % seconds


def speed(seconds_a_km):
    """Garmin's pace alerts are in metres a second."""
    return round(1000 / seconds_a_km, 4)


def step(order, kind, end, value, target=None, low=None, high=None):
    s = {
        "type": "ExecutableStepDTO",
        "stepOrder": order,
        "stepType": {"stepTypeId": STEP_IDS[kind], "stepTypeKey": kind, "displayOrder": STEP_IDS[kind]},
        "endCondition": end,
        "endConditionValue": float(value),
        "targetType": target or NO_TARGET,
    }
    if target:
        s.update(targetValueOne=low, targetValueTwo=high, zoneNumber=None)
    return s


def workout(name, about, steps, seconds):
    return {
        "workoutName": name,
        "description": "%s %s" % (MARKER, about),
        "sportType": RUNNING,
        "estimatedDurationInSecs": int(seconds),
        "author": {},
        "workoutSegments": [{"segmentOrder": 1, "sportType": RUNNING, "workoutSteps": steps}],
    }


def intervals(plan, w):
    fast, slow = plan["hardPace"]
    work = step(3, "interval", TIME, w["work"], PACE, speed(slow), speed(fast))  # the slower pace is the lower limit
    rest = step(4, "recovery", TIME, w["rest"])
    repeat = {
        "type": "RepeatGroupDTO",
        "stepOrder": 2,
        "stepType": {"stepTypeId": 6, "stepTypeKey": "repeat", "displayOrder": 6},
        "numberOfIterations": w["reps"],
        "workoutSteps": [work, rest],
        "endCondition": ITERATIONS,
        "endConditionValue": float(w["reps"]),
        "smartRepeat": False,
    }
    steps = [step(1, "warmup", TIME, plan["warmupSeconds"]), repeat, step(5, "cooldown", TIME, plan["cooldownSeconds"])]
    seconds = plan["warmupSeconds"] + w["reps"] * (w["work"] + w["rest"]) + plan["cooldownSeconds"]
    lo, hi = plan["intervalsHr"]
    about = "%d x %s hard at %s-%s a km, %s easy jog or walk between. Aim for an average of %d-%d bpm." % (
        w["reps"], gap(w["work"]), clock(fast), clock(slow), gap(w["rest"]), lo, hi)
    return workout("Run W%d Intervals" % w["week"], about, steps, seconds)


def easy(plan, w):
    lo, hi = plan["easyHr"]
    fast, slow = plan["easyPace"]
    about = "Easy, %s-%s a km. If you need to, 4 min run / 1 min walk." % (clock(fast), clock(slow))
    return workout("Run W%d Easy" % w["week"], about, [step(1, "interval", TIME, w["easy"] * 60, HEART_RATE, lo, hi)], w["easy"] * 60)


def time_trial(plan, w):
    about = ("Outdoors. Warm up for %d minutes first and record it on its own, then start this for the %d km, "
             "as fast as you can hold." % (plan["warmupSeconds"] // 60, plan["ttKm"]))
    return workout("Run W%d 5 km time trial" % w["week"], about, [step(1, "interval", DISTANCE, plan["ttKm"] * 1000)],
                   plan["ttKm"] * 360)


def week_runs(plan, n):
    """The week's runs: [(workout, the days it can go on)], Monday 0."""
    w = plan["weeks"][n]
    if n == 0:
        return [(time_trial(plan, w), (SATURDAY, SUNDAY))]
    first = (time_trial(plan, w), (TUESDAY,)) if w.get("tt") else (intervals(plan, w), (TUESDAY,))
    return [first, (easy(plan, w), (THURSDAY,))]


def next_day(today, days):
    """The soonest of those weekdays, from today."""
    return min(today + timedelta(days=(d - today.weekday()) % 7) for d in days)


def has_workout(found, workout_id):
    """Whether Garmin's list of scheduled workouts (whatever its shape) has this workout in it."""
    if isinstance(found, dict):
        return found.get("workoutId") == workout_id or any(has_workout(v, workout_id) for v in found.values())
    if isinstance(found, list):
        return any(has_workout(v, workout_id) for v in found)
    return False
