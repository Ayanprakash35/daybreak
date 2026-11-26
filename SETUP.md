# Daybreak — your Morning Brief

A local page at **http://localhost:4242** with a fresh edition every morning:

- **To-dos**: pulled from your mail, calendar and schoolwork, plus your own. Ticks are saved and unfinished items carry over.
- **Today**: Google and Outlook calendars, with a prep note for each event.
- **Schoolwork**: pending Indus LMS work, plus your own IAs, EEs, TOK, CAS work and tests, with due dates.
- **While you were away** and **Inbox**: Gmail (personal) and Outlook (school), sorted into *needs you*, *worth knowing* and *newsletters*.
- **News**: World, India, Local, Economy & Markets, with images, a summary for each story and links to every source.
- **Sport**: Tennis and Formula 1 recaps.
- **YouTube**: new uploads from the channels you subscribe to.

News, sport and weather work straight away. Each step below switches on another part.

```bash
cd daybreak
npm start            # http://localhost:4242
npm run demo         # layout preview with sample mail/school data (port 4242 unless PORT is set)
npm run brief        # build one edition from the command line and exit
```

Copy `.env.example` to `.env`, then fill it in as you go.

---

## 1. AI editor: summaries, to-dos and recaps

Daybreak can use either of two AI editors. `config.json` → `ai.provider` is `"auto"` by default, which uses Claude if its key is set, otherwise OpenCode Go.

### Option A: OpenCode Go (open models such as DeepSeek)

1. With an OpenCode Go subscription, copy your API key from opencode.ai → Console.
2. Put it in `.env` as `OPENCODE_API_KEY=...`.
3. Pick the model in `config.json` → `ai.opencodeModel` (default `deepseek-v4.1-flash`) and `ai.opencodeEffort` (default `max`).

Usage counts against your Go allowance. Some models (DeepSeek V4.1 Flash included) only work after an owner enables **Global** under Settings → Privacy → Regions in the OpenCode console.

### Option B: Claude

Without an AI editor, the brief still works, but it uses simple rules: headlines with no rewrites and no "While you were away" section.

1. Go to console.anthropic.com → **API keys** → create a key.
2. Put it in `.env` as `ANTHROPIC_API_KEY=...`.

One edition a day costs a few cents (it uses `claude-opus-5-5`, which you can change in `config.json` → `ai.model`).

## 2. Indus LMS: pending schoolwork (1 min)

For Indus School students. This uses [induslms-agent](https://github.com/StrangeSid/induslms-agent) checked out at `~/induslms-agent` (change the path in `config.json` → `lms.agentDir`). Sign in once:

```bash
cd ~/induslms-agent && .venv/bin/python lms.py login you@indusschool.com
```

After that, Daybreak refreshes the token by itself. If it ever expires again, the Schoolwork card shows this same command.

## 3. Google: Gmail, Calendar, YouTube (your personal Google account, ~10 min, once)

1. Go to https://console.cloud.google.com → create a project (e.g. "Daybreak").
2. **APIs & Services → Library**: enable **Gmail API**, **Google Calendar API** and **YouTube Data API v3**.
3. **OAuth consent screen** (Google Auth Platform): user type *External*, app name "Daybreak", your email as support email.
   Under **Audience**, add your Gmail address as a test user.
   **Important:** while the app is in *Testing*, Google expires the sign-in every 7 days. To avoid that, click **Publish app** (to *In production*).
   You'll see an "unverified app" warning when you sign in. Click *Advanced → Go to Daybreak*. That's fine, because you're the only user.
4. **Credentials → Create credentials → OAuth client ID** → *Web application*.
   Authorised redirect URI: `http://localhost:4242/auth/google/callback`
5. Copy the client ID and secret into `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), restart, then click **Connect** next to Google at the bottom of the page.

## 4. Microsoft: Outlook (your school or work account, ~5 min)

1. Go to https://entra.microsoft.com (or portal.azure.com) → **App registrations → New registration**.
   - Name: Daybreak
   - Supported accounts: *Accounts in any organizational directory and personal Microsoft accounts*
   - Redirect URI: platform **Public client/native (mobile & desktop)**, URI `http://localhost:4242/auth/microsoft/callback`
2. **Authentication** → set *Allow public client flows* to **Yes**.
3. **API permissions** → Microsoft Graph → Delegated: `Mail.Read`, `Calendars.Read`, `User.Read`, `offline_access`.
4. Put the **Application (client) ID** in `.env` as `MS_CLIENT_ID`, restart, then click **Connect** next to Outlook.

If Indus has blocked students from approving outside apps, Microsoft will say "Need admin approval". In that case, Daybreak falls back to reading the school inbox from **Apple Mail**, which already has the account. Check that the account is online in Mail → Settings → Accounts.

## 5. Run it every morning

```bash
scripts/install-autostart.sh
```

This starts Daybreak at login and keeps it running. At 07:00 (change it in Settings) it writes the new edition and **opens it in your default browser**. If your Mac is asleep at that time, it does this as soon as you wake it. You can turn the auto-open off in Settings. Undo with `scripts/install-autostart.sh --remove`.

If the app lives inside Downloads, Documents or Desktop, macOS may ask whether **node** can access that folder. Click **Allow**.

---

## Customising

- **Settings** (bottom of the page): your name, city (weather + Local news), the time each edition is written, extra YouTube channels.
- **`config.json`**: news sections and their sources. Each source is either `{ "rss": "<feed url>" }` or `{ "search": "<Bing News query>" }`, and both bring images. To add a section, for example cricket:
  `{ "id": "cricket", "title": "Cricket", "kicker": "Sport", "sport": true, "sources": [{ "rss": "https://feeds.bbci.co.uk/sport/cricket/rss.xml" }] }`

## Privacy

Everything runs on your Mac. OAuth tokens and your lists are kept in `data/` (git-ignored), and the server only listens on `127.0.0.1`. When Claude is enabled, the edition's raw material is sent to the Anthropic API to be written up: subjects and short previews of mail, event titles, headlines and video titles. Full email bodies are never sent.

## Keeping keys off GitHub

Your keys live only in `.env`, and your tokens and lists only in `data/`. Both are git-ignored. If you fork this or commit changes, run this once:

```bash
scripts/install-hooks.sh
```

From then on, git refuses any commit that stages `.env`, `config.json` or `data/`, or anything that looks like an API key or token.
