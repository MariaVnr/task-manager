const { createApplication } = require('./index');
const { logger } = require('./shared/logger');

const PORT = Number(process.env.PORT) || 3000;

function start() {
  const app = createApplication({
    cookieOptions: { secure: process.env.NODE_ENV === 'production' },
  });
  return app.listen(PORT, () => logger.info('server started', { port: PORT }));
}

if (require.main === module) {
  start();
}

module.exports = { start };
