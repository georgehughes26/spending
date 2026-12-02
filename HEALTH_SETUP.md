# Setting up the Health tab

Do these in order. It takes about 30 minutes, and you only do it once.

## 1. Set up the database

In Supabase, open **SQL Editor** and run these two files, one after the other:

1. `supabase/migration_health.sql`
2. `supabase/private/health_history.sql` (your history up to 1 Dec)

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

First, in the Health app, check MyFitnessPal is allowed to write **Dietary
Energy, Protein and Weight**.

In the **Shortcuts** app, make a new shortcut called **Send MFP**. Menu names can
differ a little between iOS versions.

**Add these four actions:**

1. **Find Health Samples**: Type is *Dietary Energy*, Source is *MyFitnessPal*,
   Start Date is *in the last 3 days*, Group by *Day*, Fill Missing *off*, Limit *off*
2. **Repeat with Each**, using those Health Samples
3. Inside the repeat, **Text**: `kcal|Start Date|Value`
   - `Start Date` and `Value` are from *Repeat Item*. Tap it to pick which.
   - Set the Start Date format to *Custom*: `yyyy-MM-dd`
4. **End Repeat**

**Do the same four again twice:**

- Type *Protein*, with the text `protein|Start Date|Value`
- Type *Weight*, with the text `weight|Start Date|Value`

**Then add two more:**

5. **Text**: the three *Repeat Results*, each on its own line
6. **Get Contents of URL**
   - URL: your `VITE_SUPABASE_URL`, then `/rest/v1/rpc/health_ingest`
   - Method: *POST*
   - Header: `apikey` = your `VITE_SUPABASE_ANON_KEY` (not the secret key)
   - Request body: *JSON*, with two text fields: `person` = `George`, `lines` = the Text from 5

Press play and allow everything it asks. It should show a number, usually 3 to 9.
That's how many readings it saved. **0 or an error means something needs fixing.**

**Make it automatic:** Shortcuts → **Automation → + → App → MyFitnessPal → Is
Closed → Run Immediately**, then pick **Send MFP**.

## 5. Log your lifts on your watch

In a Strength activity, after each set, check the exercise, reps and weight. For
dumbbells, enter the weight of **one** dumbbell.

If the app doesn't recognise an exercise, the Lifts card asks which one it is, once.
If the watch gets something wrong, fix it in Garmin Connect within a week and the
app picks it up.
