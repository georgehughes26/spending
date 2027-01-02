# Social sync

Fills the Social tab with Footy Sketched's numbers from YouTube and Instagram, every hour. TikTok's are typed in on the tab, because TikTok only lets an app read its numbers after reviewing it.

`sync.py` runs in GitHub Actions (`.github/workflows/social-sync.yml`), started at 23 minutes past each hour by `supabase/social_timer.sql`. It uses Python's standard library only. Its log shows counts, never numbers, titles, keys or tokens.

| Platform | What comes in | From |
|---|---|---|
| YouTube | Views, likes, comments and length of each public video. The channel's subscribers and total views | YouTube Data API, with an API key |
| Instagram | Each reel's views, reach, likes, comments, shares, saves, average watch time and skip rate (the share of views that skipped in the first 3 seconds). Followers | Instagram API with Instagram Login, with a token |
| TikTok | Whatever you type in on the tab | You |

Each video's numbers are kept hourly for its first 2 days, then daily to 28 days, then weekly (`social_post_checks`), so the tab can compare videos at the same age.

**YouTube's views are the public count.** YouTube Studio can show more: on 2 January its Insights said 815 when the public count was 561. Watch time and "stayed to watch" need YouTube Analytics, which needs you to sign in, so they aren't here yet.

## Setting it up

1. **Supabase, SQL Editor:** run `supabase/migration_social.sql`.
2. **The YouTube key.**
   1. Go to console.cloud.google.com and make a project, for example "Footy Sketched stats".
   2. APIs & Services, Library: find **YouTube Data API v3** and click **Enable**.
   3. APIs & Services, Credentials: **Create credentials**, then **API key**.
   4. Edit the key. Under API restrictions choose **Restrict key**, tick YouTube Data API v3, and save.
   5. GitHub, this repo, Settings, Secrets and variables, Actions: add a secret called `YOUTUBE_API_KEY` holding the key.
3. **The Instagram token.** The account must be a professional one (creator or business), which @footysketched is.
   1. Go to developers.facebook.com, My Apps, **Create app**. Choose the use case for managing messaging and content on Instagram. It must be a Business type app.
   2. In the app, open **Instagram**, then **API setup with Instagram business login**. Under permissions make sure `instagram_business_basic` and `instagram_business_manage_insights` are added.
   3. Click **Generate token** next to the account, log in to Instagram as @footysketched, and copy the token. If the account isn't listed, add it first. If Meta asks for it to be a tester, add it under App roles, Roles, as an Instagram Tester, and accept the invite in Instagram.
   4. Add a GitHub secret called `INSTAGRAM_TOKEN` holding the token.

   The token lasts 60 days, and the job renews it every day, so you only make a new one if the job stops for that long. If the tab says Instagram's login has stopped working, make a new token and replace the secret: the job notices a new one.
4. **Supabase, SQL Editor:** run `supabase/social_timer.sql`. It uses the same `github_sync_token` in Vault as the Garmin timer.
5. To see it work straight away: GitHub, Actions, **Social sync**, **Run workflow**.

A platform that isn't set up yet shows "Not set up yet" on the tab, and doesn't make the run fail.

## Checks

```
python3 social-sync/test_sync.py
```
