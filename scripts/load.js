const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { buildReport } = require('./profile-report');

const ROOT = path.resolve(__dirname, '..');
const K6_IMAGE = process.env.K6_IMAGE || 'grafana/k6:1.7.0';
const SERVER_PORT = Number(process.env.LOAD_PORT) || 3100;
const LOAD_DATABASE_URL =
  process.env.LOAD_DATABASE_URL ||
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_load';
const TREND_STATS = 'min,med,avg,p(90),p(95),p(99),max';
const SCENARIOS = {
  S1: 'GET /tasks',
  S2: 'GET /tasks?status&due_before',
  S3: 'GET /tasks?q',
  S4: 'POST /tasks',
  S5: 'PATCH /tasks/:id/status',
  S6: 'POST /auth/login',
};
const BUDGETS_MS = { S1: 200, S2: 200, S3: 200, S4: 100, S5: 100, S6: 500 };
const ERROR_RATE_LIMIT = 0.01;
const THRESHOLDS_CROSSED = 99;

function parseArgs(argv) {
  const args = {};
  for (const item of argv) {
    const match = /^--([a-z]+)=(.*)$/.exec(item);
    if (match) {
      args[match[1]] = match[2];
    }
  }
  const number = (value, fallback) => (value === undefined ? fallback : Number(value));
  const config = {
    label: args.label || 'baseline',
    runs: number(args.runs, 5),
    vus: number(args.vus, 20),
    warmup: number(args.warmup, 15),
    duration: number(args.duration, 60),
    think: number(args.think, 1),
    profile: args.profile === '1',
  };
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(config.label)) {
    throw new Error(`Некоректна назва --label=${config.label}: дозволені a-z, 0-9, ".", "_", "-"`);
  }
  for (const key of ['runs', 'vus', 'warmup', 'duration', 'think']) {
    if (!Number.isFinite(config[key]) || config[key] < 0) {
      throw new Error(`Некоректне значення --${key}`);
    }
  }
  if (config.runs < 1 || config.vus < 1 || config.duration < 1) {
    throw new Error('--runs, --vus і --duration мають бути не менші за 1');
  }
  return config;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', cwd: ROOT, ...options });
}

function gitInfo() {
  const sha = run('git', ['rev-parse', 'HEAD']).stdout.trim();
  const dirty = run('git', ['status', '--porcelain']).stdout.trim().length > 0;
  return { sha: sha || 'unknown', dirty };
}

