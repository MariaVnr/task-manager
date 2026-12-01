const { ValidationError, Unauthorized } = require('../shared/errors');
const defaultHasher = require('./password');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_EMAIL_LENGTH = 255;
const MIN_PASSWORD_LENGTH = 8;

function validateEmail(email) {
  if (typeof email !== 'string') {
    throw new ValidationError('email is required');
  }
  const value = email.trim();
  if (value.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(value)) {
    throw new ValidationError('email is invalid');
  }
  return value;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

function createAuthService({ authRepo, hasher = defaultHasher }) {
  let dummyHash;
  const getDummyHash = () => (dummyHash ??= hasher.hash('not-a-real-password'));

  return {
    async register({ email, password }) {
      const validEmail = validateEmail(email);
      validatePassword(password);

      const passwordHash = await hasher.hash(password);
      const user = await authRepo.createUser({ email: validEmail, passwordHash });
      return { id: user.id, email: user.email };
    },

    async login({ email, password }) {
      if (typeof email !== 'string' || typeof password !== 'string') {
        throw new ValidationError('email and password are required');
      }

      const user = await authRepo.findUserByEmail(email.trim());
      const hash = user ? user.passwordHash : await getDummyHash();
      const passwordMatches = await hasher.verify(hash, password);

      if (!user || !passwordMatches) {
        throw new Unauthorized('Invalid email or password');
      }

      const session = await authRepo.createSession(user.id);
      return {
        user: { id: user.id, email: user.email },
        sessionId: session.id,
        expiresAt: session.expiresAt,
      };
    },

    async logout(sessionId) {
      if (typeof sessionId === 'string' && UUID_PATTERN.test(sessionId)) {
        await authRepo.deleteSession(sessionId);
      }
    },

    async authenticate(sessionId) {
      if (typeof sessionId !== 'string' || !UUID_PATTERN.test(sessionId)) {
        throw new Unauthorized();
      }
      const session = await authRepo.findSession(sessionId);
      if (!session) {
        throw new Unauthorized();
      }
      return { userId: session.userId, sessionId: session.id };
    },
  };
}

module.exports = { createAuthService };
