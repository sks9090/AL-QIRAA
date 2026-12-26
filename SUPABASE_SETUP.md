# ALQIRAA accounts — Supabase setup (free)

> **Status 2026-12-25: backend is live.** Project `ALQIRAA`
> (ref `hhisihhnrrwzviuowmfg`, region eu-west-1 / Ireland, free tier).
> Schema, RLS policies and `delete_user()` applied and verified.
> Auth configured: email enabled, 6-digit OTP, site URL
> `alqiraa://auth-callback`, redirect allow list
> `alqiraa://auth-callback` plus (dev only) `exp://**/--/auth-callback` —
> **remove the `exp://**` wildcard before public launch** (step 6):
> any Expo Go project could otherwise receive auth callbacks.
> App `.env` (git-ignored) carries the project URL + anon key, so the
> app no longer shows "Accounts coming soon".
>
> **Update 2026-12-25 (v1.2.2):** email sign-in works today via the
> emailed sign-in LINK (app handles the deep-link return), plus
> email+password sign up/sign in and forgot-password. The 6-digit
> CODE only appears in emails after custom SMTP unlocks template
> editing (verified: API returns 400 entitlement_required on free
> tier + default mailer). Exact free Resend steps in step 5b below —
> ~5 minutes, needs Zakaria's Resend account/API key pasted into
> Supabase dashboard (never in chat).
>
> **Still manual (needs Zakaria's own accounts, all free except
> Apple):** (1) Custom SMTP (step 5b). (2) Google OAuth client
> (step 7, free). (3) Facebook (step 8b, free Meta app).
> (4) Sign in with Apple (step 8) needs the paid Apple Developer
> account — later, with the App Store account.
> The app checks the backend live: a provider's button appears
> automatically the moment it is enabled, and stays hidden until
> then. No app update, no decor buttons, no cost.

ALQIRAA is complete and free **without** an account. This guide turns on the
optional account: sign in (email code, Apple, or Google) and your bookmarks,
settings, reading progress and profile name sync across devices.

Until you finish these steps the app honestly shows **"Accounts coming soon —
ALQIRAA works fully without an account; your data stays on this device"**.
Nothing is faked, and no build breaks.

**Cost: £0.** Everything below fits Supabase's free tier (check current
limits at https://supabase.com/pricing — at the time of writing: 500 MB
database, 50,000 monthly active auth users, 2 active projects). One honest
caveat: **free projects pause after about a week with no activity.** While
paused, sign-in/sync fail gracefully (the app keeps working fully offline
with local data) until you unpause it with one click in the dashboard.
Regular use by real users keeps it awake. The only thing that ever costs
money is Sign in with Apple, which needs a paid Apple Developer account
($99/year — which you need for the App Store anyway). Email + Google are
free end to end.

---

## 1. Create the project

1. Go to https://supabase.com and sign up / log in (GitHub login is fine).
2. **New project** → name it `alqiraa`, pick a region near your users
   (e.g. West EU / London), set a strong database password (save it in your
   password manager — the app never needs it).
3. Wait ~2 minutes for provisioning.

## 2. Get the two keys the app needs

In the project dashboard: **Project Settings → API** (newer dashboards:
**Connect** button, top of the page).

- **Project URL** — looks like `https://abcdefghijkl.supabase.co`
- **anon / public key** — a long JWT. This key is *designed* to ship in
  apps; Row Level Security (step 3) is what protects the data.

> ⚠️ Never put the `service_role` key in the app, in `.env`, or in git.
> It bypasses all security. The app only ever uses the anon key.

## 3. Create the table, security policies, and delete function

Dashboard → **SQL Editor** → New query → paste all of this → **Run**:

```sql
-- One row per user: their whole ALQIRAA library as JSON.
create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  -- Per-account size cap: stops one account filling the free-tier DB
  -- with a giant JSON blob via direct API calls. NOTE: a maximal
  -- legitimate library (6,236 bookmarks, 10,000 playlist items) can
  -- exceed 256 KiB, so the client trims the *uploaded copy* to a
  -- 224 KiB UTF-8 budget before pushing (src/sync.ts
  -- trimPayloadForSync; local data is never trimmed). Do not lower
  -- this cap without lowering the client budget to match.
  constraint user_data_size check (pg_column_size(data) <= 262144)
);
-- If the table already exists (live project), add the cap with:
-- alter table public.user_data
--   add constraint user_data_size check (pg_column_size(data) <= 262144);

-- Row Level Security: the anon key can do nothing except what these
-- policies allow, and each user can only ever touch their own row.
alter table public.user_data enable row level security;

create policy "read own data"
  on public.user_data for select
  to authenticated
  using (auth.uid() = user_id);

create policy "insert own data"
  on public.user_data for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "update own data"
  on public.user_data for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "delete own data"
  on public.user_data for delete
  to authenticated
  using (auth.uid() = user_id);

-- In-app account deletion (App Store guideline 5.1.1(v) requires it).
-- The app calls this RPC; it can only ever delete the caller.
create or replace function public.delete_user()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.user_data where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_user() from public;
grant execute on function public.delete_user() to authenticated;

-- Recommended: stamp updated_at on the server. The client's
-- compare-and-swap push (update ... where updated_at = <pulled
-- value>, re-merge once on 0 rows) relies on updated_at changing
-- on every write; a server stamp guarantees that even if two
-- devices write in the same millisecond or a client clock is off.
create or replace function public.touch_user_data()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists user_data_touch on public.user_data;
create trigger user_data_touch
  before insert or update on public.user_data
  for each row execute function public.touch_user_data();
```

