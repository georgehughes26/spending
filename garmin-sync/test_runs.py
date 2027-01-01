"""Tests for the running plan's watch workouts (runs.py, and workouts.py's make_runs) against a fake Garmin account.
Nothing is sent anywhere.

    garmin-sync/.venv/bin/python -B garmin-sync/test_runs.py
"""
import sys
from datetime import date

import runs
import workouts

failed = []


def check(what, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failed.append(what)
        if detail != "":
            print("     ", detail)


plan = runs.load_plan()


def steps(w):
    return w["workoutSegments"][0]["workoutSteps"]


(iv, iv_days), (ez, ez_days) = runs.week_runs(plan, 1)
warm, rep, cool = steps(iv)
work, rest = rep["workoutSteps"]
check("Week 1 intervals: named, marked as the app's own", iv["workoutName"] == "Run W1 Intervals" and iv["description"].startswith(runs.MARKER))
check("5 min warm-up, 5 min cool-down", warm["stepType"]["stepTypeKey"] == "warmup" and warm["endConditionValue"] == 300
      and cool["stepType"]["stepTypeKey"] == "cooldown" and cool["endConditionValue"] == 300)
check("6 x (1 min hard, 90 s easy)", rep["numberOfIterations"] == 6 and work["endConditionValue"] == 60 and rest["endConditionValue"] == 90
      and rest["stepType"]["stepTypeKey"] == "recovery" and rest["targetType"]["workoutTargetTypeKey"] == "no.target")
check("Hard reps alert at 4:45-5:15 a km, as m/s with the slower pace lower",
      work["targetType"]["workoutTargetTypeKey"] == "pace.zone" and work["targetValueOne"] == round(1000 / 315, 4)
      and work["targetValueTwo"] == round(1000 / 285, 4), (work.get("targetValueOne"), work.get("targetValueTwo")))
check("Intervals last 25 min, on a Tuesday", iv["estimatedDurationInSecs"] == 1500 and iv_days == (runs.TUESDAY,))
check("The notes say the reps and the heart rate to aim for", "6 x 1 min hard at 4:45-5:15 a km, 90 s easy jog or walk between" in iv["description"]
      and "140-165 bpm" in iv["description"], iv["description"])
(only,) = steps(ez)
check("Week 1 easy run: 20 min with a 125-150 bpm alert, on a Thursday",
      ez["workoutName"] == "Run W1 Easy" and only["endConditionValue"] == 1200 and only["targetType"]["workoutTargetTypeKey"] == "heart.rate.zone"
      and (only["targetValueOne"], only["targetValueTwo"]) == (125, 150) and ez_days == (runs.THURSDAY,))
check("Every week's intervals add up to the plan's minutes (give or take half a minute)",
      all(abs(runs.week_runs(plan, n)[0][0]["estimatedDurationInSecs"] - plan["weeks"][n]["intervals"] * 60) <= 30
          for n in range(1, 13) if not plan["weeks"][n].get("tt")))
six = runs.week_runs(plan, 6)
check("Week 6: a 5 km time trial on Tuesday and a 30 min easy run",
      [w["workoutName"] for w, _ in six] == ["Run W6 5 km time trial", "Run W6 Easy"]
      and steps(six[0][0])[0]["endCondition"]["conditionTypeKey"] == "distance" and steps(six[0][0])[0]["endConditionValue"] == 5000
      and steps(six[1][0])[0]["endConditionValue"] == 1800)
zero = runs.week_runs(plan, 0)
check("Week 0: the time trial alone, on the weekend", len(zero) == 1 and zero[0][1] == (runs.SATURDAY, runs.SUNDAY))

fri, sat, sun, mon, wed = date(2027, 1, 1), date(2027, 1, 2), date(2027, 1, 3), date(2027, 1, 4), date(2027, 1, 6)
check("Days: the next one from today", runs.next_day(fri, (runs.TUESDAY,)) == date(2027, 1, 5) and runs.next_day(mon, (runs.THURSDAY,)) == date(2027, 1, 7)
      and runs.next_day(wed, (runs.TUESDAY,)) == date(2027, 1, 12))
check("Week 0 on Friday is Saturday, on Sunday it's that day", runs.next_day(fri, (5, 6)) == sat and runs.next_day(sun, (5, 6)) == sun)
check("Finds a workout in any shape of schedule list", runs.has_workout({"a": [{"workout": {"workoutId": 7}}]}, 7)
      and not runs.has_workout([{"workoutId": 8}], 7) and not runs.has_workout(None, 7))


class FakeGarmin:
    def __init__(self):
        self.library = {1: {"workoutId": 1, "workoutName": "Run W1 Easy", "description": "My own"}}  # not the app's
        self.scheduled, self.pushed, self.updated = [], [], []
        self.next_id = 100

    def get_workouts(self, start, limit):
        return list(self.library.values())[start:start + limit]

    def get_workout_by_id(self, workout_id):
        return dict(self.library[workout_id])

    def upload_workout(self, workout):
        self.next_id += 1
        self.library[self.next_id] = dict(workout, workoutId=self.next_id)
        return {"workoutId": self.next_id}

    def update_workout(self, workout_id, workout):
        self.updated.append(workout_id)
        self.library[workout_id] = dict(workout, workoutId=workout_id)

    def get_scheduled_workouts_by_period(self, start, end):
        return [{"date": d, "workout": {"workoutId": w}} for w, d in self.scheduled if start <= d <= end]

    def schedule_workout(self, workout_id, day):
        self.scheduled.append((workout_id, day))

    def get_device_last_used(self):
        return {"userDeviceId": 5}

    def push_workout_to_device(self, workout_id):
        self.pushed.append(workout_id)


g = FakeGarmin()
made = workouts.make_runs(g, 1, fri)
check("Both runs made as new workouts, leaving the user's own of the same name alone",
      sorted(made) == ["Run W1 Easy", "Run W1 Intervals"] and 1 not in made.values() and g.library[1]["description"] == "My own", made)
check("On the calendar for Tue 5 and Thu 7 Jan", sorted(d for _, d in g.scheduled) == ["2027-01-05", "2027-01-07"], g.scheduled)
workouts.send_to_watch(g, made)
check("Both sent to the watch", sorted(g.pushed) == sorted(made.values()))
again = workouts.make_runs(g, 1, fri)
check("Run again: the same workouts updated, nothing new and nothing scheduled twice",
      again == made and sorted(g.updated) == sorted(made.values()) and len(g.scheduled) == 2, (again, g.scheduled))
workouts.make_runs(g, 1, date(2027, 1, 11))
check("A repeated week goes on the new week's days too", sorted(d for _, d in g.scheduled)[-2:] == ["2027-01-12", "2027-01-14"], g.scheduled)

print("all passed" if not failed else "%d failed" % len(failed))
sys.exit(1 if failed else 0)
