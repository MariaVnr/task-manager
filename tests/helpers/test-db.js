const TEST_DATABASE_NAME = 'taskmanager_test';

function requireTestDatabaseUrl() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Integration tests need the test database: ' +
        'run `make db-up` and copy .env.example to .env.',
    );
  }
  return url;
}

async function assertTestDatabase(pool) {
  const { rows } = await pool.query('SELECT current_database() AS name');
  const name = rows[0].name;
  if (name !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to modify database "${name}": tests may only use "${TEST_DATABASE_NAME}". ` +
        'Check TEST_DATABASE_URL.',
    );
  }
}

async function resetTestDatabase(pool) {
  await assertTestDatabase(pool);
  await pool.query('TRUNCATE users, sessions, tasks RESTART IDENTITY CASCADE');
}

module.exports = {
  TEST_DATABASE_NAME,
  requireTestDatabaseUrl,
  assertTestDatabase,
  resetTestDatabase,
};
