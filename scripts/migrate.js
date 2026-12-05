const path = require('node:path');
const { spawnSync } = require('node:child_process');

const KINDS = {
  schema: { dir: 'migrations/schema', table: 'pgmigrations' },
  data: { dir: 'migrations/data', table: 'pgmigrations_data' },
  indexes: { dir: 'migrations/indexes', table: 'pgmigrations_indexes' },
};

const root = path.resolve(__dirname, '..');
const bin = path.join(root, 'node_modules/node-pg-migrate/bin/node-pg-migrate.js');

function run(kind, urlVariable) {
  const { dir, table } = KINDS[kind];
  const args = [bin, 'up', '-m', dir, '-t', table, '-d', urlVariable];
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const [kind = 'all', ...flags] = process.argv.slice(2);
const urlVariable = flags.includes('--test') ? 'TEST_DATABASE_URL' : 'DATABASE_URL';

if (kind !== 'all' && !KINDS[kind]) {
  process.stderr.write(`Unknown migration kind "${kind}". Use schema, data, indexes or all.\n`);
  process.exit(2);
}

for (const name of kind === 'all' ? Object.keys(KINDS) : [kind]) {
  run(name, urlVariable);
}
