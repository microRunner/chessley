# Chessley — Rated Bots & AI Game Review

Personal Chess.com-style chess trainer with local **Stockfish WASM** bots, Chess.com/PGN import, deterministic tactical motif detection (discovered check, forks, pins, skewers, hanging pieces, missed mates), and a **Stockfish-grounded AI Coach** powered by **Gemini 4 (`gemini-4-hydrogen` / `gemini-4-neon`)** (with OpenAI & Anthropic options).

## Quick Start (Local Testing)

1. Copy `.env.example` to `.env` and add your Gemini API key (leave `ACCESS_PASSPHRASE` blank for open local testing):
   ```bash
   cp .env.example .env
   ```
2. Copy Stockfish WASM assets (first time only, or run automatically by `npm run build`):
   ```bash
   npm run copy:stockfish
   ```
3. Start both backend (`:8080`) and Vite frontend (`:5173`):
   ```bash
   npm run dev
   ```
4. Open **http://localhost:5173** in your browser.

## Deploy to GCP Cloud Run

Deploy directly from source (builds the multi-stage `Dockerfile` via Cloud Build):

```bash
gcloud run deploy chessley \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 512Mi \
  --min-instances 0 \
  --max-instances 2 \
  --set-env-vars "ACCESS_PASSPHRASE=choose-a-strong-passphrase,GEMINI_API_KEY=your-gemini-key"
```

> Tip: For extra security, store `GEMINI_API_KEY` and `ACCESS_PASSPHRASE` in **GCP Secret Manager** and pass `--set-secrets="GEMINI_API_KEY=gemini-api-key:latest,ACCESS_PASSPHRASE=chessley-passphrase:latest"`.
