# Hosting the app

How to set up the hosted Supabase and Vercel projects, in order. Applying migrations, deploying, and changing either account each need the owner's explicit go-ahead. Never put passwords, keys, project addresses, or family details in this repository, chat, or pull requests.

## Values the app needs

Set all four in Vercel for **Production only**. Copy them from Supabase straight into Vercel.

| Name | Where it comes from | Vercel type |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL, `https://<project>.supabase.co` | Config (public) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Settings > API Keys, `sb_publishable_…` | Config (public) |
| `SUPABASE_URL` | The same project URL | Config |
| `SUPABASE_SECRET_KEY` | Settings > API Keys, `sb_secret_…` | **Secret** |

The two `VITE_` values are built into the page, so changing one needs a redeploy; so does changing either of the others. The secret key bypasses every database rule: never give it a `VITE_` name. Do not use the older `anon` and `service_role` keys, which begin with `eyJ`.

Leave Preview without these values. Pull request previews then keep data in the browser and cannot reach the household's data.

The database password is not an app setting. It stays in the owner's password manager, for migrations and backups.

## 1. Supabase project

The production project is in West US (Oregon). `vercel.json` runs the server functions in Portland (`pdx1`) to be near it, because each request makes several database calls. A project's region cannot be changed later; if a new project is made elsewhere, change `vercel.json` to match.

- **Data API:** on, with `public` exposed. The server functions use it. "Automatically expose new tables" can be off; the migrations grant what is needed and remove browser access.
- **Authentication > Sign In / Providers:** allow new users to sign up, and keep anonymous sign-ins and manual linking off. Under Email, keep the provider, "Confirm email", and "Secure email change" on.

## 2. Migrations

From a clean checkout of the commit to be deployed, after `npm ci`:

1. The owner runs `npx supabase login` and approves it in the browser.
2. `npx supabase db push --project-ref <project ref> --dry-run` lists what would be applied. On a new project, expect every file in `supabase/migrations`.
3. With the owner's go-ahead, run the same command without `--dry-run`. If it asks for the database password, the owner types it.
4. Check with `npx supabase migration list --project-ref <project ref>`.

Do not run `supabase config push`: `supabase/config.toml` holds local settings, including a local site address. Do not change tables in the dashboard, because later pushes would then fail.

## 3. Vercel project

Import the GitHub repository. Vercel detects Vite and the functions in `api/`; keep the root directory and build settings as detected. `vercel.json` sets only the function region. `package.json` pins Node 24, the version CI tests. Add the four values above **before** pressing Deploy, because importing deploys at once.

Keep Deployment Protection at Standard, which leaves the production address open to the family's devices.

After this, every merge to `main` deploys to production. When a pull request adds a migration, apply the migration before merging.

## 4. Sign-in addresses

In Supabase, Authentication > URL Configuration:

- **Site URL:** the production address, such as `https://APP.vercel.app`.
- **Redirect URLs:** the same address with its trailing slash, `https://APP.vercel.app/`. The app asks to return to exactly this address. Do not add preview or wildcard addresses.

## 5. First household

The app cannot accept a creator invitation yet, so the first household is created once by hand.

1. The creator opens the production address, asks for a sign-in link, and opens it in the same browser. The app then says the account isn't connected to a household.
2. In the Supabase SQL Editor, run this with the creator's email. It refuses an unknown or unconfirmed email, and an account that already has a household.

```sql
do $$
declare
  creator record;
  household uuid;
begin
  select id, lower(email) as email into strict creator
  from auth.users
  where lower(email) = lower('CREATOR_EMAIL') and email_confirmed_at is not null;
  if exists (select 1 from public.household_memberships where user_id = creator.id) then
    raise exception 'This account already has a household';
  end if;
  insert into public.households default values returning id into household;
  insert into public.household_memberships (household_id, user_id, email, role)
  values (household, creator.id, creator.email, 'creator');
end $$;
```

3. The creator reloads the app, opens Family, and adds each other person with a code (see `household-access.md`).

## Email and Free plan limits

Checked on 2026-12-27; check again before relying on them.

- Supabase's built-in email delivers only to members of the Supabase organization's team, and sends 2 messages an hour. The creator must therefore sign in with the email of a team member. Codes send no email, so everyone else can join without it. Anyone else who needs an emailed link needs custom SMTP first.
- A Free project pauses after a week without use and has no automatic backups. Follow `production-backup-restore.md` before keeping data that would be hard to lose.

- Open Shop and Today screens check for changes: one `/api/records` request every 15 seconds in use, and every 2 minutes when idle, but none while hidden. That is 240 an hour in use, and about 22,000 a month for a tablet left showing the list day and night. Each change that an idle screen picks up adds up to 30: about 10 to load the household, more with over 100 recipes, and 15-second checks for the next 5 minutes. Four such tablets, each also used for an hour a day and picking up 20 changes a day, come to about 190,000 a month, against the 1,000,000 function invocations that Vercel Hobby included on 2026-12-28. Hobby also includes 4 hours of active CPU, which has not been measured here, and Supabase Free includes 5 GB of egress, which each full reload draws on. Going over a Hobby limit can stop the app for up to 30 days, so look at the usage page after the first few days.

## Check after deploying

- `/api/households` and `/api/records` each answer 401 when opened without signing in. A 500 means a missing or wrong server value.
- The home page asks for a code or an email. If it opens straight into the planner, a `VITE_` value is missing.
- The emailed link returns to the app signed in, and a tablet stays signed in after it is closed and reopened.
