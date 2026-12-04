"""Makes the iPhone shortcut that sends MyFitnessPal numbers to the app.

  python3 mfp-shortcut/build.py   (on a Mac)

Writes two files that stay off GitHub, in supabase/private:
  Send MFP.shortcut  - goes on the iPhone. Holds the secret code that lets it send.
  lockdown.sql       - goes in the Supabase SQL Editor. Holds only a scrambled copy.
The code is made once and kept in supabase/private/mfp_code.txt.
"""

import hashlib
import os
import plistlib
import secrets
import subprocess
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).parent.parent
OUT = ROOT / "supabase" / "private" / "Send MFP.shortcut"
OBJ = "￼"  # where Shortcuts drops a variable into text

# Apple's own names for these, which aren't always what the Health app shows.
# MyFitnessPal dates a meal later in the day than when you log it, so "the last
# 3 days" misses today's food until that time has passed. Food is sent again
# for "today" at the end, which replaces today's totals with the whole day.
# The "today" searches go last: on a morning with nothing logged they find
# nothing, which stops the shortcut, so everything else is sent first.
FOOD = [("kcal", "Dietary Calories"), ("protein", "Protein"), ("carbs", "Carbohydrates"), ("fat", "Total Fat")]
METRICS = [
    *((metric, name, {"days": 3}) for metric, name in FOOD[:2]),
    ("weight", "Weight", {"days": 7}),
    *((metric, name, {"days": 3}) for metric, name in FOOD[2:]),
    *((metric, name, {"today": True}) for metric, name in FOOD),
]


def env(name):
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith(name + "="):
            return line.split("=", 1)[1].strip().strip("\"'")
    raise SystemExit(f"{name} isn't in .env")


def secret_code():
    path = OUT.parent / "mfp_code.txt"
    if not path.exists():
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
            f.write(secrets.token_urlsafe(32))
    return path.read_text().strip()


def write_sql(code):
    """The lockdown file plus the scrambled code, ready to paste."""
    marker = "-- TOKEN LINE:"
    lines = (ROOT / "supabase" / "migration_lockdown.sql").read_text().splitlines()
    at = next(i for i, line in enumerate(lines) if line.startswith(marker))
    lines[at] = (
        "insert into public.health_ingest_tokens (user_id, token_hash)\n"
        f"select id, '{hashlib.sha256(code.encode()).hexdigest()}' from public.users where lower(name) = 'george'\n"
        "on conflict (user_id) do update set token_hash = excluded.token_hash;"
    )
    path = OUT.parent / "lockdown.sql"
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write("\n".join(lines) + "\n")
    return path


def new_id():
    return str(uuid.uuid4()).upper()


def output(action_id, name):
    return {"Type": "ActionOutput", "OutputUUID": action_id, "OutputName": name}


def attach(value):
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def text(*parts):
    """Plain strings and variables joined into one piece of text."""
    string, ranges = "", {}
    for part in parts:
        if isinstance(part, dict):
            ranges["{%d, 1}" % len(string)] = part
            string += OBJ
        else:
            string += part
    value = {"string": string}
    if ranges:
        value["attachmentsByRange"] = ranges
    return {"Value": value, "WFSerializationType": "WFTextTokenString"}


def fields(**pairs):
    return {
        "Value": {"WFDictionaryFieldValueItems": [{"WFItemType": 0, "WFKey": text(k), "WFValue": v} for k, v in pairs.items()]},
        "WFSerializationType": "WFDictionaryFieldValue",
    }


def action(kind, **params):
    return {"WFWorkflowActionIdentifier": "is.workflow.actions." + kind, "WFWorkflowActionParameters": params}


def find_samples(action_id, apple_name, how):
    # Every search needs a date row. Without one, the iPhone ignored the type
    # and sent steps instead.
    if "today" in how:
        # "Start Date is today". Apple's own exports carry these values too.
        when = {"Operator": 1002, "Values": {"Number": "7", "Unit": 16}}
    else:
        # "Start Date is in the last N days". 16 is Apple's code for days.
        when = {"Operator": 1001, "Values": {"Number": str(how["days"]), "Unit": 16}}
    return action(
        "filter.health.quantity",
        UUID=action_id,
        WFContentItemLimitEnabled=False,
        WFContentItemFilter={
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFContentPredicateBoundedDate": False,
                "WFActionParameterFilterTemplates": [
                    {
                        "Bounded": True, "Operator": 4, "Property": "Type", "Removable": False,
                        "Values": {"Enumeration": {"Value": apple_name, "WFSerializationType": "WFStringSubstitutableState"}},
                    },
                    {"Bounded": True, "Property": "Start Date", "Removable": False, **when},
                ],
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        },
    )


def detail(action_id, name):
    item = attach({"Type": "Variable", "VariableName": "Repeat Item"})
    return action("properties.health.quantity", UUID=action_id, WFContentItemPropertyName=name, WFInput=item)


def send_metric(metric, apple_name, how, url, key, code):
    found, loop, looped = new_id(), new_id(), new_id()
    start, day, value, unit, source = (new_id() for _ in range(5))
    return [
        find_samples(found, apple_name, how),
        action("repeat.each", GroupingIdentifier=loop, WFControlFlowMode=0, WFInput=attach(output(found, "Health Samples"))),
        detail(start, "Start Date"),
        action(
            "format.date", UUID=day, WFDateFormatStyle="Custom", WFDateFormat="yyyy-MM-dd",
            WFDate=text(output(start, "Start Date")),
        ),
        detail(value, "Value"),
        detail(unit, "Unit"),
        detail(source, "Source"),
        action(
            "gettext", UUID=new_id(),
            WFTextActionText=text(
                metric + "|", output(day, "Formatted Date"), "|", output(value, "Value"), "|",
                output(unit, "Unit"), "|", output(source, "Source"),
            ),
        ),
        action("repeat.each", UUID=looped, GroupingIdentifier=loop, WFControlFlowMode=2),
        action(
            "downloadurl", UUID=new_id(), WFURL=url, WFHTTPMethod="POST", ShowHeaders=True,
            WFHTTPHeaders=fields(apikey=text(key)), WFHTTPBodyType="JSON",
            WFJSONValues=fields(token=text(code), lines=text(output(looped, "Repeat Results"))),
        ),
    ]


def main():
    url = env("VITE_SUPABASE_URL").rstrip("/") + "/rest/v1/rpc/health_ingest"
    key = env("VITE_SUPABASE_ANON_KEY")
    # Finding nothing stops a shortcut dead, so each search is sent before the
    # next is looked for, in the order METRICS explains.
    code = secret_code()
    actions = [a for m in METRICS for a in send_metric(*m, url, key, code)]
    workflow = {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2605.0.5",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59511, "WFWorkflowIconStartColor": 4282601983},
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": [],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": [],
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowHasShortcutInputVariables": False,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        unsigned = Path(tmp) / "Send MFP.shortcut"
        unsigned.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
        # Signed on this Mac, for you and your contacts. Not uploaded anywhere.
        done = subprocess.run(
            ["shortcuts", "sign", "--mode", "people-who-know-me", "--input", str(unsigned), "--output", str(OUT)],
            capture_output=True, text=True,
        )
    if done.returncode or not OUT.exists():
        raise SystemExit("Signing failed: " + (done.stderr.strip() or "no reason given"))
    OUT.chmod(0o600)
    print(f"Made {OUT} ({len(actions)} actions)")
    print(f"Made {write_sql(code)}")


if __name__ == "__main__":
    main()
