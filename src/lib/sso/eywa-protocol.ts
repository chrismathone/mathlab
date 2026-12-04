import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const EYWA_ORIGIN = 'https://www.aywa.co.kr';
export const MATHLAB_ORIGIN = 'https://mathlab.para-x.co.kr';
export const VERIFIER_COOKIE = '__Host-mathlab-eywa-verifier';
export const EXAM_SESSION_COOKIE = '__Host-mathlab-eywa-exam';
export const EXAM_SESSION_SECONDS = 60 * 60;
export const EYWA_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
export const SSO_RESPONSE_HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export function getEywaSecret() {
  const secret = process.env.MATHLAB_EYWA_SSO_SECRET;
  return secret && Buffer.byteLength(secret, 'utf8') >= 32 ? secret : null;
}

export function newEywaToken() {
  return randomBytes(32).toString('base64url');
}

export function isEywaToken(value: string | undefined): value is string {
  return !!value && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
}

export function eywaChallenge(verifier: string) {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function eywaSessionDigest(token: string, secret: string) {
  return createHmac('sha256', secret).update('mathlab-eywa-exam-session:').update(token).digest('base64url');
}

const ticketSchema = z.object({
  iss: z.literal(EYWA_ORIGIN),
  aud: z.literal(MATHLAB_ORIGIN),
  scope: z.literal('exam-analysis'),
  tenant: z.literal('becaa316-e636-42e9-9d09-08b133e0b094'),
  sub: z.string().uuid(),
  challenge: z.string(),
  jti: z.string().uuid(),
  iat: z.number().int(),
  exp: z.number().int(),
}).strict();

export function verifyEywaTicket(ticket: string, verifier: string, secret: string, now = Math.floor(Date.now() / 1000)) {
  if (ticket.length > 2048 || !isEywaToken(verifier)) return null;
  const parts = ticket.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !isEywaToken(signature)) return null;

  const expected = createHmac('sha256', secret).update(payload).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return null;
  const data = Buffer.from(payload, 'base64url');
  if (data.toString('base64url') !== payload) return null;

  try {
    const parsed = ticketSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)));
    if (!parsed.success) return null;
    const claims = parsed.data;
    if (claims.iat > now || claims.exp <= now || claims.exp !== claims.iat + 60) return null;
    if (claims.challenge !== eywaChallenge(verifier)) return null;
    return claims;
  } catch {
    return null;
  }
}
