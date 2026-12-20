import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;

// In-memory user store. Swap this module for a database-backed implementation
// when persistence is needed; the rest of the auth code only depends on the
// functions exported below.
const usersByEmail = new Map();
const usersById = new Map();

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function toPublicUser(user) {
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name };
}

/** Used by the login route to keep timing similar for unknown users. */
export function getDummyPasswordHash() {
  return DUMMY_HASH;
}

export function findUserByEmail(email) {
  const user = usersByEmail.get(normalizeEmail(email)) || null;
  return user;
}

export function findUserById(id) {
  return usersById.get(id) || null;
}

/**
 * Create a user with a hashed password. Returns the public user object.
 * Throws if the email is already registered or the input is invalid.
 */
export async function createUser({ email, password, name = '' }) {
  const normalized = normalizeEmail(email);
  if (!normalized || typeof password !== 'string' || password.length === 0) {
    throw new Error('email and password are required');
  }
  if (usersByEmail.has(normalized)) {
    throw new Error('A user with this email already exists');
  }

  const user = {
    id: crypto.randomUUID(),
    email: normalized,
    name: typeof name === 'string' ? name.trim() : '',
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
    createdAt: new Date().toISOString(),
  };

  usersByEmail.set(normalized, user);
  usersById.set(user.id, user);
  return toPublicUser(user);
}

export function listUsers() {
  return [...usersById.values()].map(toPublicUser);
}

/** Test helper: clear all users (including seeded demo users). */
export function resetUserStore() {
  usersByEmail.clear();
  usersById.clear();
}

function parseUsersFromEnv() {
  if (process.env.AUTH_USERS) {
    let parsed;
    try {
      parsed = JSON.parse(process.env.AUTH_USERS);
    } catch {
      throw new Error('AUTH_USERS must be valid JSON');
    }
    if (!Array.isArray(parsed)) throw new Error('AUTH_USERS must be a JSON array');
    return parsed;
  }

  if (process.env.DEMO_EMAIL && process.env.DEMO_PASSWORD) {
    return [
      {
        email: process.env.DEMO_EMAIL,
        password: process.env.DEMO_PASSWORD,
        name: process.env.DEMO_NAME || 'Demo User',
      },
    ];
  }

  return [];
}

/**
 * Seed users from environment variables:
 *   AUTH_USERS='[{"email":"a@b.com","password":"secret","name":"A"}]'
 * or the single-user convenience variables DEMO_EMAIL / DEMO_PASSWORD.
 * Existing users are left untouched.
 */
export async function initializeUserStore() {
  const seedUsers = parseUsersFromEnv();
  for (const user of seedUsers) {
    const email = normalizeEmail(user?.email);
    if (!email || typeof user?.password !== 'string') {
      console.warn('[auth] skipping invalid AUTH_USERS/DEMO_* entry');
      continue;
    }
    if (usersByEmail.has(email)) continue;
    await createUser(user);
    console.log(`[auth] seeded user ${email}`);
  }
}
