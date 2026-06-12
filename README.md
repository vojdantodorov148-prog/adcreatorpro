# Ad Creator Pro — kie.ai edition

AI ad-creative generator. Reworked from the Google Gemini / AI Studio build to run on **kie.ai (Nano Banana Pro)** with **team-editable ad styles**.

## What changed vs. the old app

- **Image API -> kie.ai.** Generation is now async (submit task -> poll -> result URL). The kie.ai key lives only in a Netlify function — it is never in the browser bundle.
- **Ad styles live in Firestore**, not in code. Add / edit / delete them from the UI (the **Styles** button). Shared across the team; only the admin can write (set by `ADMIN_EMAIL` in `src/constants.ts` and the admin email in `firestore.rules`).
- **Model + resolution selectors** (Nano Banana Pro / 2 / Flash · 1K/2K/4K).
- **Generated images are re-hosted to Firebase Storage on save**, because kie.ai result URLs expire after ~24h. This also fixes a latent bug: the old app stored base64 images inside Firestore docs, which silently fails past the 1MB/doc limit.

## How a generation works

1. Product photos are uploaded once to kie.ai's file API -> temporary URLs.
2. For each selected style, the prompt is built and a task is created (`/jobs/createTask`).
3. The browser polls (`/jobs/recordInfo`) with backoff until `success`.
4. The result URL is shown immediately. **Save Campaign** re-hosts each image to Firebase Storage and writes the campaign to Firestore.

All four kie.ai calls go through one proxy: `netlify/functions/kie.mjs`.

## Setup

```bash
npm install
npm run dev          # UI only
# For the proxy locally, use the Netlify CLI so the function + env var load:
npm i -g netlify-cli
KIE_API_KEY=your-key netlify dev
```

## Deploy to Netlify

1. Push to GitHub, connect in Netlify (build `npm run build`, publish `dist` — already in `netlify.toml`).
2. **Site settings -> Environment variables -> add `KIE_API_KEY`** (from https://kie.ai/api-key). Do not commit it.
3. Deploy.

## Firebase (one-time)

The same Firebase project carries over. Two things to do off AI Studio:

1. **Authorized domains** — Firebase console -> Authentication -> Settings -> Authorized domains -> add your Netlify domain (e.g. `your-site.netlify.app`), or Google login popups fail.
2. **Deploy the rules**:
   ```bash
   firebase deploy --only firestore:rules,storage
   ```
   `firestore.rules` adds the shared `adStyles` collection (admin-write). `storage.rules` lets signed-in users read campaign images and write only under their own folder.

The 10 default styles seed themselves into Firestore the first time the **admin** opens the app.

## Things to know

- **Model strings.** `nano-banana-pro` is confirmed from kie.ai's docs. The other two options in `src/constants.ts` (`nano-banana-2`, `nano-banana`) are convenience entries — if a call 404s, confirm the exact slug in your kie.ai dashboard and update `MODEL_OPTIONS`.
- **Brief files.** Gemini was multimodal and could read a PDF brief. Nano Banana Pro is image-gen only, so brief *files* are not fed to the model — only the **brief text** is. Dropping a `.txt` reads it into the text box; PDFs/images are ignored for generation.
- **Cost & speed.** kie.ai is pay-per-image credits, and polling adds a few seconds per image. 4K is slower and costs more than 1K/2K. Watch credit burn across multi-style, multi-ratio, multi-market runs.
- **Swapping providers later.** Everything provider-specific is in `src/lib/imageProvider.ts`. Re-implement that interface to point elsewhere; the UI doesn't change.
