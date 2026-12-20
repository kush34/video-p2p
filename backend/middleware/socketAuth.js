import { getBearerToken, verifyToken } from './auth.js';
import { findUserById, toPublicUser } from '../store/users.js';

function isSocketAuthRequired() {
  return String(process.env.SOCKET_AUTH_REQUIRED || '').toLowerCase() === 'true';
}

/**
 * Socket.IO handshake middleware.
 *
 * Anonymous connections are allowed by default so existing clients keep
 * working. Send a token via `io(..., { auth: { token } })` to authenticate the
 * socket; set SOCKET_AUTH_REQUIRED=true to reject anonymous connections.
 */
export function socketAuth(socket, next) {
  const rawToken =
    socket.handshake?.auth?.token ||
    getBearerToken(socket.handshake?.headers?.authorization);

  if (!rawToken) {
    if (isSocketAuthRequired()) {
      return next(new Error('Authentication required'));
    }
    return next();
  }

  try {
    const payload = verifyToken(rawToken);
    const user = payload?.sub ? findUserById(payload.sub) : null;
    if (!user) return next(new Error('Invalid or expired token'));
    socket.user = toPublicUser(user);
    return next();
  } catch {
    return next(new Error('Invalid or expired token'));
  }
}
