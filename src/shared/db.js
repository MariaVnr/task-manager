const { Pool } = require('pg');
const { ServiceUnavailable } = require('./errors');
const { logger } = require('./logger');
const { getContext, runWithContext } = require('./context');

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
]);
const CONNECTION_ERROR_MESSAGE =
  /connection terminated|timeout exceeded when trying to connect|connection error/i;
const DEFAULT_RETRY_DELAYS_MS = [50, 200];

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

function toServiceUnavailable(error) {
  const unavailable = new ServiceUnavailable();
  unavailable.cause = error;
  return unavailable;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createDb({
  connectionString,
  log = logger,
  poolOptions = {},
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
}) {
  if (!connectionString) {
    throw new Error('connectionString is required');
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000, ...poolOptions });
  pool.on('error', (error) => log.error('idle database client error', { error: error.message }));

  async function run(executor, text, params) {
    const startedAt = Date.now();
    try {
      const result = await executor.query(text, params);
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
      throw isConnectionError(error) ? toServiceUnavailable(error) : error;
    }
  }

  async function query(text, params = [], { retry = false } = {}) {
    const tx = getContext().tx;
    const delays = retry && !tx ? retryDelaysMs : [];
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await run(tx ?? pool, text, params);
      } catch (error) {
        if (!(error instanceof ServiceUnavailable) || attempt >= delays.length) {
          throw error;
        }
        log.warn('sql retry', { attempt: attempt + 1, delayMs: delays[attempt] });
        await sleep(delays[attempt]);
      }
    }
  }

  async function transaction(work) {
    if (getContext().tx) {
      return work();
    }
    let client;
    try {
      client = await pool.connect();
    } catch (error) {
      throw isConnectionError(error) ? toServiceUnavailable(error) : error;
    }
    let broken = false;
    try {
      await run(client, 'BEGIN', []);
      const result = await runWithContext({ ...getContext(), tx: client }, work);
      await run(client, 'COMMIT', []);
      return result;
    } catch (error) {
      broken = error instanceof ServiceUnavailable;
      await run(client, 'ROLLBACK', []).catch(() => {});
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async function verify() {
    await query('SELECT now()');
  }

  async function close() {
    await pool.end();
  }

  return { query, transaction, verify, close, pool };
}

module.exports = { createDb };
