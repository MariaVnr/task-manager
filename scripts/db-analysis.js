const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const LOAD_DATABASE_URL =
  process.env.LOAD_DATABASE_URL ||
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_load';
const PAGE = 50;
const HEAVY_USER = 1;
const NORMAL_USER = 500;
const COLUMNS =
  'id, user_id, title, description, status, priority, deadline, created_at, updated_at';

const QUERIES = [
  {
    name: 'S1 список, звичайний користувач (перша сторінка, LIMIT 50)',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT ${PAGE}`,
    params: [NORMAL_USER],
  },
  {
    name: 'S1 список, «важкий» користувач (перша сторінка, LIMIT 50)',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT ${PAGE}`,
    params: [HEAVY_USER],
  },
  {
    name: 'S1 список, «важкий» користувач, без LIMIT (як було до виправлення)',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC`,
    params: [HEAVY_USER],
  },
  {
    name: 'S2 фільтр status + due_before, «важкий» користувач',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 AND status = $2 AND deadline <= $3 ORDER BY created_at DESC, id DESC LIMIT ${PAGE}`,
    params: [HEAVY_USER, 'todo', '2026-06-30'],
  },
  {
    name: 'S3 пошук ILIKE, звичайний користувач',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC LIMIT ${PAGE}`,
    params: [NORMAL_USER, '%report%'],
  },
  {
    name: 'S3 пошук ILIKE, «важкий» користувач',
    sql: `SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC LIMIT ${PAGE}`,
    params: [HEAVY_USER, '%report%'],
  },
  {
    name: 'S6 пошук користувача за email (вхід)',
    sql: 'SELECT id, email, password_hash, created_at FROM users WHERE lower(email) = lower($1)',
    params: ['load-user-0500@example.test'],
  },
  {
    name: 'Перевірка сесії (виконується в кожному запиті)',
    sql: 'SELECT id, user_id, created_at, expires_at FROM sessions WHERE id = $1',
    params: ['00000000-0000-0000-0000-000000000000'],
  },
];

async function explain(client, { sql, params }) {
  const { rows } = await client.query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
  const lines = rows.map((row) => row['QUERY PLAN']);
  const number = (pattern) => {
    const match = pattern.exec(lines.join('\n'));
    return match ? Number(match[1]) : undefined;
  };
  const scan = /(Seq Scan|Index Scan|Index Only Scan|Bitmap Heap Scan)/.exec(lines.join('\n'));
  return {
    lines,
    executionMs: number(/Execution Time: ([\d.]+) ms/),
    planningMs: number(/Planning Time: ([\d.]+) ms/),
    rows: number(/actual time=[\d.]+\.\.[\d.]+ rows=(\d+)/),
    scan: scan ? scan[1] : '-',
  };
}

async function jsonSize(client, userId, limit) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS rows, coalesce(sum(octet_length(row_to_json(t)::text)), 0)::int AS bytes
     FROM (SELECT ${COLUMNS} FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2) t`,
    [userId, limit],
  );
  return rows[0];
}

async function main() {
  const client = new Client({ connectionString: LOAD_DATABASE_URL });
  await client.connect();
  try {
    const database = (await client.query('SELECT current_database() AS name, version() AS version'))
      .rows[0];
    const counts = (
      await client.query(
        `SELECT (SELECT count(*) FROM users)::int AS users,
                (SELECT count(*) FROM tasks)::int AS tasks,
                (SELECT count(*) FROM sessions)::int AS sessions`,
      )
    ).rows[0];
    const perUser = (
      await client.query(
        `SELECT min(n)::int AS min, round(avg(n))::int AS avg, max(n)::int AS max
         FROM (SELECT count(*) AS n FROM tasks GROUP BY user_id) c`,
      )
    ).rows[0];
    const sizes = (
      await client.query(
        `SELECT relname AS name, pg_size_pretty(pg_total_relation_size(relid)) AS total,
                pg_size_pretty(pg_relation_size(relid)) AS table_size
         FROM pg_stat_user_tables ORDER BY relname`,
      )
    ).rows;
    const indexes = (
      await client.query(
        `SELECT relname AS "table", indexrelname AS name, pg_size_pretty(pg_relation_size(indexrelid)) AS size,
                idx_scan::int AS scans
         FROM pg_stat_user_indexes ORDER BY relname, indexrelname`,
      )
    ).rows;
    const ALL = 2147483647;
    const normalSize = await jsonSize(client, NORMAL_USER, PAGE);
    const heavySize = await jsonSize(client, HEAVY_USER, PAGE);
    const heavyFullSize = await jsonSize(client, HEAVY_USER, ALL);

    const results = [];
    for (const query of QUERIES) {
      results.push({ ...query, ...(await explain(client, query)) });
    }

    const out = [
      '# Аналіз бази даних',
      '',
      `База ${database.name}, ${database.version.split(',')[0]}.`,
      '',
      '## Кількість рядків',
      '',
      '| Таблиця | Рядків |',
      '| --- | --- |',
      `| users | ${counts.users} |`,
      `| tasks | ${counts.tasks} |`,
      `| sessions | ${counts.sessions} |`,
      '',
      `Завдань на користувача: мінімум ${perUser.min}, у середньому ${perUser.avg}, максимум ${perUser.max}.`,
      '',
      '## Розмір відповіді GET /tasks (JSON)',
      '',
      '| Користувач | Завдань | Розмір JSON, КБ |',
      '| --- | --- | --- |',
      `| звичайний (id ${NORMAL_USER}), перша сторінка | ${normalSize.rows} | ${(normalSize.bytes / 1024).toFixed(1)} |`,
      `| «важкий» (id ${HEAVY_USER}), перша сторінка (limit ${PAGE}) | ${heavySize.rows} | ${(heavySize.bytes / 1024).toFixed(1)} |`,
      `| «важкий» (id ${HEAVY_USER}), усі завдання (як було до виправлення) | ${heavyFullSize.rows} | ${(heavyFullSize.bytes / 1024).toFixed(1)} |`,
      '',
      '## Розміри таблиць',
      '',
      '| Таблиця | Разом з індексами | Лише дані |',
      '| --- | --- | --- |',
      ...sizes.map((s) => `| ${s.name} | ${s.total} | ${s.table_size} |`),
      '',
      '## Індекси',
      '',
      'Лічильник сканувань накопичується від початку роботи цієї бази й показує, які індекси реально використовуються.',
      '',
      '| Таблиця | Індекс | Розмір | Сканувань |',
      '| --- | --- | --- | --- |',
      ...indexes.map((i) => `| ${i.table} | ${i.name} | ${i.size} | ${i.scans} |`),
      '',
      '## Підсумок запитів',
      '',
      '| Запит | Рядків | Тип сканування | Планування, мс | Виконання, мс |',
      '| --- | --- | --- | --- | --- |',
      ...results.map(
        (r) =>
          `| ${r.name} | ${r.rows ?? '-'} | ${r.scan} | ${r.planningMs ?? '-'} | ${r.executionMs ?? '-'} |`,
      ),
      '',
      '## Плани EXPLAIN (ANALYZE, BUFFERS)',
      '',
    ];
    for (const r of results) {
      out.push(`### ${r.name}`, '', '```sql', r.sql, '```', '', '```text', ...r.lines, '```', '');
    }

    const file = path.resolve(__dirname, '..', 'reports', 'load', 'db-analysis.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out.join('\n'));
    process.stdout.write(`Результат: ${path.relative(process.cwd(), file)}\n`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  process.stderr.write(`db-analysis: ${error.message}\n`);
  process.exit(1);
});
