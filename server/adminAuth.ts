import type { IncomingMessage } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { env } from 'node:process'; // not process.env: vite.config defines that as {} in dev

// shortcut: fallback until ADMIN_PASSWORD is set in Vercel; delete once it is.
const LEGACY_PASSWORD_SHA256 = 'c12492ce59a54d672fcf3a6b62b6f4934ea1c0522766a6c52c5337a486e68ba7';

const sha256 = (s: string) => createHash('sha256').update(s).digest();
const envPassword = () => (env.ADMIN_PASSWORD || '').trim();

// Derived from a server-only secret; changing ADMIN_PASSWORD invalidates it.
export function adminToken(): string | null {
  const key = env.AWS_SECRET_ACCESS_KEY;
  if (!key) return null;
  return createHmac('sha256', key).update('mnm-admin:' + envPassword()).digest('hex');
}

export function checkPassword(password: unknown): boolean {
  if (typeof password !== 'string') return false;
  const expected = envPassword() ? sha256(envPassword()) : Buffer.from(LEGACY_PASSWORD_SHA256, 'hex');
  return timingSafeEqual(sha256(password), expected);
}

export function isAdminRequest(req: IncomingMessage): boolean {
  const expected = adminToken();
  const header = req.headers['x-admin-token'];
  return !!expected && typeof header === 'string' && timingSafeEqual(sha256(header), sha256(expected));
}
