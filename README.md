# Hangtag

Kitchen records by voice, for small restaurants, hotels and caterers in India.

A cook says what happened in Hindi, Hinglish or English, for example "milk 10 packets aaya, fridge 3 degree". The app turns it into records, asks only for what is missing, reads the numbers back, and saves once the cook says yes. Each saved record hangs as a paper ticket on a 3D rail. The manager sees which daily checks are done and downloads the day as a PDF.

It is a record keeping aid. It does not certify food safety and is not approved by FSSAI.

## Run

```
docker compose up --build
```

Open http://localhost:3000. No API keys and no `.env` file are needed. Without Docker: `node server.js` (Node 18 or newer, no install step).

The product name is read from `APP_NAME` (default in `config.js`).

## Checks it understands

Fridge and freezer temperature, cooked food temperature, deliveries (item, quantity, unit), cleaning (kitchen, floor, tables, equipment), hand washing, pest checks. One sentence can hold several records. Hindi in Roman or Devanagari letters, Hindi number words and English are supported.

## How it works

- Voice: the browser's built-in speech recognition (Chrome or Edge, internet and microphone needed). The audio goes to the browser vendor, not to this app. If voice is unavailable or the mic is denied, the app says so and typing and the quick buttons work the same.
- `parser.js`: a local rule-based parser. No model, no paid API, no key.
- Limits (fridge, freezer, cooked minimum) are set by the manager. Readings outside them are flagged on the record and the PDF.
- `pdf.js` writes the daily PDF with no library.
- Records are stored in `data/logs.json` (a Docker volume).
- Front end: GSAP and Three.js, bundled in `public/vendor` so nothing loads from a CDN. Fonts are bundled too. If WebGL is not available the app falls back to a plain layout.

## Performance

The 3D rail caps the pixel ratio (1.5 on phones, 1.75 on desktop), uses a smaller shadow map on phones, stops drawing while the report page covers it or the tab is hidden, and lowers its quality by itself if frames run slow. Reduced motion is respected.

## Hosting note

The demo runs on a free Render web service. It sleeps after 15 minutes without traffic (the first load then takes about a minute) and its disk resets on restart, so saved records are lost then. A paid plan with a disk, or any Docker host with a volume, keeps them.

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
- One kitchen per install, no logins.
