const { randomUUID } = require('node:crypto');
const { Conflict } = require('../shared/errors');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function createMemoryAuthRepository({ now = () => new Date() } = {}) {
  const users = new Map();
  const sessions = new Map();
  let nextUserId = 1;

  function findByEmail(email) {
    const wanted = email.toLowerCase();
    for (const user of users.values()) {
      if (user.email.toLowerCase() === wanted) {
        return user;
      }
    }
    return null;
  }

  return {
    async createUser({ email, passwordHash }) {
      if (findByEmail(email)) {
        throw new Conflict('EMAIL_ALREADY_EXISTS', 'Email already exists');
      }
      const user = { id: nextUserId++, email, passwordHash, createdAt: now() };
      users.set(user.id, user);
      return { id: user.id, email: user.email, createdAt: user.createdAt };
    },

    async findUserByEmail(email) {
      const user = findByEmail(email);
      return user ? { ...user } : null;
    },

    async createSession(userId) {
      const session = {
        id: randomUUID(),
        userId,
        createdAt: now(),
        expiresAt: new Date(now().getTime() + SESSION_TTL_MS),
      };
      sessions.set(session.id, session);
      return { ...session };
    },

    async findSession(id) {
      const session = sessions.get(id);
      if (!session || session.expiresAt <= now()) {
        return null;
      }
      return { ...session };
    },

    async deleteSession(id) {
      return sessions.delete(id);
    },
  };
}

module.exports = { createMemoryAuthRepository };
