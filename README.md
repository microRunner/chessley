<p align="center">
  <img src="docs/assets/banner.svg" alt="Chessley — Rated Bots & Stockfish-Grounded AI Game Review" width="100%" />
</p>

<p align="center">
  <a href="https://chessley-570480688616.us-central1.run.app"><img src="https://img.shields.io/badge/Live%20App-Cloud%20Run-81b64c?style=for-the-badge&logo=googlecloud&logoColor=white" alt="Live App" /></a>
  <a href="https://microrunner.github.io/chessley/"><img src="https://img.shields.io/badge/Showcase-Website-22d3ee?style=for-the-badge&logo=githubpages&logoColor=161512" alt="Project Website" /></a>
  <img src="https://img.shields.io/badge/Engine-Stockfish%2017.1%20WASM-3178c6?style=for-the-badge" alt="Stockfish 17.1 WASM" />
  <img src="https://img.shields.io/badge/AI%20Coach-Gemini%204%20Neon-8e75b2?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini 4 Neon" />
  <img src="https://img.shields.io/badge/Storage-Firestore%20%2B%20IndexedDB-f59e0b?style=for-the-badge&logo=firebase&logoColor=white" alt="Firestore + IndexedDB" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-zinc?style=for-the-badge" alt="MIT License" /></a>
</p>

<p align="center">
  <strong>Chessley</strong> is a self-hosted, Chess.com-inspired personal chess training studio.<br />
  Play calibrated bots, import your Chess.com or PGN games, run unlimited Stockfish 17.1 Game Reviews in your browser, catch missed discovered checks &amp; forks, debate moves directly with an AI Coach, and drill your own mistakes—with zero paid chess subscription.
</p>

---

## Live Preview — AI Game Review

<p align="center">
  <img src="docs/screenshots/game-review.png" alt="Chessley AI Game Review showing move badges, best-move arrows, Gemini coach explanation, and move list" width="96%" />
</p>

> *Real Chessley Game Review: live eval bar, Chess.com-style move classification badge (`?!`), green best-move arrow (`Bxf7+`), Stockfish-grounded Gemini Coach explanation, Show Best Line, Retry Move, "What if?" board exploration, interactive Ask Coach follow-up chat, and auto-scrolling Move List.*

---

## What Chessley Can Do

### 1. Play 11 Named Rated Bots (`~450` → `~2200 Elo`)
- **Calibrated Local Engine:** Runs **Stockfish 17.1 WASM** inside a browser Web Worker (`UCI_LimitStrength`/`UCI_Elo` + controlled inaccuracy sampling and thematic opening repertoires per bot).
- **3 Play Modes:**
  - **Challenge:** Pure game—no hints, no takebacks, no eval bar.
  - **Assisted:** On-demand best-move hint arrows and takebacks.
  - **Coach:** Live eval bar + real-time blunder & missed-tactic alerts mid-game (with optional *"Ask AI Coach"*).
- **Flexible Clocks & Controls:** Unlimited (default), `5|0`, `10|0`, `15|10`, side selection, move sounds, promotion picker, right-click arrows, and persistent W/D/L badges per bot.

| Tier | Bot | Approx Elo | Playstyle |
| :--- | :--- | :---: | :--- |
| **Beginner** | 🐣 Milo | `~450` | Casual & Friendly |
| **Beginner** | 🌻 Clara | `~700` | Develops Quickly |
| **Club** | 🦊 Vex | `~950` | Early Queen Attacks |
| **Club** | 🛡️ Sven | `~1100` | Solid London Player |
| **Intermediate** | ⚡ Maya | `~1250` | Tactical Opportunist |
| **Intermediate** | 🔥 Mateo | `~1350` | Gambit Brawler |
| **Intermediate** | 🎯 Priya | `~1450` | Classical & Disciplined |
| **Intermediate** | 🐺 Artem | `~1550` | Sicilian Counterpuncher |
| **Advanced** | 👑 Elena | `~1700` | Positional Squeeze |
| **Advanced** | 🦅 Viktor | `~1950` | Candidate Master |
| **Advanced** | 🏛️ Athena | `~2200` | Master Boss |

---

