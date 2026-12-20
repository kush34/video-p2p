import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { resetUserStore, createUser } from '../store/users.js';
import { getJwtSecret } from '../config/auth.js';

process.env.JWT_SECRET = 'test-secret';
process.env.Frontend_URL = 'http://localhost:5173';

const app = createApp();

beforeEach(async () => {
  resetUserStore();
  await createUser({ email: 'Alice@Example.com', password: 'correct-horse', name: 'Alice' });
});

test('valid credentials return a usable token', async () => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'alice@example.com', password: 'correct-horse' });

  assert.equal(res.status, 200);
  assert.equal(res.body.tokenType, 'Bearer');
  assert.equal(res.body.user.email, 'alice@example.com');
  assert.equal(res.body.user.name, 'Alice');
  assert.equal(res.body.user.passwordHash, undefined);

  const payload = jwt.verify(res.body.token, getJwtSecret(), { algorithms: ['HS256'] });
  assert.equal(payload.email, 'alice@example.com');
  assert.ok(payload.sub);
});

test('invalid password returns 401 with a generic error', async () => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'alice@example.com', password: 'wrong' });

  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'Invalid email or password');
  assert.equal(res.body.token, undefined);
});

test('unknown email returns 401 with the same generic error', async () => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'nobody@example.com', password: 'whatever' });

  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'Invalid email or password');
});

test('missing fields return 400', async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'alice@example.com' });
  assert.equal(res.status, 400);
});

test('protected route rejects missing token', async () => {
  const res = await request(app).get('/api/auth/me');
  assert.equal(res.status, 401);
  assert.match(res.headers['www-authenticate'], /Bearer/);
});

test('protected route rejects malformed/invalid tokens', async () => {
  const missing = await request(app).get('/api/auth/me').set('Authorization', 'Token abc');
  assert.equal(missing.status, 401);

  const invalid = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-jwt');
  assert.equal(invalid.status, 401);

  const wrongSecret = jwt.sign({ sub: 'x', email: 'alice@example.com' }, 'other-secret', {
    expiresIn: '1h',
  });
  const forged = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${wrongSecret}`);
  assert.equal(forged.status, 401);
});

test('protected route rejects expired tokens', async () => {
  const expired = jwt.sign({ sub: 'x', email: 'alice@example.com' }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: -10,
  });
  const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);
  assert.equal(res.status, 401);
});

test('protected route accepts a valid token and returns the current user', async () => {
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: 'alice@example.com', password: 'correct-horse' });

  const res = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${login.body.token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.user.email, 'alice@example.com');
  assert.equal(res.body.user.passwordHash, undefined);
});
