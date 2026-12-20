import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/auth.js';
import { findUserById, toPublicUser } from '../store/users.js';

/**
 * Extract a bearer token from the Authorization header.
 * Returns null when the header is missing or malformed.
 */
export function getBearerToken(header) {
  if (typeof header !== 'string') return null;
  const [scheme, ...rest] = header.trim().split(/\s+/);
  if (!/^Bearer$/i.test(scheme) || rest.length !== 1) return null;
  return rest[0];
}

/** Verify a JWT and return its decoded payload. Throws on invalid/expired tokens. */
export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
}

/**
 * Express middleware that requires a valid `Authorization: Bearer <token>`
 * header. On success attaches `req.user` and calls next().
 */
export function requireAuth(req, res, next) {
  const token = getBearerToken(req.headers.authorization);
  if (!token) {
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({ error: 'Authentication required' });
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // Reject tokens whose user no longer exists.
  const user = payload?.sub ? findUserById(payload.sub) : null;
  if (!user) {
    res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  req.user = toPublicUser(user);
  req.auth = { payload };
  return next();
}
