import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getJwtExpiresIn, getJwtSecret } from '../config/auth.js';
import { requireAuth } from '../middleware/auth.js';
import {
  findUserByEmail,
  getDummyPasswordHash,
  normalizeEmail,
  toPublicUser,
} from '../store/users.js';

const router = Router();

function issueToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email },
    getJwtSecret(),
    { expiresIn: getJwtExpiresIn(), algorithm: 'HS256' }
  );
}

/**
 * POST /api/auth/login
 * Body: { email, password }
 * Returns: { token, tokenType, expiresIn, user }
 */
router.post('/login', async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (!email || typeof password !== 'string' || password.length === 0) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const user = findUserByEmail(email);
    // Always run a bcrypt comparison so unknown emails take similar time.
    const hash = user ? user.passwordHash : getDummyPasswordHash();
    const passwordMatches = await bcrypt.compare(password, hash);

    if (!user || !passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const publicUser = toPublicUser(user);
    return res.json({
      token: issueToken(user),
      tokenType: 'Bearer',
      expiresIn: getJwtExpiresIn(),
      user: publicUser,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/me — example protected route using the auth middleware.
 * Requires: Authorization: Bearer <token>
 */
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
