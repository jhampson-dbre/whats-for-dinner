# Household access setup

## Local Supabase development

Install a [Docker-compatible container runtime](https://supabase.com/docs/guides/local-development), then run `npm ci`, `npx supabase start`, and `npx supabase db reset --local` from the repository root. The CLI and `supabase/config.toml` are committed with the timestamped migrations so a fresh local database can be rebuilt from source. Local Auth requires email confirmation; use the local mail testing UI printed by `supabase start`. Run `npx supabase stop` when finished. The local stack and its default credentials are for development only.

On a machine without a container runtime, `npx vitest run tests/households.test.ts tests/household-migration.test.ts` exercises the API and migration in embedded PostgreSQL, but does not exercise Supabase Auth or PostgREST integration. Do not use `supabase db push` or `supabase db reset --linked` as a substitute for local verification.

After local reset passes, preview migrations for the intended remote project with `npx supabase db push --dry-run`; apply them with `npx supabase db push` only during an authorized deployment. Apply migrations before deploying the code that uses them. `hosting.md` gives the whole order for the hosted projects. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` as server-only Vercel environment variables. Never use a `VITE_` prefix for the secret key. Enable email confirmation in Supabase Auth, keep double confirmation of email changes on (required: it stops a tablet account from moving to another address), and keep anonymous sign-in disabled. Sign-up can stay open: a verified account has no household until it redeems an invitation.

An operator with the server secret can issue a creator link locally:

```powershell
$env:SUPABASE_URL = 'https://PROJECT.supabase.co'
$env:SUPABASE_SECRET_KEY = '<server secret>'
node scripts/invite-creator.mjs creator@example.com https://APP.example.com/
```

Deliver the printed link privately to the named address. It expires after 24 hours and can be accepted once. The link stores its token in the URL fragment; do not paste it into logs or support tickets. The recipient signs in with Supabase Auth, verifies that same email, and sends the token to `POST /api/households` with `Authorization: Bearer <access token>` and JSON `{"action":"accept","token":"<fragment token>"}`. Acceptance creates an empty household and its creator membership atomically. The current frontend does not implement this flow yet, so opening the link does nothing useful in the app. For the first household, use the one-time SQL step in `hosting.md` instead.

An active creator can `POST` `{"action":"invite","householdId":"<uuid>","email":"member@example.com"}` to issue a member token, then deliver it privately. The same `accept` action joins that household. `GET /api/households` lists the caller's live memberships; `GET /api/households?householdId=<uuid>` lists current members. A creator can `POST` `{"action":"revoke-member","householdId":"<uuid>","userId":"<uuid>"}` or `{"action":"revoke-invite","householdId":"<uuid>","inviteId":"<uuid>"}`. Member revocation also invalidates pending invitations for that member's email.

## Sign-in and tablet codes

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` at build time to turn on sign-in. Both values are public. If either is missing, the app runs without sign-in and keeps its data on the device, as before. Signed-in devices load and save the household's shared records (see `shared-household-state.md`). Data saved earlier in a browser stays there, unused, and is not copied into the household. Add the app's address, with its trailing slash, to the allowed redirect URLs in Supabase Auth.

- **Creator:** choose "Email me a sign-in link" and open the link in the same browser.
- **Family tablet:** the creator opens Household, finds Shared access, enters a name such as "Sam", and gets an 8-character code. Type it on the tablet under "I have a code". It works once, for 10 minutes. The tablet then stays signed in.
- **Signed-out tablet:** the creator chooses "Connect a tablet" beside the same name for a new code.
- **Lost tablet:** the creator chooses "Revoke access" in Household, which blocks the tablet's next server request, then adds the name again. A new code alone does not end old sessions.

On an iPad, add the app to the Home Screen before entering the code, open it from there, and set a screen lock: anyone holding an unlocked, connected tablet can use the household. An emailed link opens in the browser, not in the Home Screen app.

Someone who joins with a tablet code can look at everything and check off shopping, and nothing else. `/api/records` enforces this from their `member_name`; the screens leave out the controls it would refuse. The creator, and members invited by email, can edit everything. See `records-api.md` for what counts as checking off.

A named member is a membership with a `member_name`, held by a confirmed Auth account whose `tablet-<uuid>@tablet.invalid` address cannot receive mail. This is the one exception to email-bound invitations: whoever types a live code gets that member's session. The creator-only actions are `{"action":"add-member","householdId":"<uuid>","name":"Sam"}` and `{"action":"create-tablet-code","householdId":"<uuid>","userId":"<uuid>"}`. `{"action":"redeem-tablet-code","code":"ABCD-2345"}` is the only request accepted without an access token. Codes are stored only as hashes; do not log codes or sign-in token hashes.

## Names

Everyone who can sign in has a name that the household recognizes, so a clash can say which person made the other change. (It says "someone else" for a person whose access was revoked, and for changes from a restored backup.) An adult is one of the household's diners. The first time they open the app they pick theirs, or add themselves and say whether they eat there most nights or only sometimes; the app does not open before that. This is a screen, not a server rule: a tab still running an older version can save without a name. "Only sometimes" adds them as a diner who is not expected at dinner, so feedback and food checks leave them out until someone adds them to dinners in Household. Someone with a tablet code has the name they were added with, and can be shown by a diner's name instead. If two children share one tablet and code, their changes carry one name.

`{"action":"name-member","householdId":"<uuid>","userId":"<uuid>","dinerId":"<diner id>"}` links an account to a diner. The creator can do this for anyone, and an adult invited by email for themselves. A null `dinerId` takes the link away and is only for a tablet member. 409 means that someone else who signs in already has that diner or that name. The link is `diner_id` on the membership, and the name shown is always the diner's current one. If names come to match later, such as after a diner is renamed, the later member is numbered: "Sam" and "Sam (2)". `display_name` keeps the name an adult was linked with, in case the diner is deleted later.

An adult who has not answered yet appears to other adults by email address, and to tablet members as "the person who set up this household" or "an adult who hasn't added their name yet", numbered if there are several. The database never sends an email address to someone who joined with a tablet code.

## Limits

There is no attempt counter. A code has 40 random bits, works once, and lasts 10 minutes, so even 10,000 guesses per second for the whole window have about a 5 in 1,000,000 chance against one live code. A wrong guess costs one indexed lookup.

Shared use needs a connection: with sign-in configured, a device that starts offline shows "Can't connect". Sign-in still needs a trial on the hosted project before family use, including email delivery, redirect addresses, and staying signed in on the actual tablet.

## Database access

The migration enables RLS and removes `anon` and `authenticated` table privileges and function execution. Only the server secret can use these tables or functions. Every API request except `redeem-tablet-code` verifies the Supabase access token with Auth; household actions check current membership. Future record endpoints must repeat that live check before each read or write and must not expose the server secret to the browser.
