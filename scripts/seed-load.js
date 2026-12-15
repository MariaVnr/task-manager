const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const argon2 = require('argon2');

const LOAD_DATABASE_NAME = 'taskmanager_load';
const DEFAULT_URL = `postgres://taskmanager:taskmanager@127.0.0.1:5439/${LOAD_DATABASE_NAME}`;

const USERS = 1000;
const HEAVY_USERS = 10;
const TASKS_PER_USER = 50;
const TASKS_PER_HEAVY_USER = 5000;
const PASSWORD = 'load-test-password';
const emailOf = (n) => `load-user-${String(n).padStart(4, '0')}@example.test`;

const SEED = 20261214;
const BASE_TIME = Date.UTC(2026, 0, 1);
const DAY = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 5000;

const VERBS = [
  'Prepare',
  'Review',
  'Update',
  'Write',
  'Fix',
  'Plan',
  'Test',
  'Deploy',
  'Send',
  'Check',
];
const OBJECTS = [
  'report',
  'budget',
  'meeting',
  'invoice',
  'design',
  'backup',
  'release',
  'contract',
  'dashboard',
  'schedule',
];
const STATUSES = ['todo', 'todo', 'todo', 'in_progress', 'done', 'done'];
const PRIORITIES = ['low', 'medium', 'medium', 'high'];

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveUrls(env = process.env) {
  const url = new URL(env.LOAD_DATABASE_URL || DEFAULT_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (name !== LOAD_DATABASE_NAME) {
    throw new Error(
      `LOAD_DATABASE_URL має вести на базу "${LOAD_DATABASE_NAME}", а не на "${name}". ` +
        'Скрипт очищає таблиці, тому інші бази заборонені.',
    );
  }
  const admin = new URL(url.href);
  admin.pathname = '/postgres';
  return { loadUrl: url.href, adminUrl: admin.href };
}

async function ensureDatabase(adminUrl) {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      LOAD_DATABASE_NAME,
    ]);
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE ${LOAD_DATABASE_NAME}`);
      log(`створено базу ${LOAD_DATABASE_NAME}`);
    }
  } finally {
    await client.end();
  }
}

function migrate(loadUrl) {
  const script = path.resolve(__dirname, 'migrate.js');
  const result = spawnSync(process.execPath, [script, 'all'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: loadUrl },
  });
  if (result.status !== 0) {
    throw new Error('міграції завершились з помилкою');
  }
}

function buildTasks(random) {
  const tasks = [];
  for (let userId = 1; userId <= USERS; userId += 1) {
    const count = userId <= HEAVY_USERS ? TASKS_PER_HEAVY_USER : TASKS_PER_USER;
    for (let n = 1; n <= count; n += 1) {
      const createdAt = BASE_TIME + Math.floor(random() * 365 * DAY);
      const hasDeadline = random() < 0.7;
      const hasDescription = random() < 0.5;
      const verb = VERBS[Math.floor(random() * VERBS.length)];
      const object = OBJECTS[Math.floor(random() * OBJECTS.length)];
      tasks.push({
        userId,
        title: `${verb} ${object} ${n}`,
        description: hasDescription ? `Details for ${object} ${n}` : null,
        status: STATUSES[Math.floor(random() * STATUSES.length)],
        priority: PRIORITIES[Math.floor(random() * PRIORITIES.length)],
        deadline: hasDeadline
          ? new Date(BASE_TIME + Math.floor((random() * 360 - 90) * DAY)).toISOString()
          : null,
        createdAt: new Date(createdAt).toISOString(),
        sortKey: createdAt,
      });
    }
  }
  tasks.sort((a, b) => a.sortKey - b.sortKey || a.userId - b.userId);
  return tasks;
}

async function insertUsers(client, passwordHash) {
  const emails = Array.from({ length: USERS }, (_, i) => emailOf(i + 1));
  await client.query(
    `INSERT INTO users (email, password_hash, created_at)
     SELECT e, $2, $3::timestamptz FROM unnest($1::text[]) AS t(e)`,
    [emails, passwordHash, new Date(BASE_TIME).toISOString()],
  );
}

async function insertTasks(client, tasks) {
  for (let from = 0; from < tasks.length; from += BATCH_SIZE) {
    const batch = tasks.slice(from, from + BATCH_SIZE);
    await client.query(
      `INSERT INTO tasks (user_id, title, description, status, priority, deadline, created_at, updated_at)
       SELECT uid, title, descr, st, pr, dl, c, c
       FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[], $7::timestamptz[])
         AS t(uid, title, descr, st, pr, dl, c)`,
      [
        batch.map((t) => t.userId),
        batch.map((t) => t.title),
        batch.map((t) => t.description),
        batch.map((t) => t.status),
        batch.map((t) => t.priority),
        batch.map((t) => t.deadline),
        batch.map((t) => t.createdAt),
      ],
    );
  }
}

async function seed(loadUrl) {
  const client = new Client({ connectionString: loadUrl });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT current_database() AS name');
    if (rows[0].name !== LOAD_DATABASE_NAME) {
      throw new Error(
        `Відмова очищати базу "${rows[0].name}": дозволена лише "${LOAD_DATABASE_NAME}".`,
      );
    }

    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const tasks = buildTasks(createRandom(SEED));

    await client.query('BEGIN');
    await client.query('TRUNCATE users, sessions, tasks RESTART IDENTITY CASCADE');
    await insertUsers(client, passwordHash);
    await insertTasks(client, tasks);
    await client.query('COMMIT');

    await client.query('ANALYZE users');
    await client.query('ANALYZE sessions');
    await client.query('ANALYZE tasks');

    const counts = await client.query(
      `SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM tasks) AS tasks`,
    );
    const { rows: sumRows } = await client.query(
      `SELECT md5(string_agg(concat_ws('|', user_id, title, coalesce(description, ''), status, priority,
                                        coalesce(deadline::text, ''), created_at::text), ',' ORDER BY id)) AS checksum
       FROM tasks`,
    );
    return { ...counts.rows[0], checksum: sumRows[0].checksum };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

async function main() {
  const { loadUrl, adminUrl } = resolveUrls();
  const startedAt = Date.now();

  await ensureDatabase(adminUrl);
  migrate(loadUrl);
  const result = await seed(loadUrl);

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  log('');
  log(`База ${LOAD_DATABASE_NAME} готова за ${seconds} с`);
  log(`  users: ${result.users}, tasks: ${result.tasks}`);
  log(`  контрольна сума даних: ${result.checksum}`);
  log(`  вхід у тесті: ${emailOf(1)} ... ${emailOf(USERS)}, пароль ${PASSWORD}`);
  log(`  «важкі» користувачі: id 1..${HEAVY_USERS} (по ${TASKS_PER_HEAVY_USER} завдань)`);
  log(`  адреса: ${loadUrl.replace(/\/\/[^@]*@/, '//***@')}`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`seed-load: ${error.message}\n`);
    process.exit(1);
  });
}

module.exports = { createRandom, emailOf, PASSWORD, USERS, HEAVY_USERS };
