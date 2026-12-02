"""Makes the iPhone shortcut that sends MyFitnessPal numbers to the app.

  python3 mfp-shortcut/build.py   (on a Mac)

Writes supabase/private/Send MFP.shortcut, which stays off GitHub. It holds the
app's web address and public key, the same two things the website uses.
"""

import plistlib
import subprocess
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).parent.parent
OUT = ROOT / "supabase" / "private" / "Send MFP.shortcut"
OBJ = "￼"  # where Shortcuts drops a variable into text

# Apple's own names for these, which aren't always what the Health app shows.
METRICS = [("kcal", "Dietary Calories", 3), ("protein", "Protein", 3), ("weight", "Weight", 7)]


def env(name):
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith(name + "="):
            return line.split("=", 1)[1].strip().strip("\"'")
    raise SystemExit(f"{name} isn't in .env")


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


def find_samples(action_id, apple_name, days):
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
                    {
                        # "Start Date is in the last N days". 16 is Apple's code for days.
                        "Bounded": True, "Operator": 1001, "Property": "Start Date", "Removable": False,
                        "Values": {"Number": str(days), "Unit": 16},
                    },
                ],
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        },
    )


def detail(action_id, name):
    item = attach({"Type": "Variable", "VariableName": "Repeat Item"})
    return action("properties.health.quantity", UUID=action_id, WFContentItemPropertyName=name, WFInput=item)


def send_metric(metric, apple_name, days, url, key):
    found, loop, looped = new_id(), new_id(), new_id()
    start, day, value, unit, source = (new_id() for _ in range(5))
    return [
        find_samples(found, apple_name, days),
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
            WFJSONValues=fields(person=text("George"), lines=text(output(looped, "Repeat Results"))),
        ),
    ]


def main():
    url = env("VITE_SUPABASE_URL").rstrip("/") + "/rest/v1/rpc/health_ingest"
    key = env("VITE_SUPABASE_ANON_KEY")
    # Finding nothing stops a shortcut dead, so each metric is sent before the
    # next is looked for, with the one most likely to be empty last.
    actions = [a for m in METRICS for a in send_metric(*m, url, key)]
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
    print(f"Made {OUT} ({len(actions)} actions)")


if __name__ == "__main__":
    main()