### 2. Unlimited Chess.com-Style Game Review
- **10 Move Classifications with Board Badges:** `!!` Brilliant, `!` Great, `★` Best, `✓` Excellent, `•` Good, `📖` Book, `?!` Inaccuracy, `?` Mistake, `✕` Miss (Missed Opportunity), and `??` Blunder.
- **Accuracy % & Estimated Game Rating:** Win-probability delta accuracy model per side + clickable **Advantage Graph** + ECO opening recognition (65+ named openings).
- **Deterministic Tactical Motif Detector:** Automatically detects and draws tactical arrows for **Discovered Check**, **Double Check**, **Discovered Attack**, **Knight / Pawn / Queen Forks**, **Absolute & Relative Pins**, **Skewers**, **Hanging Pieces**, **Back-Rank Checkmate**, and **Missed Forced Mate**.
- **Interactive Review Tools:**
  - **Show Best Line / Show Refutation:** Step through Stockfish's exact continuation right on the board.
  - **Retry Move:** Rewinds before your mistake, hides the answer, and challenges you to find a winning move with progressive motif hints.
  - **"What if?" Explorer:** Play any alternative move on the board → Stockfish evaluates it live → ask Coach why it works or fails.
  - **Key Moments Walkthrough:** Jump straight across the turning points of the game, with keyboard shortcuts (`←` `→` `Home` `End`) and an auto-scrolling Move List.

---

### 3. Debate & Chat with Your Stockfish-Grounded AI Coach
- **Zero Hallucinations:** Stockfish 17.1 + the deterministic Tactical Motif Detector compute ground-truth lines and motifs *first*; the LLM only explains verified positions and lines.
- **Ask Coach a Follow-up:** Disagree with a sacrifice (e.g., *"Why play `Bxf7+` if the king just takes my bishop?"*)? Chat directly with Coach on any move using quick chips or freeform questions.
- **Smart Move Auto-Verification:** Mention another move in chat (like *"What about `Bf1`?"*) and Chessley automatically evaluates it with Stockfish before passing the facts to the Coach.
- **Multi-Provider Support:** Defaults to **`gemini-4-neon`** (with **`gemini-4-carbon`**, **`gemini-4-hydrogen`**, **OpenAI**, and **Anthropic Claude** selectable in Settings, plus 1-click **Re-explain**).

---

### 4. Personal "Train Your Mistakes" Puzzle Queue
- Every blunder, mistake, and missed tactic from your bot games and imported Chess.com/PGN games is automatically harvested into a personal **Train Mistakes** drill queue.
- Filter by **Tactical Motif** (*Discovered Check*, *Knight Fork*, *Absolute Pin*, *Hung a Piece*, *Missed Mate*) or status (*Due* / *Mastered*), solve interactively with hints, or jump straight back to the original game.

---

### 5. Play with a Friend (Online Room & Pass-and-Play)
- **Online Live Rooms (2 Devices):** Create a room to get a 6-character code and shareable invite URL (`/?room=CODE`), backed by **GCP Firestore** so both players stay synced across devices.
- **Pass & Play (Same Device):** Side-by-side play with optional auto-flip board and chess clocks.
- **Both-Sides AI Game Review:** Friend matches automatically review **both players' key moments** (while Bot / Chess.com / PGN reviews focus strictly on your moves).

### 6. Import From Anywhere + Cloud Sync
- **Chess.com Username Import:** Enter any Chess.com username to browse monthly archives and launch Game Review in one click.
- **PGN & FEN Support:** Paste PGN, upload `.pgn` files, or paste any FEN position to practice against a bot.
- **Dual-Layer Persistence:** Syncs games, analyses, cached Coach explanations, Mistake Drills, and bot stats to **GCP Firestore** across devices (with **IndexedDB** local caching + JSON backup/restore).

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Browser["Browser Client (React 18 + Vite + Tailwind)"]
      UI["Native SVG Pointer Board\nPlay • Import • Review • Train"]
      SF["Stockfish 17.1 WASM\n(Web Worker)"]
      TAC["Deterministic Tactical\nMotif Extractor"]
      IDB["IndexedDB Cache"]
      UI <--> SF
      SF --> TAC
      UI <--> IDB
    end

    subgraph CloudRun["GCP Cloud Run (Express + TypeScript)"]
      AUTH["Passphrase Gate\n(HMAC HttpOnly Cookie)"]
      COACH["/api/coach/*\nExplain • Batch • What-If • Chat"]
      CC["/api/chesscom/*\nPublic API Proxy"]
      DATA["/api/data/*\nFirestore Sync API"]
    end

    UI <--> AUTH
    AUTH --> COACH
    AUTH --> CC
    AUTH --> DATA

    COACH --> GEM["Gemini 4 Neon / Carbon\n(or OpenAI / Anthropic)"]
    CC --> CHESSCOM["api.chess.com"]
    DATA --> FS["GCP Firestore\n(chessley_* collections)"]
