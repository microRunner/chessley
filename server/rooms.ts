import crypto from 'node:crypto';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { Firestore } from '@google-cloud/firestore';
import type { FriendRoom, Side } from '../shared/types.js';
import { getFirestoreDatabaseId } from './store.js';

const ROOMS_COLLECTION = 'chessley_rooms';
const memoryRooms = new Map<string, FriendRoom>();

let roomFirestore: Firestore | null = null;

function getRoomDb(): Firestore | null {
  const dbId = getFirestoreDatabaseId();
  if (!dbId) return null;
  if (!roomFirestore) {
    roomFirestore = new Firestore({
      databaseId: dbId,
      ignoreUndefinedProperties: true,
    });
  }
  return roomFirestore;
}

function generateRoomCode(): string {
  // Easy-to-read 6-char uppercase code (no 0/O/1/I ambiguity)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function loadRoom(code: string): Promise<FriendRoom | null> {
  const clean = normalizeCode(code);
  if (!clean) return null;
  const db = getRoomDb();
  if (db) {
    const doc = await db.collection(ROOMS_COLLECTION).doc(clean).get();
    return doc.exists ? (doc.data() as FriendRoom) : null;
  }
  return memoryRooms.get(clean) || null;
}

async function persistRoom(room: FriendRoom): Promise<void> {
  const db = getRoomDb();
  if (db) {
    await db.collection(ROOMS_COLLECTION).doc(room.code).set(room);
  } else {
    memoryRooms.set(room.code, room);
  }
}

export const roomStore = {
  async createRoom(params: {
    hostName: string;
    hostSide: Side;
    timeControl?: string;
  }): Promise<{ room: FriendRoom; side: Side }> {
    const code = generateRoomCode();
    const hostName = params.hostName.trim() || 'Player 1';
    const hostSide: Side = params.hostSide === 'b' ? 'b' : 'w';
    const startChess = new Chess();
    const now = Date.now();

    const room: FriendRoom = {
      code,
      whiteName: hostSide === 'w' ? hostName : 'Waiting for friend...',
      blackName: hostSide === 'b' ? hostName : 'Waiting for friend...',
      whiteJoined: hostSide === 'w',
      blackJoined: hostSide === 'b',
      fen: startChess.fen(),
      pgn: '',
      sanHistory: [],
      lastMove: null,
      status: 'waiting',
      result: '*',
      timeControl: params.timeControl || 'Unlimited',
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    await persistRoom(room);
    return { room, side: hostSide };
  },

  async getRoom(code: string): Promise<FriendRoom | null> {
    return loadRoom(code);
  },

  async joinRoom(code: string, guestName: string): Promise<{ room: FriendRoom; side: Side }> {
    const room = await loadRoom(code);
    if (!room) {
      throw new Error('Room not found. Double-check the 6-letter code.');
    }
    const cleanName = guestName.trim() || 'Friend';

    let assignedSide: Side;
    if (!room.blackJoined) {
      assignedSide = 'b';
      room.blackName = cleanName;
      room.blackJoined = true;
    } else if (!room.whiteJoined) {
      assignedSide = 'w';
      room.whiteName = cleanName;
      room.whiteJoined = true;
    } else {
      // Allow re-joining by matching name or spectating as black
      assignedSide = room.whiteName.toLowerCase() === cleanName.toLowerCase() ? 'w' : 'b';
    }

    if (room.whiteJoined && room.blackJoined && room.status === 'waiting') {
      room.status = 'active';
    }
    room.version += 1;
    room.updatedAt = Date.now();
    await persistRoom(room);
    return { room, side: assignedSide };
  },

  async makeMove(params: {
    code: string;
    side: Side;
    from: string;
    to: string;
    promotion?: string;
  }): Promise<FriendRoom> {
    const room = await loadRoom(params.code);
    if (!room) throw new Error('Room not found.');
    if (room.status === 'finished') throw new Error('Game is already finished.');

    const chess = new Chess();
    if (room.pgn) {
      chess.loadPgn(room.pgn);
    } else if (room.fen) {
      chess.load(room.fen);
    }

    if (chess.turn() !== params.side) {
      throw new Error('It is not your turn.');
    }

    const mv = chess.move({
      from: params.from as Square,
      to: params.to as Square,
      promotion: (params.promotion as PieceSymbol | undefined) || undefined,
    });
    if (!mv) {
      throw new Error('Illegal move.');
    }

    room.fen = chess.fen();
    room.sanHistory = chess.history();
    room.lastMove = { from: mv.from, to: mv.to };
    if (room.status === 'waiting') {
      room.status = 'active';
    }

    if (chess.isGameOver()) {
      room.status = 'finished';
      if (chess.isCheckmate()) {
        room.result = chess.turn() === 'w' ? '0-1' : '1-0';
        room.termination = 'Checkmate';
      } else if (chess.isStalemate()) {
        room.result = '1/2-1/2';
        room.termination = 'Stalemate';
      } else if (chess.isThreefoldRepetition()) {
        room.result = '1/2-1/2';
        room.termination = 'Threefold repetition';
      } else if (chess.isInsufficientMaterial()) {
        room.result = '1/2-1/2';
        room.termination = 'Insufficient material';
      } else {
        room.result = '1/2-1/2';
        room.termination = 'Draw';
      }
      chess.header(
        'Event',
        `Chessley Friend Match (${room.code})`,
        'White',
        room.whiteName,
        'Black',
        room.blackName,
        'Result',
        room.result
      );
    }

    room.pgn = chess.pgn();
    room.version += 1;
    room.updatedAt = Date.now();
    await persistRoom(room);
    return room;
  },

  async resign(code: string, side: Side): Promise<FriendRoom> {
    const room = await loadRoom(code);
    if (!room) throw new Error('Room not found.');
    if (room.status === 'finished') return room;

    const chess = new Chess();
    if (room.pgn) chess.loadPgn(room.pgn);

    room.status = 'finished';
    room.result = side === 'w' ? '0-1' : '1-0';
    room.termination = `${side === 'w' ? room.whiteName : room.blackName} resigned`;
    chess.header(
      'Event',
      `Chessley Friend Match (${room.code})`,
      'White',
      room.whiteName,
      'Black',
      room.blackName,
      'Result',
      room.result
    );
    room.pgn = chess.pgn();
    room.version += 1;
    room.updatedAt = Date.now();
    await persistRoom(room);
    return room;
  },
};
