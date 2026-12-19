import { jwtVerify, SignJWT } from 'jose';


/**
 * Short-lived access tokens. The secret is set once at startup by createApp.
 * requireAuth re-reads the account and the session from the database on every request.
 */
let key: Uint8Array | null = null;
let ttlSeconds = 900;

export function configureTokens(secret: string, ttl: number) {
  key = new TextEncoder().encode(secret);
  ttlSeconds = ttl;
}

export const accessTtl = () => ttlSeconds;

export interface AccessClaims {
  sub: string;
  
  /** session (refresh-token family) the token was issued for */
  sid: string;
}

export async function signAccess(claims: AccessClaims, now: Date): Promise<string> {
  if (!key) throw new Error('tokens not configured');
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sid: claims.sid })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ttlSeconds)
    .setIssuer('shipcheck-api')
    .setAudience('shipcheck-web')
    .sign(key);
}

export async function verifyAccess(token: string, now: Date): Promise<AccessClaims | null> {
  if (!key) throw new Error('tokens not configured');
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
      issuer: 'shipcheck-api',
      audience: 'shipcheck-web',
      currentDate: now,
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}
