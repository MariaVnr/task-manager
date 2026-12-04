const { Conflict } = require('../shared/errors');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIQUE_VIOLATION = '23505';

function toUser(row) {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
  };
}

function toSession(row) {
  return {
    id: row.id,
    userId: row.user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function createPgAuthRepository({ db }) {
  return {
    async createUser({ email, passwordHash }) {
      try {
        const { rows } = await db.query(
          `INSERT INTO users (email, password_hash)
           VALUES ($1, $2)
           RETURNING id, email, password_hash, created_at`,
          [email, passwordHash],
        );
        const { id, email: savedEmail, createdAt } = toUser(rows[0]);
        return { id, email: savedEmail, createdAt };
      } catch (error) {
        if (error.code === UNIQUE_VIOLATION) {
          throw new Conflict('EMAIL_ALREADY_EXISTS', 'Email already exists');
        }
        throw error;
      }
    },

    async findUserByEmail(email) {
      const { rows } = await db.query(
        `SELECT id, email, password_hash, created_at
         FROM users
         WHERE lower(email) = lower($1)`,
        [email],
        { retry: true },
      );
      return rows[0] ? toUser(rows[0]) : null;
    },

    async createSession(userId) {
      return db.transaction(async () => {
        await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [userId]);
        const { rows } = await db.query(
          `INSERT INTO sessions (user_id, expires_at)
           VALUES ($1, now() + interval '7 days')
           RETURNING id, user_id, created_at, expires_at`,
          [userId],
        );
        return toSession(rows[0]);
      });
    },

    async findSession(id) {
      if (!UUID_PATTERN.test(id)) {
        return null;
      }
      const { rows } = await db.query(
        `SELECT id, user_id, created_at, expires_at
         FROM sessions
         WHERE id = $1 AND expires_at > now()`,
        [id],
        { retry: true },
      );
      return rows[0] ? toSession(rows[0]) : null;
    },

    async deleteSession(id) {
      if (!UUID_PATTERN.test(id)) {
        return false;
      }
      const { rowCount } = await db.query('DELETE FROM sessions WHERE id = $1', [id]);
      return rowCount > 0;
    },
  };
}

module.exports = { createPgAuthRepository };
