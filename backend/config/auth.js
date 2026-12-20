import crypto from 'node:crypto';

let developmentSecret;

/**
 * Resolve the secret used to sign JWTs.
 *
 * A real `JWT_SECRET` must be provided in production. In development/test we
 * fall back to a random per-process secret so the app still starts without
 * committing a secret to the repository (tokens are then invalid after a
 * restart, which is fine for local development).
 */
export function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set when NODE_ENV=production');
  }

  if (!developmentSecret) {
    developmentSecret = crypto.randomBytes(32).toString('hex');
    console.warn(
      '[auth] JWT_SECRET is not set; using a random development secret. ' +
        'Tokens will be invalidated when the server restarts.'
    );
  }
  return developmentSecret;
}

export function getJwtExpiresIn() {
  return process.env.JWT_EXPIRES_IN || '1h';
}