> **Live project:** policies created before this revision lack
> `to authenticated` (they still only match the owner's uid, so anon
> gets nothing, but recreate them to match): drop each policy by name
> (`drop policy "read own data" on public.user_data;` etc.) and re-run
> the `create policy` statements above, plus the `alter table ... add
> constraint user_data_size` line.

What gets stored in `data`: profile name, settings (**precise GPS
coordinates are stripped before upload** — only city/country sync),
bookmarks, playlists, last-read position, and per-day ayah counts.
Notes/highlights/collections are **not** synced (device-only).
Nothing else.
No analytics, no tracking, nothing to sell.

## 4. Point the app at your project

Create a `.env` file in the project root (next to `package.json`).
Make sure `.env` is in `.gitignore`:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://abcdefghijkl.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...your-anon-key...
```

`EXPO_PUBLIC_*` values are baked in at build time, so **rebuild / restart
Metro** (`npx expo start -c`) after changing them. For EAS builds, add the
same two variables in the EAS dashboard (Project → Environment variables)
or `eas env:create` — they're public values, not secrets.

That's it for email sign-in. The steps below enable each method properly.

## 5. Email codes (passwordless)

Dashboard → **Authentication → Sign In / Providers → Email**: enabled by
default. Then **Authentication → Email Templates → Magic Link**: the
default template only contains a magic *link*; ALQIRAA uses a 6-digit
*code*, so the template must include the token. Replace the body with
something like:

```html
<h2>Your ALQIRAA sign-in code</h2>
<p>Enter this code in the app:</p>
<p style="font-size: 28px; font-weight: bold; letter-spacing: 4px;">{{ .Token }}</p>
<p>It expires soon. If you didn't request it, ignore this email — your
account is safe and ALQIRAA works fully without one.</p>
```

**Before public launch, set up custom SMTP** (Authentication → Emails →
SMTP Settings). Supabase's built-in mailer is for testing only: it's
heavily rate-limited and may only deliver to your own team addresses.
Free options that work well: Resend (3,000 emails/month free) or Brevo.
Without this, real users' codes won't arrive.

## 5b. Custom SMTP with Resend (free, ~5 minutes) — unlocks the code

1. resend.com -> sign up (free, 3,000 emails/month) -> **API Keys** ->
   Create API Key (Sending access). Copy it once.
2. Supabase dashboard -> project ALQIRAA -> **Authentication ->
   Emails -> SMTP Settings** -> Enable custom SMTP:
   Host `smtp.resend.com`, Port `465`, Username `resend`,
   Password = the Resend API key, Sender email = an address on a
   domain you verified in Resend (Resend -> Domains -> Add domain,
   add the DNS records it shows; for a quick test Resend's
   `onboarding@resend.dev` sender only delivers to your own email).
   Sender name `ALQIRAA`. Save.
3. Then **Authentication -> Emails -> Templates**: Magic Link +
   Confirm sign up + Reset password — put `{{ .Token }}` in subject
   and body (template in step 5). Save each.
4. Test: sign up in the app; the email now shows the 6-digit code
   and the link. Both work.

## 6. Redirect URLs (needed for Apple / Google)

Dashboard → **Authentication → URL Configuration → Redirect URLs**, add:

```
alqiraa://auth-callback
exp://**/--/auth-callback
```

> ⚠️ **Wildcard warning:** `exp://**/--/auth-callback` matches ANY
> Expo Go project, so a malicious Expo Go app could receive a victim's
> auth callback. Keep it only while developing in Expo Go, and
> **remove it from the redirect allow list before public launch /
> store submission** (dev/production builds only need
> `alqiraa://auth-callback`).

The first is the real app (dev/production builds); the second lets it work
in Expo Go during development. The app computes its redirect with
`Linking.createURL('auth-callback')` (see `AUTH_REDIRECT_URL` in
`src/auth.tsx`).

## 6b. Auth hardening (dashboard, free — do before public launch)

Dashboard → **Authentication → Sign In / Providers → Email** and
**Authentication → Bot and Abuse Protection** / **Rate Limits**:

- **Password policy:** minimum length at least 8 (10–12 preferred),
  enable leaked-password protection if the plan allows, and enable
  secure password change. Client-side checks alone are bypassable via
  the public API.
