import React, { useEffect, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  Brain,
  Check,
  Clock,
  Copy,
  Flag,
  Globe,
  Link2,
  Play,
  RotateCcw,
  Sparkles,
  Undo2,
  Users,
} from 'lucide-react';
import type { AppSettings, FriendRoom, GameRecord, Side } from '../../shared/types';
import { BoardWithBadge } from '../components/BoardWithBadge';
import { api } from '../utils/api';
import { storage } from '../storage/db';
import { playChessSound } from '../utils/sound';

interface TimeControlOption {
  label: string;
  initialSec: number;
  incrementSec: number;
}

const TIME_CONTROLS: TimeControlOption[] = [
  { label: 'Unlimited', initialSec: 0, incrementSec: 0 },
  { label: '5 | 0', initialSec: 300, incrementSec: 0 },
  { label: '10 | 0', initialSec: 600, incrementSec: 0 },
  { label: '15 | 10', initialSec: 900, incrementSec: 10 },
];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

interface PlayFriendPageProps {
  settings: AppSettings;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
  onReviewGame: (game: GameRecord) => void;
}

export const PlayFriendPage: React.FC<PlayFriendPageProps> = ({
  settings,
  initialRoomCode,
  onClearInitialRoomCode,
  onReviewGame,
}) => {
  const [modeTab, setModeTab] = useState<'online' | 'local'>('online');

  // --- ONLINE ROOM STATE ---
  const [hostName, setHostName] = useState('You');
  const [hostSide, setHostSide] = useState<Side>('w');
  const [joinCode, setJoinCode] = useState(initialRoomCode || '');
  const [guestName, setGuestName] = useState('Friend');
  const [roomError, setRoomError] = useState('');
  const [roomLoading, setRoomLoading] = useState(false);

  const [activeRoom, setActiveRoom] = useState<FriendRoom | null>(null);
  const [myRoomSide, setMyRoomSide] = useState<Side>('w');
  const [roomOrientation, setRoomOrientation] = useState<'white' | 'black'>('white');
  const [copiedLink, setCopiedLink] = useState(false);
  const [savedRoomGame, setSavedRoomGame] = useState<GameRecord | null>(null);
  const prevVersionRef = useRef<number>(0);

  // --- LOCAL PASS & PLAY STATE ---
  const [whiteLocalName, setWhiteLocalName] = useState('Player 1');
  const [blackLocalName, setBlackLocalName] = useState('Player 2');
  const [autoFlip, setAutoFlip] = useState(false);
  const [tcIdx, setTcIdx] = useState(0);
  const [inLocalGame, setInLocalGame] = useState(false);
  const localChessRef = useRef<Chess>(new Chess());
  const [localFen, setLocalFen] = useState(localChessRef.current.fen());
  const [localHistory, setLocalHistory] = useState<string[]>([]);
  const [localLastMove, setLocalLastMove] = useState<{ from: string; to: string } | null>(null);
  const [localOrientation, setLocalOrientation] = useState<'white' | 'black'>('white');
  const [whiteClock, setWhiteClock] = useState(0);
  const [blackClock, setBlackClock] = useState(0);
  const [localGameOver, setLocalGameOver] = useState<{
    result: '1-0' | '0-1' | '1/2-1/2';
    reason: string;
    savedGame: GameRecord;
  } | null>(null);

  const liveMoveListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialRoomCode) {
      setModeTab('online');
      setJoinCode(initialRoomCode.toUpperCase());
      onClearInitialRoomCode?.();
    }
  }, [initialRoomCode, onClearInitialRoomCode]);

  // Auto-scroll move list
  useEffect(() => {
    const el = liveMoveListRef.current;
    if (el) {
      if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      else el.scrollTop = el.scrollHeight;
    }
  }, [localHistory.length, activeRoom?.sanHistory.length]);

  // Poll active online room every 1s
  useEffect(() => {
    if (!activeRoom || activeRoom.status === 'finished') return;
    let cancelled = false;
    const poll = async () => {
      try {
        const latest = await api.getRoom(activeRoom.code);
        if (cancelled) return;
        if (latest.version !== prevVersionRef.current) {
          const moved = latest.sanHistory.length > (activeRoom.sanHistory.length || 0);
          prevVersionRef.current = latest.version;
          setActiveRoom(latest);
          if (moved) {
            const c = new Chess(latest.fen);
            if (latest.status === 'finished') playChessSound('gameEnd');
            else if (c.inCheck()) playChessSound('check');
            else playChessSound('move');
          }
          if (latest.status === 'finished' && !savedRoomGame) {
            saveOnlineRoomToHistory(latest, myRoomSide);
          }
        }
      } catch {
        // transient network error; retry next tick
      }
    };
    const id = setInterval(poll, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoom?.code, activeRoom?.status, myRoomSide]);

  // Local Pass & Play clock
  const activeTc = TIME_CONTROLS[tcIdx];
  useEffect(() => {
    if (!inLocalGame || localGameOver || activeTc.initialSec === 0) return;
    const id = setInterval(() => {
      const turn = localChessRef.current.turn();
      if (turn === 'w') {
        setWhiteClock((p) => {
          if (p <= 1) {
            finalizeLocalGame('0-1', `${whiteLocalName} ran out of time`);
            return 0;
          }
          return p - 1;
        });
      } else {
        setBlackClock((p) => {
          if (p <= 1) {
            finalizeLocalGame('1-0', `${blackLocalName} ran out of time`);
            return 0;
          }
          return p - 1;
        });
      }
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inLocalGame, localGameOver, activeTc.initialSec]);

  const saveOnlineRoomToHistory = async (room: FriendRoom, side: Side): Promise<GameRecord> => {
    const record: GameRecord = {
      id: `friend-room-${room.code}-${room.createdAt}`,
      source: 'friend',
      createdAt: Date.now(),
      whiteName: room.whiteName,
      blackName: room.blackName,
      userSide: side,
      reviewBothSides: true,
      result: room.result,
      termination: room.termination,
      timeControl: room.timeControl,
      pgn: room.pgn,
    };
    await storage.saveGame(record);
    setSavedRoomGame(record);
    return record;
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError('');
    setRoomLoading(true);
    try {
      const { room, side } = await api.createRoom({
        hostName: hostName.trim() || 'Player 1',
        hostSide,
        timeControl: 'Unlimited',
      });
      prevVersionRef.current = room.version;
      setActiveRoom(room);
      setMyRoomSide(side);
      setRoomOrientation(side === 'w' ? 'white' : 'black');
      setSavedRoomGame(null);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setRoomLoading(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setRoomError('');
    setRoomLoading(true);
    try {
      const { room, side } = await api.joinRoom(joinCode.trim(), guestName.trim() || 'Friend');
      prevVersionRef.current = room.version;
      setActiveRoom(room);
      setMyRoomSide(side);
      setRoomOrientation(side === 'w' ? 'white' : 'black');
      setSavedRoomGame(null);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Failed to join room.');
    } finally {
      setRoomLoading(false);
    }
  };

  const handleRoomMove = (from: string, to: string, promotion = 'q'): boolean => {
    if (!activeRoom || activeRoom.status === 'finished') return false;
    const chess = new Chess(activeRoom.fen);
    if (chess.turn() !== myRoomSide) return false;
    let mv: ReturnType<Chess['move']>;
    try {
      mv = chess.move({ from: from as Square, to: to as Square, promotion: promotion as PieceSymbol });
    } catch {
      return false;
    }
    if (!mv) return false;

    if (chess.inCheck()) playChessSound('check');
    else if (mv.captured) playChessSound('capture');
    else playChessSound('move');

    // Optimistic update, then confirm with server
    const optimistic: FriendRoom = {
      ...activeRoom,
      fen: chess.fen(),
      sanHistory: [...activeRoom.sanHistory, mv.san],
      lastMove: { from: mv.from, to: mv.to },
    };
    setActiveRoom(optimistic);

    api
      .makeRoomMove(activeRoom.code, {
        side: myRoomSide,
        from,
        to,
        promotion: mv.promotion ? promotion : undefined,
      })
      .then((updated) => {
        prevVersionRef.current = updated.version;
        setActiveRoom(updated);
        if (updated.status === 'finished') {
          playChessSound('gameEnd');
          saveOnlineRoomToHistory(updated, myRoomSide);
        }
      })
      .catch((err) => {
        setRoomError(err instanceof Error ? err.message : 'Move sync failed.');
      });

    return true;
  };

  const handleRoomResign = async () => {
    if (!activeRoom || activeRoom.status === 'finished') return;
    try {
      const updated = await api.resignRoom(activeRoom.code, myRoomSide);
      prevVersionRef.current = updated.version;
      setActiveRoom(updated);
      playChessSound('gameEnd');
      await saveOnlineRoomToHistory(updated, myRoomSide);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Could not resign.');
    }
  };

  const handleReviewOnlineRoom = async () => {
    if (!activeRoom) return;
    const record = savedRoomGame || (await saveOnlineRoomToHistory(activeRoom, myRoomSide));
    onReviewGame(record);
  };

  const copyInviteLink = () => {
    if (!activeRoom) return;
    const url = `${window.location.origin}/?room=${activeRoom.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // --- LOCAL PASS & PLAY HANDLERS ---
  const startLocalGame = () => {
    const c = new Chess();
    localChessRef.current = c;
    setLocalFen(c.fen());
    setLocalHistory([]);
    setLocalLastMove(null);
    setLocalOrientation('white');
    setWhiteClock(activeTc.initialSec);
    setBlackClock(activeTc.initialSec);
    setLocalGameOver(null);
    setInLocalGame(true);
  };

  const finalizeLocalGame = async (result: '1-0' | '0-1' | '1/2-1/2', reason: string) => {
    if (localGameOver) return;
    playChessSound('gameEnd');
    const c = localChessRef.current;
    c.header(
      'Event',
      'Chessley Pass & Play Friend Match',
      'White',
      whiteLocalName.trim() || 'Player 1',
      'Black',
      blackLocalName.trim() || 'Player 2',
      'Result',
      result
    );
    const record: GameRecord = {
      id: `friend-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      source: 'friend',
      createdAt: Date.now(),
      whiteName: whiteLocalName.trim() || 'Player 1',
      blackName: blackLocalName.trim() || 'Player 2',
      userSide: 'w',
      reviewBothSides: true,
      result,
      termination: reason,
      timeControl: activeTc.label,
      pgn: c.pgn(),
    };
    await storage.saveGame(record);
    setLocalGameOver({ result, reason, savedGame: record });
  };

  const handleLocalMove = (from: string, to: string, promotion = 'q'): boolean => {
    if (localGameOver) return false;
    const c = localChessRef.current;
    let mv: ReturnType<Chess['move']>;
    try {
      mv = c.move({ from: from as Square, to: to as Square, promotion: promotion as PieceSymbol });
    } catch {
      return false;
    }
    if (!mv) return false;

    if (activeTc.incrementSec > 0) {
      if (mv.color === 'w') setWhiteClock((s) => s + activeTc.incrementSec);
      else setBlackClock((s) => s + activeTc.incrementSec);
    }

    if (c.inCheck()) playChessSound('check');
    else if (mv.promotion) playChessSound('promote');
    else if (mv.captured) playChessSound('capture');
    else if (mv.san.startsWith('O-O')) playChessSound('castle');
    else playChessSound('move');

    setLocalFen(c.fen());
    setLocalHistory(c.history());
    setLocalLastMove({ from: mv.from, to: mv.to });
    if (autoFlip && !c.isGameOver()) {
      setLocalOrientation(c.turn() === 'w' ? 'white' : 'black');
    }

    if (c.isGameOver()) {
      if (c.isCheckmate()) {
        finalizeLocalGame(c.turn() === 'w' ? '0-1' : '1-0', 'Checkmate');
      } else if (c.isStalemate()) {
        finalizeLocalGame('1/2-1/2', 'Stalemate');
      } else {
        finalizeLocalGame('1/2-1/2', 'Draw');
      }
    }
    return true;
  };

  const handleLocalTakeback = () => {
    if (localGameOver) return;
    const c = localChessRef.current;
    if (c.history().length === 0) return;
    c.undo();
    setLocalFen(c.fen());
    setLocalHistory(c.history());
    setLocalLastMove(null);
    if (autoFlip) setLocalOrientation(c.turn() === 'w' ? 'white' : 'black');
  };

  // --- ACTIVE ONLINE ROOM VIEW ---
  if (activeRoom) {
    const turn = new Chess(activeRoom.fen).turn();
    const isMyTurn = turn === myRoomSide && activeRoom.status !== 'finished';
    const topName = roomOrientation === 'white' ? activeRoom.blackName : activeRoom.whiteName;
    const bottomName = roomOrientation === 'white' ? activeRoom.whiteName : activeRoom.blackName;
    const inviteUrl = `${window.location.origin}/?room=${activeRoom.code}`;

    const pairs: Array<{ num: number; w: string; b?: string }> = [];
    for (let i = 0; i < activeRoom.sanHistory.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        w: activeRoom.sanHistory[i],
        b: activeRoom.sanHistory[i + 1],
      });
    }

    return (
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <span>{roomOrientation === 'white' ? '♚' : '♔'}</span>
              <span>{topName}</span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/10 text-zinc-300">
              Room {activeRoom.code}
            </span>
          </div>

          <div className="max-w-[min(580px,64vh)]">
            <BoardWithBadge
              fen={activeRoom.fen}
              orientation={roomOrientation}
              themeId={settings.boardTheme}
              arePiecesDraggable={isMyTurn}
              lastMove={activeRoom.lastMove}
              onMoveAttempt={handleRoomMove}
            />
          </div>

          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <span>{roomOrientation === 'white' ? '♔' : '♚'}</span>
              <span>{bottomName}</span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#81b64c]/20 text-[#a3d96c]">
                You
              </span>
            </div>
            {activeRoom.status !== 'finished' && (
              <span
                className={`text-xs font-bold ${
                  isMyTurn ? 'text-[#a3d96c]' : 'text-zinc-400'
                }`}
              >
                {isMyTurn ? 'Your turn' : "Friend's turn..."}
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Invite Box */}
          {activeRoom.status === 'waiting' && (
            <div className="rounded-2xl border border-[#81b64c]/40 bg-[#22291c] p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#a3d96c] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" /> Invite Your Friend
              </div>
              <p className="text-xs text-zinc-200">
                Share this link or room code <strong className="font-mono text-white">{activeRoom.code}</strong>. You can make the first move right away!
              </p>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={inviteUrl}
                  className="flex-1 rounded-lg bg-[#141310] border border-white/15 px-2.5 py-1.5 text-[11px] font-mono text-zinc-300"
                />
                <button
                  onClick={copyInviteLink}
                  className="flex items-center gap-1 rounded-lg bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-bold text-xs px-3 py-1.5 shrink-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {/* Game Finished Banner */}
          {activeRoom.status === 'finished' && (
            <div className="rounded-2xl border border-[#81b64c]/50 bg-[#22291c] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase font-bold text-[#a3d96c]">
                    Friend Match Finished • {activeRoom.result}
                  </div>
                  <div className="text-lg font-extrabold text-white">
                    {activeRoom.termination || 'Game Over'}
                  </div>
                </div>
                <Sparkles className="w-7 h-7 text-[#81b64c]" />
              </div>
              <button
                onClick={handleReviewOnlineRoom}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-extrabold text-sm py-2.5 px-4 transition"
              >
                <Brain className="w-4 h-4" />
                AI Game Review (Both Players)
              </button>
            </div>
          )}

          {roomError && (
            <div className="text-xs text-red-300 bg-red-500/15 border border-red-500/30 rounded-xl px-3 py-2">
              {roomError}
            </div>
          )}

          {/* Controls */}
          <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Online Friend Match
              </span>
              <button
                onClick={() => setRoomOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Flip
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={copyInviteLink}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#2a2924] hover:bg-[#35332d] text-xs font-semibold py-2 text-zinc-200"
              >
                <Copy className="w-3.5 h-3.5" /> {copiedLink ? 'Copied!' : 'Invite Link'}
              </button>
              <button
                onClick={handleRoomResign}
                disabled={activeRoom.status === 'finished'}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 text-xs font-semibold py-2 text-red-300"
              >
                <Flag className="w-3.5 h-3.5" /> Resign
              </button>
              <button
                onClick={() => {
                  setActiveRoom(null);
                  setRoomError('');
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold py-2 text-zinc-300"
              >
                Leave
              </button>
            </div>
          </div>

          {/* Moves */}
          <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Moves ({activeRoom.sanHistory.length} ply)
            </div>
            <div
              ref={liveMoveListRef}
              className="max-h-64 overflow-y-auto pr-1 space-y-1 text-sm font-mono"
            >
              {pairs.length === 0 ? (
                <p className="text-xs text-zinc-500 font-sans py-4 text-center">
                  Waiting for 1st move...
                </p>
              ) : (
                pairs.map((pair, idx) => {
                  const isW = idx * 2 + 1 === activeRoom.sanHistory.length;
                  const isB = idx * 2 + 2 === activeRoom.sanHistory.length;
                  return (
                    <div
                      key={pair.num}
                      className="grid grid-cols-12 items-center px-2 py-1 rounded odd:bg-white/[0.03]"
                    >
                      <span className="col-span-2 text-zinc-500 text-xs">{pair.num}.</span>
                      <span
                        className={`col-span-5 px-1.5 py-0.5 rounded ${
                          isW ? 'bg-[#81b64c] text-[#141310] font-bold' : 'text-zinc-100'
                        }`}
                      >
                        {pair.w}
                      </span>
                      <span
                        className={`col-span-5 px-1.5 py-0.5 rounded ${
                          isB ? 'bg-[#81b64c] text-[#141310] font-bold' : 'text-zinc-300'
                        }`}
                      >
                        {pair.b || ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- ACTIVE LOCAL PASS & PLAY VIEW ---
  if (inLocalGame) {
    const turn = localChessRef.current.turn();
    const pairs: Array<{ num: number; w: string; b?: string }> = [];
    for (let i = 0; i < localHistory.length; i += 2) {
      pairs.push({ num: Math.floor(i / 2) + 1, w: localHistory[i], b: localHistory[i + 1] });
    }
    const topIsBlack = localOrientation === 'white';

    return (
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <span>{topIsBlack ? '♚' : '♔'}</span>
              <span>{topIsBlack ? blackLocalName : whiteLocalName}</span>
              {!localGameOver && ((topIsBlack && turn === 'b') || (!topIsBlack && turn === 'w')) && (
                <span className="text-[11px] font-semibold text-[#a3d96c]">• To move</span>
              )}
            </div>
            {activeTc.initialSec > 0 && (
              <span className="font-mono text-sm font-bold px-2.5 py-1 rounded bg-[#141310] border border-white/10">
                {formatClock(topIsBlack ? blackClock : whiteClock)}
              </span>
            )}
          </div>

          <div className="max-w-[min(580px,64vh)]">
            <BoardWithBadge
              fen={localFen}
              orientation={localOrientation}
              themeId={settings.boardTheme}
              arePiecesDraggable={!localGameOver}
              lastMove={localLastMove}
              onMoveAttempt={handleLocalMove}
            />
          </div>

          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <span>{topIsBlack ? '♔' : '♚'}</span>
              <span>{topIsBlack ? whiteLocalName : blackLocalName}</span>
              {!localGameOver && ((topIsBlack && turn === 'w') || (!topIsBlack && turn === 'b')) && (
                <span className="text-[11px] font-semibold text-[#a3d96c]">• To move</span>
              )}
            </div>
            {activeTc.initialSec > 0 && (
              <span className="font-mono text-sm font-bold px-2.5 py-1 rounded bg-[#141310] border border-white/10">
                {formatClock(topIsBlack ? whiteClock : blackClock)}
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {localGameOver && (
            <div className="rounded-2xl border border-[#81b64c]/50 bg-[#22291c] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase font-bold text-[#a3d96c]">
                    Game Finished • {localGameOver.result}
                  </div>
                  <div className="text-lg font-extrabold text-white">{localGameOver.reason}</div>
                </div>
                <Sparkles className="w-7 h-7 text-[#81b64c]" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onReviewGame(localGameOver.savedGame)}
                  className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-extrabold text-sm py-2.5 px-4 transition"
                >
                  <Brain className="w-4 h-4" />
                  AI Review (Both Players)
                </button>
                <button
                  onClick={startLocalGame}
                  className="rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold py-2.5 px-3.5"
                >
                  Rematch
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Pass &amp; Play
              </span>
              <button
                onClick={() => setLocalOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Flip
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={handleLocalTakeback}
                disabled={Boolean(localGameOver) || localHistory.length === 0}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#2a2924] hover:bg-[#35332d] disabled:opacity-40 text-xs font-semibold py-2 text-zinc-200"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                onClick={() =>
                  finalizeLocalGame(
                    turn === 'w' ? '0-1' : '1-0',
                    `${turn === 'w' ? whiteLocalName : blackLocalName} resigned`
                  )
                }
                disabled={Boolean(localGameOver)}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 text-xs font-semibold py-2 text-red-300"
              >
                <Flag className="w-3.5 h-3.5" /> Resign
              </button>
              <button
                onClick={() => setInLocalGame(false)}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold py-2 text-zinc-300"
              >
                Setup
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Moves ({localHistory.length} ply)
            </div>
            <div
              ref={liveMoveListRef}
              className="max-h-64 overflow-y-auto pr-1 space-y-1 text-sm font-mono"
            >
              {pairs.length === 0 ? (
                <p className="text-xs text-zinc-500 font-sans py-4 text-center">
                  White makes the first move!
                </p>
              ) : (
                pairs.map((pair, idx) => {
                  const isW = idx * 2 + 1 === localHistory.length;
                  const isB = idx * 2 + 2 === localHistory.length;
                  return (
                    <div
                      key={pair.num}
                      className="grid grid-cols-12 items-center px-2 py-1 rounded odd:bg-white/[0.03]"
                    >
                      <span className="col-span-2 text-zinc-500 text-xs">{pair.num}.</span>
                      <span
                        className={`col-span-5 px-1.5 py-0.5 rounded ${
                          isW ? 'bg-[#81b64c] text-[#141310] font-bold' : 'text-zinc-100'
                        }`}
                      >
                        {pair.w}
                      </span>
                      <span
                        className={`col-span-5 px-1.5 py-0.5 rounded ${
                          isB ? 'bg-[#81b64c] text-[#141310] font-bold' : 'text-zinc-300'
                        }`}
                      >
                        {pair.b || ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- LOBBY / SETUP VIEW ---
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Users className="w-5 h-5 text-[#81b64c]" />
          Play with a Friend
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Play live across two devices via a shareable room link or side-by-side on one screen—then run an AI Game Review covering <strong>both players&apos; moves</strong>.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#1e1d19] border border-white/10 max-w-md">
        <button
          onClick={() => setModeTab('online')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
            modeTab === 'online'
              ? 'bg-[#81b64c] text-[#141310]'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Globe className="w-3.5 h-3.5" /> Online Room (2 Devices)
        </button>
        <button
          onClick={() => setModeTab('local')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
            modeTab === 'local'
              ? 'bg-[#81b64c] text-[#141310]'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> Pass &amp; Play (Same Device)
        </button>
      </div>

      {modeTab === 'online' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Create Room */}
          <form
            onSubmit={handleCreateRoom}
            className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-white">Create a Room</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Start a live room and send the invite link to your friend.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">Your Name</label>
              <input
                type="text"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">Your Side</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setHostSide('w')}
                  className={`rounded-lg py-2 border text-xs font-bold ${
                    hostSide === 'w'
                      ? 'bg-white/15 border-white/40 text-white'
                      : 'bg-[#141310] border-white/10 text-zinc-400'
                  }`}
                >
                  ♔ White
                </button>
                <button
                  type="button"
                  onClick={() => setHostSide('b')}
                  className={`rounded-lg py-2 border text-xs font-bold ${
                    hostSide === 'b'
                      ? 'bg-white/15 border-white/40 text-white'
                      : 'bg-[#141310] border-white/10 text-zinc-400'
                  }`}
                >
                  ♚ Black
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={roomLoading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] disabled:opacity-50 text-[#141310] font-extrabold text-sm py-3 transition"
            >
              <Play className="w-4 h-4 fill-current" />
              {roomLoading ? 'Creating...' : 'Create Room & Get Link'}
            </button>
          </form>

          {/* Join Room */}
          <form
            onSubmit={handleJoinRoom}
            className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-white">Join a Room</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Enter the 6-character code your friend shared with you.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">Room Code</label>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. K7M9PQ"
                maxLength={8}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-sm font-mono uppercase tracking-widest text-white focus:outline-none focus:border-[#81b64c]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">Your Name</label>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              />
            </div>

            <button
              type="submit"
              disabled={roomLoading || !joinCode.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white font-extrabold text-sm py-3 transition"
            >
              <Users className="w-4 h-4" />
              {roomLoading ? 'Joining...' : 'Join Match'}
            </button>
          </form>

          {roomError && (
            <div className="md:col-span-2 text-xs text-red-300 bg-red-500/15 border border-red-500/30 rounded-xl px-4 py-2.5">
              {roomError}
            </div>
          )}
        </div>
      ) : (
        /* Pass & Play Setup */
        <div className="max-w-lg rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">♔ White Player</label>
              <input
                type="text"
                value={whiteLocalName}
                onChange={(e) => setWhiteLocalName(e.target.value)}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">♚ Black Player</label>
              <input
                type="text"
                value={blackLocalName}
                onChange={(e) => setBlackLocalName(e.target.value)}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-zinc-400 font-semibold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Time Control
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TIME_CONTROLS.map((tc, i) => (
                <button
                  key={tc.label}
                  onClick={() => setTcIdx(i)}
                  className={`rounded-lg py-2 px-2 border text-xs font-semibold ${
                    tcIdx === i
                      ? 'bg-white/15 border-white/40 text-white'
                      : 'bg-[#141310] border-white/10 text-zinc-400'
                  }`}
                >
                  {tc.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoFlip}
              onChange={(e) => setAutoFlip(e.target.checked)}
              className="accent-[#81b64c]"
            />
            Auto-flip board after every move
          </label>

          <button
            onClick={startLocalGame}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-extrabold text-sm py-3 transition"
          >
            <Play className="w-4 h-4 fill-current" />
            Start Pass &amp; Play Match
          </button>
        </div>
      )}
    </div>
  );
};
