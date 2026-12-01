const { AsyncLocalStorage } = require('node:async_hooks');
const { Unauthorized } = require('./errors');

const storage = new AsyncLocalStorage();

function runWithContext(initial, fn) {
  return storage.run({ ...initial }, fn);
}

function getContext() {
  return storage.getStore() ?? {};
}

function setContextValue(key, value) {
  const store = storage.getStore();
  if (store) {
    store[key] = value;
  }
}

function requireUserId() {
  const { userId } = getContext();
  if (userId === undefined) {
    throw new Unauthorized();
  }
  return userId;
}

module.exports = { runWithContext, getContext, setContextValue, requireUserId };
