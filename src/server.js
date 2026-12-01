const { createApp } = require('./app');
const { logger } = require('./shared/logger');

const PORT = Number(process.env.PORT) || 3000;

function start() {
  const app = createApp();
  return app.listen(PORT, () => logger.info('server started', { port: PORT }));
}

if (require.main === module) {
  start();
}

module.exports = { start };