- **CAPTCHA:** enable hCaptcha or Cloudflare Turnstile (both free)
  under Bot and Abuse Protection. NOTE: once enabled, the app must
  pass `captchaToken` on sign-up / OTP / resend / password-reset
  calls — enable it together with that app change, not before, or
  sign-in breaks.
- **OTP expiry & rate limits:** set mail OTP expiry short (e.g. 10
  minutes) and review/tighten Auth rate limits (OTP sends/verifies,
  sign-ups, email sends per hour) so the free SMTP quota cannot be
  burned by scripted requests.

## 7. Google sign-in (free — needs Zakaria's Google account, ~10 min)

1. https://console.cloud.google.com → create/select a project →
   **APIs & Services → OAuth consent screen**: External, app name
   `ALQIRAA`, your support email. Scopes: just email/profile
   (defaults). Publish the consent screen (or add test users first).
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   Authorized redirect URI:
   `https://hhisihhnrrwzviuowmfg.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client secret** into Supabase →
   **Authentication → Sign In / Providers → Google**, enable it, save.

## 8. Sign in with Apple

App Store guideline 4.8: if you offer Google sign-in on iOS, you must also
offer Sign in with Apple. ALQIRAA's auth screen already shows both buttons
together. Two ways to make the Apple button work:

- **Web flow (what the code does today):** needs an Apple Developer
  account. In the Apple Developer portal create a **Services ID** with
  "Sign in with Apple" enabled, domain `hhisihhnrrwzviuowmfg.supabase.co`,
  return URL `https://hhisihhnrrwzviuowmfg.supabase.co/auth/v1/callback`, plus a
  **Sign in with Apple key**. Paste Services ID / Team ID / Key ID / key
  into Supabase → **Authentication → Providers → Apple** (it generates
  the client secret for you). Users see a web sheet — works, slightly
  less slick than native.
- **Native flow (future upgrade):** add `expo-apple-authentication`,
  enable the Sign in with Apple capability, use a dev build (not Expo
  Go), and pass the identity token to
  `supabase.auth.signInWithIdToken({ provider: 'apple', token })`.
  Best UX; do it before App Store submission if you can.

Until Apple is configured its button stays hidden automatically.
But **don't ship Google/Facebook without Apple on iOS**, or App
Review will reject under 4.8 — enable Apple when the paid developer
account exists, before App Store submission. Testing in Expo Go /
Android meanwhile is fine.

## 8b. Facebook sign-in (free — needs Zakaria's Meta account, ~10 min)

1. https://developers.facebook.com -> Create App (Consumer) -> add
   **Facebook Login** product.
2. Facebook Login -> Settings -> Valid OAuth Redirect URI:
   `https://hhisihhnrrwzviuowmfg.supabase.co/auth/v1/callback`
3. Copy App ID + App Secret into Supabase -> **Authentication ->
   Sign In / Providers -> Facebook**, enable, save.
   (App must be switched Live for non-tester users.)

## 9. Wiring (one-time, in code)

`AuthProvider` must wrap the app **inside** `StoreProvider` in
`app/_layout.tsx` (it reads the store to build sync snapshots), and the
profile/auth routes need entry points (e.g. a Profile row in More):

```tsx
<StoreProvider>
  <AuthProvider>
    <Tabs />
  </AuthProvider>
</AuthProvider>
```

Routes: `/profile` and `/auth` (file-based, already created). If the
provider is missing, the screens degrade to the honest signed-out state
instead of crashing — but sign-in won't work until it's wired.

## 10. Test checklist

- [ ] Signed out: whole app works; profile shows local stats + name editor.
- [ ] Email: code arrives, wrong code errors cleanly, correct code signs in.
- [ ] Sign in on a second device/simulator: bookmarks + progress appear.
- [ ] Sync both devices at the same moment: both survive (the push is
      compare-and-swap on `updated_at`; the loser re-pulls, re-merges
      and retries once instead of overwriting).
- [ ] Add a bookmark on each device while the other is closed: both survive
      (bookmarks merge by union; note a bookmark deleted on one device can
      reappear if another device still holds it — deliberate, losing
      bookmarks silently would be worse).
- [ ] Profile shows sync status; "Sync" row forces a sync.
- [ ] Sign out: local data remains, app fully usable.
- [ ] Delete account: row gone from `user_data`, user gone from
      Authentication → Users, local data wiped, app still works.
- [ ] Airplane mode: app fully usable; sync error is shown, nothing lost.

## App Store notes

- **Privacy labels:** if accounts are live, declare *Email address* and
  *User content* (bookmarks/progress) as **linked to the user**, used for
  **App Functionality** only, **not** used for tracking. Precise location
  is never uploaded (stripped in `src/sync.ts`).
- **Account deletion** is in-app (Profile → Delete account), satisfying
  guideline 5.1.1(v).
- Mention in the listing that the account is optional and the app is free
  with no ads — it's a selling point, and it's true.
