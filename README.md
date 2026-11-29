# Hangtag

Kitchen records by voice, for small restaurants, hotels and caterers in India.

A cook says what happened in Hindi, Hinglish or English, for example "milk 10 packets aaya, fridge 3 degree". The app turns it into records, asks only for what is missing, reads the numbers back, and saves once the cook says yes. Each saved record hangs as a paper ticket on a 3D rail. The manager sees which daily checks are done and downloads the day as a PDF or CSV and sees the last 7 days.

It is a record keeping aid. It does not certify food safety and is not approved by FSSAI.

## Run

```
docker compose up --build
```

Open http://localhost:3000. No API keys and no `.env` file are needed. Without Docker: `npm install` then `node server.js` (Node 18 or newer). The only dependency is `pg`, and it is loaded only when `DATABASE_URL` is set.

On the first screen, create a kitchen (email and password) or tap "Try a demo kitchen".

The product name is read from `APP_NAME` (default in `config.js`).

## Checks it understands

Fridge and freezer temperature, cooked food temperature, deliveries (item, quantity, unit), cleaning (kitchen, floor, tables, equipment), hand washing, pest checks, food discarded (item, expired or spoiled), staff health, oil change. One sentence can hold several records. Hindi in Roman or Devanagari letters, Hindi number words and English are supported.

## How it works

- Voice: the browser's built-in speech recognition (Chrome or Edge, internet and microphone needed). The audio goes to the browser vendor, not to this app. If voice is unavailable or the mic is denied, the app says so and typing and the quick buttons work the same.
- `parser.js`: a local rule-based parser. No model, no paid API, no key.
- Limits (fridge, freezer, cooked minimum) are set by the manager. Readings outside them are flagged on the record and the PDF.
- `pdf.js` writes the daily PDF with no library.
- Accounts: one login per kitchen. Passwords are hashed with scrypt, sessions are signed HttpOnly cookies, repeated wrong passwords are rate limited. Each kitchen has its own records and limits.
- Reminders: the manager sets "by" times for the fridge check, hand wash and cleaning. A late check shows at the top of the station and in the report, and as a browser notification if allowed. This works only while the page is open. There is no push.
- WhatsApp: the report has a button that opens WhatsApp with the day's summary written. The person taps send. Nothing is sent automatically.
- Storage: `data/hangtag.json` (a Docker volume) by default. If `DATABASE_URL` is set, Postgres is used instead and the tables are created on start. If the database cannot be reached, the app logs it and falls back to the file.
- Front end: GSAP and Three.js, bundled in `public/vendor` so nothing loads from a CDN. Fonts are bundled too. If WebGL is not available the app falls back to a plain layout.

## Performance

The 3D rail caps the pixel ratio (1.5 on phones, 1.75 on desktop), uses a smaller shadow map on phones, stops drawing while the report page covers it or the tab is hidden, and lowers its quality by itself if frames run slow. Reduced motion is respected.

## Hosting note

The demo runs on a free Render web service. It sleeps after 15 minutes without traffic, so the first load can take up to a minute. Its own disk resets on restart, so the demo keeps kitchens and records in a free Postgres database (set `DATABASE_URL`). Without `DATABASE_URL` the app uses a JSON file, which needs a volume on any Docker host to survive restarts.

## Test

```
node test.js
node test-api.js
```

## Licences of bundled libraries

GSAP (standard no-charge licence), Three.js (MIT), Bricolage Grotesque, Instrument Serif and JetBrains Mono (SIL OFL).

## Limits

- Speech recognition quality depends on the browser and the room. Type the entry if it fails.
- The parser knows a fixed set of common items and areas.
- One login per kitchen. No staff roles, no audit trail against tampering, no password reset.
- Reminders and the WhatsApp button need a person and an open page. There is no automatic message.

## License

MIT. See `LICENSE`. The bundled GSAP and three.js files keep their own licences.
