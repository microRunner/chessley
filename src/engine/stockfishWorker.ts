import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { EngineLine } from '../../shared/types';
import type { BotProfile } from './bots';

export function pvUciToSan(fen: string, pvUci: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pvUci) {
    if (uci.length < 4) break;
    try {
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promotion = uci.length > 4 ? (uci[4] as PieceSymbol) : undefined;
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out;
}

interface SearchResult {
  bestMove: string;
  lines: EngineLine[];
}

class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners: Array<(line: string) => void> = [];
  private queue: Promise<unknown> = Promise.resolve();
  private activeStopper: (() => void) | null = null;

  private ensureWorker(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish.js');
        this.worker = worker;

        const onInitMsg = (e: MessageEvent) => {
          const text = typeof e.data === 'string' ? e.data : String(e.data ?? '');
          if (text.includes('uciok')) {
            worker.postMessage('isready');
          } else if (text.includes('readyok')) {
            worker.removeEventListener('message', onInitMsg);
            worker.addEventListener('message', (ev: MessageEvent) => {
              const line = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
              for (const fn of [...this.listeners]) fn(line);
            });
            resolve();
          }
        };

        worker.addEventListener('message', onInitMsg);
        worker.addEventListener('error', (err) => {
          reject(new Error(`Stockfish worker failed to load: ${err.message}`));
        });

        worker.postMessage('uci');
      } catch (err) {
        reject(err);
      }
    });

    return this.readyPromise;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  public stopCurrent() {
    if (this.activeStopper) {
      this.activeStopper();
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  public async evaluatePosition(
    fen: string,
    depth = 14,
    multiPv = 2,
    signal?: AbortSignal
  ): Promise<SearchResult> {
    return this.enqueue(async () => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      await this.ensureWorker();

      const chess = new Chess(fen);
      const turnSign = chess.turn() === 'w' ? 1 : -1;

      if (chess.isGameOver()) {
        return { bestMove: '', lines: [] };
      }

      const lineMap = new Map<number, EngineLine>();

      return new Promise<SearchResult>((resolve, reject) => {
        let settled = false;

        const cleanup = () => {
          const idx = this.listeners.indexOf(onLine);
          if (idx >= 0) this.listeners.splice(idx, 1);
          this.activeStopper = null;
          if (signal) signal.removeEventListener('abort', onAbort);
        };

        const finish = (bestMove: string) => {
          if (settled) return;
          settled = true;
          cleanup();
          const lines = Array.from(lineMap.values()).sort((a, b) => a.multipv - b.multipv);
          resolve({ bestMove, lines });
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          this.send('stop');
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        };

        this.activeStopper = () => {
          this.send('stop');
        };

        if (signal) signal.addEventListener('abort', onAbort);

        const onLine = (raw: string) => {
          const line = raw.trim();
          if (line.startsWith('info') && line.includes(' pv ')) {
            const depthMatch = line.match(/\bdepth\s+(\d+)/);
            const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
            const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
            const pvMatch = line.match(/\bpv\s+(.+)$/);

            if (scoreMatch && pvMatch) {
              const multipv = mpvMatch ? Number(mpvMatch[1]) : 1;
              const d = depthMatch ? Number(depthMatch[1]) : 1;
              const scoreType = scoreMatch[1];
              const rawVal = Number(scoreMatch[2]);
              // Normalize to White's perspective
              const cp = scoreType === 'cp' ? rawVal * turnSign : null;
              const mate = scoreType === 'mate' ? rawVal * turnSign : null;
              const pvUci = pvMatch[1].trim().split(/\s+/).slice(0, 10);
              const pvSan = pvUciToSan(fen, pvUci);

              lineMap.set(multipv, {
                multipv,
                cp,
                mate,
                pvUci,
                pvSan,
                depth: d,
              });
            }
          } else if (line.startsWith('bestmove')) {
            const parts = line.split(/\s+/);
            const bm = parts[1] && parts[1] !== '(none)' ? parts[1] : '';
            finish(bm);
          }
        };

        this.listeners.push(onLine);

        this.send('setoption name UCI_LimitStrength value false');
        this.send('setoption name Skill Level value 20');
        this.send(`setoption name MultiPV value ${multiPv}`);
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
      });
    });
  }

  public async getBotMove(
    fen: string,
    sanHistory: string[],
    bot: BotProfile
  ): Promise<string> {
    // 1. Check bot opening book for variety and personality
    const historyKey = sanHistory.join(' ');
    const bookChoices = bot.bookMoves[historyKey];
    if (bookChoices && bookChoices.length > 0 && Math.random() < 0.78) {
      const candidate = bookChoices[Math.floor(Math.random() * bookChoices.length)];
      const test = new Chess(fen);
      try {
        const m = test.move({
          from: candidate.slice(0, 2) as Square,
          to: candidate.slice(2, 4) as Square,
          promotion: candidate.length > 4 ? (candidate[4] as PieceSymbol) : undefined,
        });
        if (m) return candidate;
      } catch {
        // Fall through to engine search
      }
    }

    // 2. Engine search tailored to bot Elo
    return this.enqueue(async () => {
      await this.ensureWorker();
      const chess = new Chess(fen);
      if (chess.isGameOver()) return '';

      const useUciElo = bot.elo >= 1320;
      const multiPv = useUciElo ? 1 : 4;
      const lineMap = new Map<number, EngineLine>();
      const turnSign = chess.turn() === 'w' ? 1 : -1;

      return new Promise<string>((resolve) => {
        const cleanup = () => {
          const idx = this.listeners.indexOf(onLine);
          if (idx >= 0) this.listeners.splice(idx, 1);
        };

        const onLine = (raw: string) => {
          const line = raw.trim();
          if (!useUciElo && line.startsWith('info') && line.includes(' pv ')) {
            const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
            const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
            const pvMatch = line.match(/\bpv\s+(.+)$/);
            if (scoreMatch && pvMatch) {
              const multipv = mpvMatch ? Number(mpvMatch[1]) : 1;
              const rawVal = Number(scoreMatch[2]);
              const cp = scoreMatch[1] === 'cp' ? rawVal * turnSign : null;
              const mate = scoreMatch[1] === 'mate' ? rawVal * turnSign : null;
              const pvUci = pvMatch[1].trim().split(/\s+/).slice(0, 4);
              lineMap.set(multipv, { multipv, cp, mate, pvUci, pvSan: [], depth: bot.depth });
            }
          } else if (line.startsWith('bestmove')) {
            cleanup();
            const parts = line.split(/\s+/);
            const bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : '';

            if (!useUciElo && bot.inaccuracyRate > 0 && Math.random() < bot.inaccuracyRate) {
              const lines = Array.from(lineMap.values()).sort((a, b) => a.multipv - b.multipv);
              if (lines.length > 1) {
                // Pick among 2nd-4th candidate moves (slightly softer for beginner/club bots)
                const maxIdx = Math.min(lines.length - 1, bot.elo <= 750 ? 3 : 2);
                const pickIdx = 1 + Math.floor(Math.random() * maxIdx);
                const altMove = lines[pickIdx]?.pvUci[0];
                if (altMove) {
                  resolve(altMove);
                  return;
                }
              }
            }
            resolve(bestMove);
          }
        };

        this.listeners.push(onLine);

        this.send(`setoption name MultiPV value ${multiPv}`);
        if (useUciElo) {
          this.send('setoption name UCI_LimitStrength value true');
          this.send(`setoption name UCI_Elo value ${Math.min(3190, Math.max(1320, bot.elo))}`);
        } else {
          this.send('setoption name UCI_LimitStrength value false');
          this.send(`setoption name Skill Level value ${bot.skillLevel}`);
        }
        this.send(`position fen ${fen}`);
        this.send(`go depth ${bot.depth}`);
      });
    });
  }
}

export const stockfish = new StockfishEngine();
