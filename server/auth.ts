import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const COOKIE_NAME = 'chessley_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

const runtimeSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

// Simple in-memory login rate limiter per IP
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

export function isAuthEnabled(): boolean {
  return Boolean(process.env.ACCESS_PASSPHRASE && process.env.ACCESS_PASSPHRASE.trim().length > 0);
}

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', runtimeSecret).update(payload).digest('base64url');
}

function createSessionToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const payload = `${exp}.${nonce}`;
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = signPayload(`${expStr}.${nonce}`);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function isRequestAuthenticated(req: Request): boolean {
  if (!isAuthEnabled()) return true;
  const token = req.cookies?.[COOKIE_NAME];
  return verifySessionToken(token);
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (isRequestAuthenticated(req)) {
    next();
    return;
  }
  res.status(401).json({ error: 'Authentication required. Please unlock Chessley with your passphrase.' });
}

export function handleLogin(req: Request, res: Response): void {
  if (!isAuthEnabled()) {
    res.json({ ok: true, authRequired: false });
    return;
  }

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const record = failedAttempts.get(ip);
  if (record && record.resetAt > now && record.count >= 8) {
    res.status(429).json({ error: 'Too many failed attempts. Please wait a minute and try again.' });
    return;
  }

  const submitted = typeof req.body?.passphrase === 'string' ? req.body.passphrase : '';
  const expected = (process.env.ACCESS_PASSPHRASE || '').trim();

  const submittedHash = crypto.createHash('sha256').update(submitted).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  const valid = crypto.timingSafeEqual(submittedHash, expectedHash);

  if (!valid) {
    const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
    failedAttempts.set(ip, { count: nextCount, resetAt: now + 60_000 });
    res.status(401).json({ error: 'Incorrect passphrase.' });
    return;
  }

  failedAttempts.delete(ip);
  const token = createSessionToken();
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
  res.json({ ok: true, authenticated: true });
}

export function handleLogout(_req: Request, res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
}
