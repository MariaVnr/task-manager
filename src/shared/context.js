const { AsyncLocalStorage } = require('node:async_hooks');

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

module.exports = { runWithContext, getContext, setContextValue };