function checkDocker() {
  if (run('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    throw new Error('Docker недоступний. Запусти Docker Desktop і повтори команду.');
  }
  if (run('docker', ['image', 'inspect', K6_IMAGE]).status !== 0) {
    log(`Завантажую образ ${K6_IMAGE} ...`);
    const pull = run('docker', ['pull', K6_IMAGE], { stdio: 'inherit' });
    if (pull.status !== 0) {
      throw new Error(`Не вдалося завантажити образ ${K6_IMAGE}`);
    }
  }
  const version = run('docker', ['run', '--rm', K6_IMAGE, 'version']);
  return version.stdout.trim().split('\n')[0];
}

function seedDatabase() {
  const result = run(process.execPath, ['scripts/seed-load.js']);
  if (result.status !== 0) {
    throw new Error(`seed-load завершився з помилкою:\n${result.stderr || result.stdout}`);
  }
  const match = /контрольна сума даних: (\w+)/.exec(result.stdout);
  if (!match) {
    throw new Error('seed-load не повернув контрольну суму даних');
  }
  return match[1];
}

async function postgresVersion() {
  const client = new Client({ connectionString: LOAD_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query('SHOW server_version');
    return rows[0].server_version;
  } finally {
    await client.end();
  }
}

async function waitFor(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return response;
      }
    } catch {
      // сервер ще запускається
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Не дочекалась відповіді ${url} за ${timeoutMs / 1000} с`);
}

async function startServer(sha, logFile, profileDir) {
  const fd = fs.openSync(logFile, 'w');
  const flags = profileDir
    ? [
        '--cpu-prof',
        `--cpu-prof-dir=${profileDir}`,
        '--require',
        path.join(ROOT, 'scripts', 'profile-hooks.js'),
      ]
    : [];
  const child = spawn(process.execPath, [...flags, 'src/server.js'], {
    cwd: ROOT,
    stdio: ['ignore', fd, fd],
    env: {
      ...process.env,
      DATABASE_URL: LOAD_DATABASE_URL,
      PORT: String(SERVER_PORT),
      GIT_SHA: sha,
      ...(profileDir ? { PROFILE_DIR: profileDir } : {}),
    },
  });
  fs.closeSync(fd);
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const base = `http://127.0.0.1:${SERVER_PORT}`;
  try {
    await Promise.race([
      waitFor(`${base}/ready`, 30000),
      exited.then(() => {
        throw new Error(`Сервер завершився одразу після запуску, див. ${logFile}`);
      }),
    ]);
    const version = await (await fetch(`${base}/version`)).json();
    if (version.sha !== sha) {
      throw new Error(`/version повернув ${version.sha}, очікувався ${sha}`);
    }
  } catch (error) {
    child.kill();
    throw error;
  }
  return {
    async stop() {
      if (profileDir) {
        fs.writeFileSync(path.join(profileDir, 'stop'), '');
      } else {
        child.kill('SIGTERM');
      }
      const timer = setTimeout(() => child.kill('SIGKILL'), profileDir ? 20000 : 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}

function runK6(config, outDir, runNumber) {
  const args = ['run', '--rm', '-i'];
  if (process.platform === 'linux') {
    args.push('--add-host=host.docker.internal:host-gateway');
  }
  const env = {
    BASE_URL: `http://host.docker.internal:${SERVER_PORT}`,
    VUS: config.vus,
    WARMUP_SECONDS: config.warmup,
    DURATION_SECONDS: config.duration,
    THINK_TIME: config.think,
  };
  for (const [key, value] of Object.entries(env)) {
    args.push('-e', `${key}=${value}`);
  }
  args.push(
    '-v',
    `${path.join(ROOT, 'load')}:/scripts:ro`,
    '-v',
    `${outDir}:/out`,
    K6_IMAGE,
    'run',
    '/scripts/scenario.js',
    `--summary-export=/out/run-${runNumber}.json`,
    `--summary-trend-stats=${TREND_STATS}`,
    '--quiet',
  );
  const result = spawnSync('docker', args, { stdio: 'inherit', cwd: ROOT });
  if (result.status !== 0 && result.status !== THRESHOLDS_CROSSED) {
    throw new Error(`k6 завершився з кодом ${result.status}`);
  }
  return { thresholdsCrossed: result.status === THRESHOLDS_CROSSED };
}

function findMetric(metrics, name, tags) {
  const wanted = JSON.stringify(Object.entries(tags).sort());
  for (const [key, value] of Object.entries(metrics)) {
    const match = /^([^{]+)(?:\{(.*)\})?$/.exec(key);
    if (!match || match[1] !== name) {
      continue;
    }
    const found = (match[2] ? match[2].split(',') : []).map((pair) => pair.split(':'));
    if (JSON.stringify(found.sort()) === wanted) {
      return value.values || value;
    }
  }
  return undefined;
}

function readRun(file, measureSeconds) {
  const { metrics } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = { scenarios: {} };
  for (const id of Object.keys(SCENARIOS)) {
    const duration = findMetric(metrics, 'http_req_duration', { phase: 'measure', scn: id });
    if (!duration) {
      throw new Error(`У ${file} немає метрик для ${id}`);
    }
    result.scenarios[id] = {
      p50: duration.med,
      p95: duration['p(95)'],
      p99: duration['p(99)'],
      max: duration.max,
    };
  }
  const all = findMetric(metrics, 'http_req_duration', { phase: 'measure' });
  const requests = findMetric(metrics, 'http_reqs', { phase: 'measure' });
  const failed = findMetric(metrics, 'http_req_failed', { phase: 'measure' });
  result.total = {
    p50: all.med,
    p95: all['p(95)'],
    p99: all['p(99)'],
    requests: requests.count,
    rps: requests.count / measureSeconds,
    errorRate: failed.rate ?? failed.value ?? 0,
  };
  return result;
}

function stats(values) {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance =
    values.length > 1
      ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1)
      : 0;
  return {
    mean,
    min: Math.min(...values),
    max: Math.max(...values),
    stdev: Math.sqrt(variance),
    spreadPercent: mean === 0 ? 0 : ((Math.max(...values) - Math.min(...values)) / mean) * 100,
  };
}

function aggregate(runs) {
  const pick = (get) => stats(runs.map(get));
  const scenarios = {};
  for (const id of Object.keys(SCENARIOS)) {
    scenarios[id] = {
      p50: pick((r) => r.scenarios[id].p50),
      p95: pick((r) => r.scenarios[id].p95),
      p99: pick((r) => r.scenarios[id].p99),
    };
  }
  return {
    scenarios,
    total: {
      p50: pick((r) => r.total.p50),
      p95: pick((r) => r.total.p95),
      p99: pick((r) => r.total.p99),
      rps: pick((r) => r.total.rps),
      requests: pick((r) => r.total.requests),
      errorRate: pick((r) => r.total.errorRate),
    },
  };
}

const ms = (value) => value.toFixed(1);
const range = (s) => `${ms(s.mean)} (${ms(s.min)}-${ms(s.max)})`;

function renderMarkdown(summary) {
  const { meta, aggregate: agg } = summary;
  const lines = [
    `# Навантажувальні вимірювання: ${meta.label}`,
    '',
    '## Умови',
    '',
    `- Дата: ${meta.date}`,
    `- Коміт: ${meta.sha}${meta.dirty ? ' (є незакомічені зміни)' : ''}`,
    `- Node.js ${meta.node}, PostgreSQL ${meta.postgres}, ${meta.k6}, образ ${meta.k6Image}`,
    `- Комп'ютер: ${meta.machine.cpu} (${meta.machine.cores} ядер), ${meta.machine.ramGb} ГБ RAM, ${meta.machine.platform}`,
    `- Параметри: ${meta.params.vus} VU, прогрів ${meta.params.warmup} с, вимірювання ${meta.params.duration} с, пауза ${meta.params.think} с, повторів ${meta.params.runs}`,
    `- Контрольна сума даних: ${meta.checksum}`,
    '',
    '## Затримка за сценаріями, мс',
    '',
    'Формат: середнє за повторами (мінімум-максимум). Розкид - це (макс - мін) / середнє.',
    '',
    '| Сценарій | Запит | p50 | p95 | p99 | Розкид p95 | Бюджет p95 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const [id, name] of Object.entries(SCENARIOS)) {
    const s = agg.scenarios[id];
    lines.push(
      `| ${id} | ${name} | ${range(s.p50)} | ${range(s.p95)} | ${range(s.p99)} | ${s.p95.spreadPercent.toFixed(0)} % | ${BUDGETS_MS[id]} |`,
    );
  }
  const t = agg.total;
  lines.push(
    '',
    '## Загалом',
    '',
    '| Метрика | Середнє | Мін | Макс | Стандартне відхилення |',
    '| --- | --- | --- | --- | --- |',
    `| p50, мс | ${ms(t.p50.mean)} | ${ms(t.p50.min)} | ${ms(t.p50.max)} | ${ms(t.p50.stdev)} |`,
    `| p95, мс | ${ms(t.p95.mean)} | ${ms(t.p95.min)} | ${ms(t.p95.max)} | ${ms(t.p95.stdev)} |`,
    `| p99, мс | ${ms(t.p99.mean)} | ${ms(t.p99.min)} | ${ms(t.p99.max)} | ${ms(t.p99.stdev)} |`,
    `| RPS | ${ms(t.rps.mean)} | ${ms(t.rps.min)} | ${ms(t.rps.max)} | ${ms(t.rps.stdev)} |`,
    `| Запитів за прогін | ${t.requests.mean.toFixed(0)} | ${t.requests.min} | ${t.requests.max} | ${ms(t.requests.stdev)} |`,
    `| Частка помилок | ${(t.errorRate.mean * 100).toFixed(2)} % | ${(t.errorRate.min * 100).toFixed(2)} % | ${(t.errorRate.max * 100).toFixed(2)} % | - |`,
    '',
    `Пороги з розділу 11.5 spec.md перевищено у ${meta.runsWithCrossedThresholds} з ${meta.params.runs} прогонів.`,
    ...(t.errorRate.max > ERROR_RATE_LIMIT
      ? ['', '**УВАГА: частка помилок перевищує 1 %, результати недостовірні.**', '']
      : []),
    '',
  );
  return lines.join('\n');
}

async function main() {
  const config = parseArgs(process.argv.slice(2));
  const outDir = path.join(ROOT, 'reports', 'load', config.label);
  if (fs.existsSync(path.join(outDir, 'summary.json')) && !/^(smoke|profile)/.test(config.label)) {
    throw new Error(
      `Результати "${config.label}" уже існують у ${outDir}. ` +
        'Базова лінія не перезаписується: обери іншу назву, наприклад LABEL=after-fix.',
    );
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const k6Version = checkDocker();
  const git = gitInfo();
  log(`Коміт ${git.sha}${git.dirty ? ' (є незакомічені зміни)' : ''}, ${k6Version}`);

  const runs = [];
  const checksums = new Set();
  let crossed = 0;
  let postgres = 'unknown';

  for (let n = 1; n <= config.runs; n += 1) {
    log(`\n=== Прогін ${n} з ${config.runs} ===`);
    checksums.add(seedDatabase());
    postgres = await postgresVersion();
    const profileDir = config.profile ? path.join(outDir, `profile-run-${n}`) : undefined;
    if (profileDir) {
      fs.mkdirSync(profileDir, { recursive: true });
    }
    const server = await startServer(git.sha, path.join(outDir, `server-run-${n}.log`), profileDir);
    try {
      const { thresholdsCrossed } = runK6(config, outDir, n);
      if (thresholdsCrossed) {
        crossed += 1;
      }
    } finally {
      await server.stop();
    }
    if (profileDir) {
      buildReport(profileDir, config.duration);
      log(`Профіль: ${path.relative(ROOT, profileDir)}${path.sep}profile.md`);
    }
    const result = readRun(path.join(outDir, `run-${n}.json`), config.duration);
    if (result.total.errorRate > ERROR_RATE_LIMIT) {
      log(
        `УВАГА: частка помилок ${(result.total.errorRate * 100).toFixed(1)} %. ` +
          'Результати недостовірні: перевір відповіді сервера у server-run-N.log.',
      );
    }
    runs.push(result);
  }

  if (checksums.size !== 1) {
    throw new Error('Контрольні суми даних у прогонах різні: дані не відтворюються.');
  }

  const cpus = os.cpus();
  const summary = {
    meta: {
      label: config.label,
      date: new Date().toISOString(),
      sha: git.sha,
      dirty: git.dirty,
      node: process.version,
      postgres,
      k6: k6Version,
      k6Image: K6_IMAGE,
      machine: {
        cpu: cpus[0].model.trim(),
        cores: cpus.length,
        ramGb: Math.round(os.totalmem() / 1024 ** 3),
        platform: `${os.type()} ${os.release()}`,
      },
      params: config,
      checksum: [...checksums][0],
      runsWithCrossedThresholds: crossed,
    },
    runs,
    aggregate: aggregate(runs),
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'summary.md'), renderMarkdown(summary));
  log(`\nРезультати: ${path.relative(ROOT, outDir)}${path.sep}summary.md`);

  if (crossed > 0) {
    log(`Пороги бюджету перевищено у ${crossed} з ${config.runs} прогонів.`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`load: ${error.message}\n`);
    process.exit(1);
  });
}

module.exports = { findMetric, stats, aggregate, readRun, renderMarkdown };