```

For a deeper technical breakdown (win-probability math, tactical ray detection, and security), see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Quick Start (Local)

### Prerequisites
- **Node.js 20+** (tested on Node 22)
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey) *(optional—the board, bots, Stockfish review, and tactical detector all work offline without a key)*

### Run Locally
```bash
git clone https://github.com/microRunner/chessley.git
cd chessley
npm install

# Configure API key (leave ACCESS_PASSPHRASE blank for open local testing)
cp .env.example .env

# Copy Stockfish 17.1 WASM assets into public/stockfish/
npm run copy:stockfish

# Start dev servers (Express :8080 + Vite :5173)
npm run dev
```

Or build and run the single-port production bundle:
```bash
npm run build
npm start
# Open http://localhost:8080
```

---

## Deploy to GCP Cloud Run

Deploy directly from source using the included multi-stage [`Dockerfile`](Dockerfile) (scales to zero when idle):

```bash
gcloud run deploy chessley \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 512Mi \
  --min-instances 0 \
  --max-instances 2 \
  --set-env-vars "ACCESS_PASSPHRASE=your-passphrase,SESSION_SECRET=$(openssl rand -hex 32),GEMINI_API_KEY=your-gemini-key,FIRESTORE_DATABASE_ID=your-firestore-db"
```

### Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `PORT` | No | HTTP listen port (default `8080`; injected automatically by Cloud Run) |
| `GEMINI_API_KEY` | Recommended | Google Gemini API key (`gemini-4-neon` default) |
| `OPENAI_API_KEY` | Optional | Enables OpenAI provider in Settings |
| `ANTHROPIC_API_KEY` | Optional | Enables Anthropic Claude provider in Settings |
| `ACCESS_PASSPHRASE` | Recommended (Prod) | Locks the web app & API behind a passphrase login screen |
| `SESSION_SECRET` | Recommended (Prod) | Signs 14-day `HttpOnly` session cookies across cold starts |
| `FIRESTORE_DATABASE_ID` | Optional | Enables cross-device GCP Firestore sync using `chessley_*` collections |

---

## Testing & Verification

```bash
npm run typecheck   # Strict TypeScript check (client + server)
npm test            # Vitest suite: tactical motif detection, move classifier, & React UI E2E tests
npm run build       # Full server + Vite client + Stockfish WASM bundle
```

---

## Project Structure

```text
chessley/
├── server/                 # Express TypeScript backend
│   ├── index.ts            # API routes & static SPA server
│   ├── coach.ts            # Stockfish-grounded Gemini / OpenAI / Anthropic coach
│   ├── store.ts            # GCP Firestore persistence adapter
│   ├── auth.ts             # Passphrase gate + HMAC cookie sessions
│   └── chesscom.ts         # Chess.com public archives proxy
├── src/
│   ├── engine/             # Stockfish WASM worker, bots, ECO openings, analyzer, tactical detector
│   ├── components/         # Native SVG Pointer Board, Cburnett pieces, EvalBar, AdvantageChart
│   ├── pages/              # PlayBots, Import, Review, TrainMistakes, History, Settings
│   └── storage/            # Dual-layer Firestore + IndexedDB StorageAdapter
├── shared/types.ts         # Shared TypeScript contracts
├── docs/                   # Showcase website (GitHub Pages), architecture docs & screenshots
└── Dockerfile              # Multi-stage Node 22 Cloud Run container
```

---

## License

MIT © [microRunner](https://github.com/microRunner/chessley)
