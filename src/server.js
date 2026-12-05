const { createApplication } = require('./index');
const { loadConfig } = require('./config');
const { createDb } = require('./shared/db');
const { logger } = require('./shared/logger');

async function start() {
  const config = loadConfig();
  const db = createDb({ connectionString: config.databaseUrl });

  try {
    await db.verify();
  } catch (error) {
    logger.error('database is unavailable at startup', { error: error.message });
    await db.close().catch(() => {});
    throw error;
  }

  const app = createApplication({
    db,
    cookieOptions: config.cookieOptions,
    gitSha: config.gitSha,
  });
  const server = app.listen(config.port, () =>
    logger.info('server started', { port: config.port }),
  );

  const shutdown = () => {
    logger.info('shutting down');
    server.close(() => db.close().finally(() => process.exit(0)));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  start().catch(() => process.exit(1));
}

module.exports = { start };
