const argon2 = require('argon2');

function hash(password) {
  return argon2.hash(password, { type: argon2.argon2id });
}

function verify(passwordHash, password) {
  return argon2.verify(passwordHash, password);
}

module.exports = { hash, verify };
