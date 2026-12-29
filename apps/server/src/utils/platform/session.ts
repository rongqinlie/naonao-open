import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const sessionTtl = 7 * 24 * 60 * 60 * 1000;
const sessionCookieName = "naonao_local_sid";
const secure = process.env.NAONAO_COOKIE_SECURE;
if (secure !== undefined && secure !== "true" && secure !== "false") throw new Error("NAONAO_COOKIE_SECURE 必须为 true 或 false");
const cookieFlags = secure === "true" || (secure === undefined && process.env.NODE_ENV === "production") ? "; Secure" : "";

function loadPassword() {
  const password = process.env.NAONAO_LOCAL_PASSWORD ?? "";
  delete process.env.NAONAO_LOCAL_PASSWORD;
  if (password.trim().length < 16 || password.length > 256) throw new Error("启动前须设置 16 到 256 位的 NAONAO_LOCAL_PASSWORD");
  return createHash("sha256").update(password).digest();
}

const passwordHash = loadPassword();

function loadHarnessToken() {
  const token = process.env.NAONAO_HARNESS_TOKEN;
  delete process.env.NAONAO_HARNESS_TOKEN;
  if (!token) return;
  const hash = createHash("sha256").update(token).digest();
  if (!/^[\w-]{32,128}$/.test(token) || timingSafeEqual(passwordHash, hash)) {
    throw new Error("NAONAO_HARNESS_TOKEN 须独立生成，使用 32 至 128 位字母、数字、下划线或连字符");
  }
  return hash;
}

const harnessTokenHash = loadHarnessToken();

export function verifyHarnessToken(header?: string) {
  return !!harnessTokenHash && !!header?.startsWith("Bearer ") &&
    timingSafeEqual(harnessTokenHash, createHash("sha256").update(header.slice(7)).digest());
}

export type PlatformSession = {
  sessionId: string;
  userId: string;
  user: { id: string; name: string; role: string };
  expiresAt: number;
};

const sessions = new Map<string, PlatformSession>();

export function verifyLocalPassword(password: string) {
  return timingSafeEqual(passwordHash, createHash("sha256").update(password).digest());
}

export function createSession(): PlatformSession {
  const now = Date.now();
  for (const [key, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(key);
  }
  const session = {
    sessionId: randomBytes(32).toString("hex"), expiresAt: now + sessionTtl,
    userId: "local", user: { id: "local", name: "本地工作区", role: "owner" },
  };
  sessions.set(session.sessionId, session);
  return session;
}

export function findSession(sessionId: string) {
  const session = sessions.get(sessionId);
  if (session && session.expiresAt > Date.now()) return session;
  sessions.delete(sessionId);
}

export function removeSession(sessionId: string) {
  sessions.delete(sessionId);
}

export function readSessionId(header?: string) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== sessionCookieName) continue;
    const value = part.slice(index + 1).trim();
    return /^[a-f0-9]{64}$/.test(value) ? value : "";
  }
  return "";
}

export function sessionCookie(session: PlatformSession) {
  const seconds = Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000));
  return `${sessionCookieName}=${session.sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${cookieFlags}`;
}

export function clearSessionCookie() {
  return `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieFlags}`;
}
