# Chessley Architecture

Chessley splits heavy chess search and tactical pattern extraction onto the **client (browser Web Worker)** while keeping LLM API keys, Chess.com proxying, passphrase authentication, and Firestore persistence safely on the **Cloud Run server**.

---

## 1. Anti-Hallucination AI Coaching Pipeline

LLMs alone notoriously hallucinate illegal chess moves and phantom tactics. Chessley prevents this by making **Stockfish 17.1 WASM + a deterministic tactical geometry engine** the sole source of truth:

```text
[Board FEN + Played Move]
          │
          ▼
1. Stockfish 17.1 WASM (Web Worker, MultiPV=2)
   • Evaluates position before & after move
   • Produces top principal variations (best line + opponent refutation)
          │
          ▼
2. Win-Probability Classifier (src/engine/analyzer.ts)
   • Converts centipawns/mate → win probability (0..100%)
   • Classifies Brilliant, Great, Best, Excellent, Good, Book,
     Inaccuracy, Mistake, Miss, Blunder
   • Computes CAPS-style per-move & game Accuracy %
          │
          ▼
3. Deterministic Tactical Motif Extractor (src/engine/tactics.ts)
   • Inspects ray geometry on chess.js board state
   • Tags Discovered Check, Double Check, Discovered Attack,
     Knight/Pawn/Queen Forks, Absolute & Relative Pins, Skewers,
     Hanging Pieces, Back-Rank Checkmate, Missed Forced Mate
   • Emits exact board arrow coordinates & motif squares
          │
          ▼
4. Grounded AI Coach (server/coach.ts → Gemini 4 Neon / Carbon / Hydrogen)
   • Receives verified JSON facts ONLY
   • Writes concise, intermediate-friendly coaching prose
   • Supports batched Key Moments, single-move Re-explain,
     "What if?" board exploration, and multi-turn Ask Coach Chat
```

### Auto-Verified Follow-up Chat (`POST /api/coach/chat`)
When a player challenges Coach in the follow-up chat—e.g., *"Why play `Bxf7+` if the king takes? What about `Bf1`?"*—the frontend parses legal SAN moves from the question, runs a quick Stockfish evaluation on any mentioned alternative move, and passes the verified evaluation and refutation line into the chat context before calling the LLM.

---

## 2. Move Classification & Accuracy Math

- **Win Probability (White perspective):**
  $$\text{WP}(cp) = 50 + 50 \cdot \left(\frac{2}{1 + e^{-0.00368208 \cdot \text{clamp}(cp, -1500, 1500)}} - 1\right)$$
- **Per-Move Accuracy:**
  $$\text{Acc}(\Delta) = \text{clamp}\left(103.1668 \cdot e^{-0.04354 \cdot \Delta} - 3.1669,\; 0,\; 100\right)$$
- **Miss (`✕`) vs. Blunder (`??`):**
  If a player had a winning tactical chance ($\text{WP}_{\text{before}} \ge 68\%$) and missed it while keeping the game roughly playable ($\text{WP}_{\text{after}} \ge 44\%$), Chessley labels it a **Miss (`✕`)** rather than a Blunder (`??`), matching Chess.com's intuition.

---

## 3. Dual-Layer Storage (`IndexedDB` + `GCP Firestore`)

`src/storage/db.ts` implements a clean dual-layer `StorageAdapter`:

- **Local Development (no `FIRESTORE_DATABASE_ID`):** 100% browser IndexedDB (`chessley_db`) with JSON Export/Import backup.
- **Cloud Run Deployment (`FIRESTORE_DATABASE_ID` set):** Read-through & write-through sync with isolated `chessley_*` collections in Firestore (`chessley_games`, `chessley_analyses`, `chessley_coach`, `chessley_drills`, `chessley_bot_stats`, `chessley_meta`) while maintaining IndexedDB as a fast local cache.

---

## 4. Security Model

- Passphrase verification uses SHA-256 + `crypto.timingSafeEqual` with per-IP rate limiting.
- Successful login issues an `HttpOnly`, `SameSite=Lax`, `Secure` (production) HMAC-SHA256 signed session cookie valid for 14 days (persisted across Cloud Run cold starts via `SESSION_SECRET`).
- All `/api/coach/*`, `/api/chesscom/*`, and `/api/data/*` routes require a valid session cookie whenever `ACCESS_PASSPHRASE` is configured.
