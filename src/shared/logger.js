const { getContext } = require('./context');

function createLogger(write = (line) => process.stdout.write(`${line}\n`)) {
  function log(level, msg, extra = {}) {
    const { requestId, userId } = getContext();
    const entry = { time: new Date().toISOString(), level, requestId, userId, msg };
    for (const [key, value] of Object.entries(extra)) {
      if (!(key in entry)) {
        entry[key] = value;
      }
    }
    write(JSON.stringify(entry));
  }

  return {
    info: (msg, extra) => log('info', msg, extra),
    warn: (msg, extra) => log('warn', msg, extra),
    error: (msg, extra) => log('error', msg, extra),
  };
}

module.exports = { createLogger, logger: createLogger() };
