const { Pool } = require('pg');
const { ServiceUnavailable } = require('./errors');
const { logger } = require('./logger');

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
]);
const CONNECTION_ERROR_MESSAGE =
  /connection terminated|timeout exceeded when trying to connect|connection error/i;

function isConnectionError(error) {
  const code = String(error?.code ?? '');
  return (
    CONNECTION_ERROR_CODES.has(code) ||
    code.startsWith('08') ||
    code.startsWith('57P') ||
    CONNECTION_ERROR_MESSAGE.test(error?.message ?? '')
  );
}

function compact(sql) {
  return sql.replace(/\s+/g, ' ').trim();
}

function createDb({ connectionString, log = logger, poolOptions = {} }) {
  if (!connectionString) {
    throw new Error('connectionString is required');
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000, ...poolOptions });
  pool.on('error', (error) => log.error('idle database client error', { error: error.message }));

  async function query(text, params = []) {
    const startedAt = Date.now();
    try {
      const result = await pool.query(text, params);
      log.info('sql', {
        sql: compact(text),
        paramCount: params.length,
        rowCount: result.rowCount,
        durationMs: Date.now() - startedAt,
      });
      return result;
    } catch (error) {
      log.warn('sql failed', {
        sql: compact(text),
        paramCount: params.length,
        code: error.code,
        error: error.message,
        durationMs: Date.now() - startedAt,
      });
      if (isConnectionError(error)) {
        const unavailable = new ServiceUnavailable();
        unavailable.cause = error;
        throw unavailable;
      }
      throw error;
    }
  }

  async function verify() {
    await query('SELECT now()');
  }

  async function close() {
    await pool.end();
  }

  return { query, verify, close, pool };
}

module.exports = { createDb };
