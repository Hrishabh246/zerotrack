// ZeroTrack by Hrishabh Divya Jha — local auth (no cloud, no API keys)
// One account per instance. Password stored as scrypt hash + salt (never plain text).
// Sessions: random token in DB + HttpOnly cookie. Brute-force lockout per IP.
import crypto from 'node:crypto';
import { db } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS auth_users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_salt     TEXT NOT NULL,
  pass_hash     TEXT NOT NULL,
  created_at    TEXT DEFAULT (datetime('now'))
);`);
db.exec(`CREATE TABLE IF NOT EXISTS sessions (
  token        TEXT PRIMARY KEY,
  username     TEXT NOT NULL REFERENCES auth_users(username) ON DELETE CASCADE,
  created_at   TEXT DEFAULT (datetime('now')),
  last_seen    TEXT DEFAULT (datetime('now'))
);`);

const hash = (password, salt) => crypto.scryptSync(String(password), salt, 64).toString('hex');

export const authStatus = () => {
  const user = db.prepare('SELECT username FROM auth_users LIMIT 1').get();
  return user ? { has_user: true, username: user.username } : { has_user: false };
};

// ---- brute-force protection (per IP, in-memory) -----------------------------
const attempts = new Map(); // ip -> { count, lockedUntil }
const MAX_FAILS = 6;
const LOCK_MS = 10 * 60 * 1000;
const locked = (ip) => {
  const a = attempts.get(ip);
  if (!a) return false;
  if (a.lockedUntil && Date.now() < a.lockedUntil) return true;
  if (a.lockedUntil && Date.now() >= a.lockedUntil) { attempts.delete(ip); }
  return false;
};
const registerFail = (ip) => {
  const a = attempts.get(ip) || { count: 0, lockedUntil: null };
  a.count += 1;
  if (a.count >= MAX_FAILS) { a.lockedUntil = Date.now() + LOCK_MS; a.count = 0; }
  attempts.set(ip, a);
};
const clearFails = (ip) => attempts.delete(ip);

export const setupAccount = ({ username, password }) => {
  if (authStatus().has_user) throw Object.assign(new Error('An account already exists on this instance'), { status: 409 });
  const u = String(username || '').trim();
  if (u.length < 3 || u.length > 32) throw Object.assign(new Error('Username must be 3-32 characters'), { status: 400 });
  if (!/^[a-zA-Z0-9_.-]+$/.test(u)) throw Object.assign(new Error('Username may only contain letters, numbers, dot, dash, underscore'), { status: 400 });
  if (String(password || '').length < 8) throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 });
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO auth_users(username, pass_salt, pass_hash) VALUES(?,?,?)').run(u, salt, hash(password, salt));
};

export const verifyLogin = (username, password) => {
  const row = db.prepare('SELECT username, pass_salt, pass_hash FROM auth_users WHERE username=?').get(String(username || '').trim());
  if (!row) return false;
  return crypto.timingSafeEqual(Buffer.from(hash(password, row.pass_salt), 'hex'), Buffer.from(row.pass_hash, 'hex'));
};

export const makeSession = (username) => {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, username) VALUES(?,?)').run(token, username);
  return token;
};

export const sessionUser = (cookieHeader) => {
  if (!cookieHeader) return null;
  const m = String(cookieHeader).match(/(?:^|;\s*)zt_session=([a-f0-9]{64})/);
  if (!m) return null;
  db.prepare('UPDATE sessions SET last_seen=datetime(\'now\') WHERE token=?').run(m[1]);
  return db.prepare('SELECT username FROM sessions WHERE token=?').get(m[1])?.username || null;
};

export const destroySession = (cookieHeader) => {
  const m = String(cookieHeader || '').match(/(?:^|;\s*)zt_session=([a-f0-9]{64})/);
  if (m) db.prepare('DELETE FROM sessions WHERE token=?').run(m[1]);
};

export const changePassword = (username, current, next) => {
  if (!verifyLogin(username, current)) throw Object.assign(new Error('Current password is incorrect'), { status: 403 });
  if (String(next || '').length < 8) throw Object.assign(new Error('New password must be at least 8 characters'), { status: 400 });
  const row = db.prepare('SELECT pass_salt FROM auth_users WHERE username=?').get(username);
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE auth_users SET pass_salt=?, pass_hash=? WHERE username=?').run(salt, hash(next, salt), username);
};

export { locked, registerFail, clearFails };
