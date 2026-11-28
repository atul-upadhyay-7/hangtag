# Voice Log

The product name is set in one place, `config.js` (or the `APP_NAME` environment variable).

Kitchen records by voice, for small restaurants, hotels and caterers in India.

A cook says what happened in Hindi, Hinglish or English, for example "milk 10 packets aaya, fridge 3 degree". The app turns it into a record, asks for anything missing, reads the numbers back, and saves it once the cook says yes. The manager sees which daily checks are done or missed and can download a daily PDF.

This is a record keeping aid. It does not certify food safety and is not approved by FSSAI.

## Run it

```
docker compose up --build
```

Open http://localhost:3000. No API keys or `.env` file are needed. Without Docker: `node server.js` (Node 18 or newer, no npm install).

## How it works

- Voice input uses the browser's built-in speech recognition (Chrome or Edge, microphone and internet needed). Typing works as a fallback.
- `parser.js` is a local rule-based parser for Hindi (Roman and Devanagari), Hinglish and English. It handles deliveries (item, quantity, unit), fridge readings and cleaning.
- If a field is missing, the app asks for it, then reads the record back before saving.
- The fridge limit is set by the manager (default 5 C). Readings above it are flagged on the record.
- `pdf.js` writes the daily PDF without any library.
- Records are stored in `data/logs.json` (a Docker volume).

## Test

```
node test.js
```

## Limits

- Speech recognition quality depends on the browser and the room. If it fails, type the entry.
- The parser knows a fixed set of common items and areas.
- One kitchen per install, no logins yet.
