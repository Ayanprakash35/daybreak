# Daybreak: Morning Brief

**A daily edition of everything you may have missed.** It's one page, written fresh every morning, with a checklist for the day, your mail and calendar, your schoolwork, news, sport and new videos from the channels you follow.

It's inspired by the Morning Brief in the Dia browser, but it runs on your own Mac, is free, and covers more ground.

![Morning Brief — light](docs/screenshot.png)

<details>
<summary>Dark mode</summary>

![Morning Brief — dark](docs/screenshot-dark.png)
</details>

## What's in an edition

| Section | What it shows | Source |
|---|---|---|
| **To-dos** | A checklist you tick off through the day. Items come from your mail, calendar and deadlines, plus anything you add. Unfinished items carry over, and the browser tab shows how many are left. | The AI editor (Claude, or an open model via OpenCode Go) reads your mail, calendar and deadlines and writes the list |
| **Today** | Your calendar with a one-line prep note for each event | Google Calendar, Outlook |
| **Flights** | A boarding pass with a countdown, check-in and gate cut-offs, and the plane's live position once it takes off. Flights within India for now. Delays and gate changes aren't covered | You add the ticket; positions from [adsb.lol](https://adsb.lol) and [adsb.fi](https://adsb.fi) |
| **Schoolwork** | Pending assignments, plus your own IAs, EEs, TOK, CAS work and tests with due dates | Indus LMS (via [induslms-agent](https://github.com/StrangeSid/induslms-agent)) + manual |
| **While you were away** | What happened since your last brief | Mail, school, calendar |
| **Inbox** | Gmail and Outlook sorted into *Needs you*, *Worth knowing* and *Newsletters* | Gmail API, Microsoft Graph (or Apple Mail) |
| **News** | World, India, Local and Economy & Markets, with images, short summaries and links to every source | BBC, Times of India, The Hindu, The Economist, Bing News |
| **Sport** | Tennis and Formula 1 recaps | BBC Sport, ESPN, Formula1.com |
| **YouTube** | New uploads from your subscriptions, with lengths and a few picks | YouTube Data API + channel feeds |
| **Weather** | Today's forecast for your city | Open-Meteo |

News, sport and weather work with no setup at all. Each account you connect switches on another section. Without an Anthropic API key, simple rules sort the mail and the news headlines appear as published, with no rewrites.

## Quick start

```bash
git clone https://github.com/Ayanprakash35/daybreak.git
cd daybreak
npm install
npm start          # → http://localhost:4242
```

To see the full layout with sample mail and schoolwork before connecting anything, run `npm run demo`.

To connect Claude, Gmail, Google Calendar, YouTube, Outlook and the LMS, and to have it run every morning, follow **[SETUP.md](SETUP.md)**.

## The website version

[daybreak.ayan15.xyz](https://daybreak.ayan15.xyz) is the same page for anyone, with nothing to install and no account. Each visitor sets up their own cities, topics, feeds and YouTube channels, and can add their own AI key, Google client ID and Microsoft client ID.

- It runs inside the visitor's browser. Settings, keys, sign-ins and to-dos stay in that browser's storage and never reach the website. Mail goes straight from Google or Microsoft to the browser, and on to the visitor's AI service if they added one.
- The only server code is a small relay for news feeds ([site/worker.js](site/worker.js)), because browsers can't read other sites' feeds directly. It sees the address of each feed, and nothing else.
- It can't run while it's closed, so it writes the day's edition when you open it. The LMS, Apple Mail and the encrypted phone copy need the Mac version.
- To host your own: `npx wrangler login`, then `node scripts/site-build.mjs --deploy daybreak.example.com` with a domain that's on your Cloudflare account.

## On your phone and iPad

`npx wrangler login`, then `node scripts/cloud-deploy.mjs`, puts a private copy on your own Cloudflare account (the free plan is enough). Choose a passphrase under **Phone and iPad** at the bottom of the page, then open the address it shows on your phone.

- Your Mac encrypts everything before it's uploaded (AES-GCM, key derived from the passphrase with PBKDF2). Cloudflare only stores sealed data. The passphrase itself isn't stored anywhere; the Mac keeps the derived key in `data/cloud.json`, and each signed-in device keeps it in its browser.
- After the first sign-in you can switch to a passkey and open it with Touch ID or Face ID. The passkey's own secret (WebAuthn PRF) locks a copy of the keys, so the server still can't open anything. Needs iOS or iPadOS 18.
- Changes sync both ways. The Mac checks every 20 seconds while it's awake; anything you change while it's asleep or you're offline waits its turn.
- A phone can edit to-dos, schoolwork, the calendar, flights, the layout and settings. It can't connect or disconnect accounts or change the passphrase.

## How it works

```
 Gmail ─┐  Outlook ─┐  Calendars ─┐  Indus LMS ─┐  RSS / Bing News ─┐  YouTube ─┐
        └───────────┴──────────────┴─────────────┴──────────────────┴───────────┘
                                         │  gathered in parallel at 07:00
                                         ▼
                        Claude or DeepSeek (via OpenCode Go) writes the edition:
                to-dos · mail triage · recaps · story summaries · video picks
                                         │
                                         ▼
                     data/brief.json  →  http://localhost:4242  (opens in your browser)
```

- **Node 20+**. Apart from the Anthropic SDK and `zod`, it has no dependencies.
- `server.js`: the local server, sign-in flows, and the daily schedule. It checks the wall clock each minute, so a sleeping Mac still gets its edition, opened in your browser, on wake.
- `lib/brief.js`: gathers every source and saves the edition.
- `lib/ai.js`: the editor prompt and output schema for Claude or OpenCode Go, with a plain-rules fallback.
- `lib/feeds.js`: news, sport, YouTube and weather.
- `public/`: the page (plain HTML, CSS and JS).
- `config.json` (created on first run): your sections, feeds, city and time. Add any RSS feed or Bing News search as a section.

## Privacy

Everything runs on your machine and the server listens only on `127.0.0.1`. Sign-in tokens, your to-dos and your schoolwork stay in `data/`, and `.env`, `config.json` and `data/` are git-ignored. When an AI editor is switched on, its provider (Anthropic or OpenCode) receives the subjects and parts of the text of your recent mail (up to about 1,200 characters each, plus short extracts of related mail, mail you sent and attachments), event titles, headlines and video titles.

## License

MIT
