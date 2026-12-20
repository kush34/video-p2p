import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { socketAuth } from '../middleware/socketAuth.js';
import { resetUserStore, createUser } from '../store/users.js';
import { getJwtSecret } from '../config/auth.js';

process.env.JWT_SECRET = 'test-secret';

function runSocketAuth(socket) {
  return new Promise((resolve) => {
    socketAuth(socket, (err) => resolve(err));
  });
}

beforeEach(async () => {
  delete process.env.SOCKET_AUTH_REQUIRED;
  resetUserStore();
  await createUser({ email: 'alice@example.com', password: 'correct-horse', name: 'Alice' });
});

test('authenticates a socket that presents a valid token', async () => {
  const user = (await import('../store/users.js')).findUserByEmail('alice@example.com');
  const token = jwt.sign({ sub: user.id, email: user.email }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const socket = { handshake: { auth: { token }, headers: {} } };
  const err = await runSocketAuth(socket);

  assert.equal(err, undefined);
  assert.equal(socket.user.email, 'alice@example.com');
});

test('rejects an invalid token', async () => {
  const socket = { handshake: { auth: { token: 'bad-token' }, headers: {} } };
  const err = await runSocketAuth(socket);
  assert.ok(err instanceof Error);
  assert.match(err.message, /Invalid or expired token/);
});

test('allows anonymous sockets by default', async () => {
  const socket = { handshake: { auth: {}, headers: {} } };
  const err = await runSocketAuth(socket);
  assert.equal(err, undefined);
  assert.equal(socket.user, undefined);
});

test('rejects anonymous sockets when SOCKET_AUTH_REQUIRED=true', async () => {
  process.env.SOCKET_AUTH_REQUIRED = 'true';
  const socket = { handshake: { auth: {}, headers: {} } };
  const err = await runSocketAuth(socket);
  assert.ok(err instanceof Error);
  assert.match(err.message, /Authentication required/);
});
