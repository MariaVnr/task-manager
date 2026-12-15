const fs = require('node:fs');
const path = require('node:path');

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / (values.length || 1);
const fmt = (value, digits = 1) => value.toFixed(digits);

function category(frame) {
  const name = frame.functionName || '(anonymous)';
  if (name === '(idle)' || name === '(program)' || name === '(garbage collector)') {
    return name;
  }
  const url = frame.url || '';
  const modules = /node_modules[\\/](@[^\\/]+[\\/][^\\/]+|[^\\/]+)/.exec(url);
  if (modules) {
    return `npm: ${modules[1].replace('\\', '/')}`;
  }
  if (url.startsWith('node:')) {
    return 'Node.js (вбудоване)';
  }
  if (/[\\/]src[\\/]/.test(url)) {
    return 'код застосунку (src)';
  }
  return url ? 'інше' : 'Node.js (нативне)';
}

function analyzeProfile(file, windowSeconds) {
  const profile = JSON.parse(fs.readFileSync(file, 'utf8'));
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const { samples, timeDeltas } = profile;
  const times = [];
  let elapsed = 0;
  for (const delta of timeDeltas) {
    elapsed += delta;
    times.push(elapsed);
  }
  const from = elapsed - windowSeconds * 1e6;

  const byFunction = new Map();
  const byCategory = new Map();
  let totalTime = 0;
  samples.forEach((id, i) => {
    if (times[i] < from) {
      return;
    }
    const duration = timeDeltas[i + 1] ?? timeDeltas[i];
    const frame = nodes.get(id).callFrame;
    const where = frame.url ? `${path.basename(frame.url)}:${frame.lineNumber + 1}` : '';
    const key = `${frame.functionName || '(anonymous)'} ${where}`.trim();
    byFunction.set(key, (byFunction.get(key) || 0) + duration);
    const group = category(frame);
    byCategory.set(group, (byCategory.get(group) || 0) + duration);
    totalTime += duration;
  });

  const share = (map) =>
    [...map.entries()]
      .map(([name, time]) => ({ name, percent: (time / totalTime) * 100 }))
      .sort((a, b) => b.percent - a.percent);
  return { categories: share(byCategory), functions: share(byFunction) };
}

function analyzeMetrics(file, windowSeconds, stopAt) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const from = stopAt - windowSeconds * 1000;
  const window = data.samples.filter((s) => s.at >= from);
  return {
    seconds: window.length,
    cpuMean: mean(window.map((s) => s.cpuPercent)),
    cpuMax: Math.max(...window.map((s) => s.cpuPercent)),
    rssMean: mean(window.map((s) => s.rssMb)),
    rssMax: Math.max(...window.map((s) => s.rssMb)),
    heapMax: Math.max(...window.map((s) => s.heapMb)),
    loopP50: mean(window.map((s) => s.loopP50)),
    loopP99: mean(window.map((s) => s.loopP99)),
    loopMax: Math.max(...window.map((s) => s.loopMax)),
    poolTotalMax: Math.max(...window.map((s) => s.pool.total)),
    poolWaitingMean: mean(window.map((s) => s.pool.waiting)),
    poolWaitingMax: Math.max(...window.map((s) => s.pool.waiting)),
  };
}

function render(metrics, profile, windowSeconds) {
  const idle = profile.categories.find((c) => c.name === '(idle)')?.percent ?? 0;
  const lines = [
    '# Профіль сервера',
    '',
    `Усе нижче стосується останніх ${windowSeconds} с прогону (вікно вимірювання). Профайлер сповільнює сервер, тому затримки цього прогону не порівнюються з базовою лінією.`,
    '',
    '## Ресурси процесу Node.js',
    '',
    '| Показник | Значення |',
    '| --- | --- |',
    `| CPU процесу, середнє (100 % = одне ядро) | ${fmt(metrics.cpuMean)} % |`,
    `| CPU процесу, максимум за секунду | ${fmt(metrics.cpuMax)} % |`,
    `| Частка часу без роботи в CPU-профілі (очікування) | ${fmt(idle)} % |`,
    `| Затримка event loop, p50 / p99 / максимум | ${fmt(metrics.loopP50)} / ${fmt(metrics.loopP99)} / ${fmt(metrics.loopMax)} мс |`,
    `| RAM (RSS), середнє / максимум | ${fmt(metrics.rssMean, 0)} / ${fmt(metrics.rssMax, 0)} МБ |`,
    `| Купа (heap), максимум | ${fmt(metrics.heapMax, 0)} МБ |`,
    `| Пул pg: з'єднань, максимум | ${metrics.poolTotalMax} |`,
    `| Пул pg: запитів у черзі, середнє / максимум | ${fmt(metrics.poolWaitingMean, 2)} / ${metrics.poolWaitingMax} |`,
    '',
    'CPU процесу враховує всі потоки (головний потік, збирач сміття, пул потоків libuv), а частка очікування стосується лише головного потоку Node.js, тому ці два числа не мусять доповнювати одне одного до 100 %.',
    '',
    '## Куди йде час процесу (CPU-профіль)',
    '',
    '| Категорія | Частка |',
    '| --- | --- |',
    ...profile.categories.slice(0, 10).map((c) => `| ${c.name} | ${fmt(c.percent)} % |`),
    '',
    '## Найважчі функції за власним часом',
    '',
    '| Функція | Частка |',
    '| --- | --- |',
    ...profile.functions
      .filter((f) => !f.name.startsWith('(idle)'))
      .slice(0, 15)
      .map((f) => `| ${f.name} | ${fmt(f.percent)} % |`),
    '',
  ];
  return lines.join('\n');
}

function buildReport(dir, windowSeconds) {
  const stopAt = fs.statSync(path.join(dir, 'stop')).mtimeMs;
  const profileFile = fs.readdirSync(dir).find((name) => name.endsWith('.cpuprofile'));
  if (!profileFile) {
    throw new Error(`У ${dir} немає файлу .cpuprofile`);
  }
  const metrics = analyzeMetrics(path.join(dir, 'metrics.json'), windowSeconds, stopAt);
  const profile = analyzeProfile(path.join(dir, profileFile), windowSeconds);
  const markdown = render(metrics, profile, windowSeconds);
  fs.writeFileSync(path.join(dir, 'profile.md'), markdown);
  fs.writeFileSync(
    path.join(dir, 'profile.json'),
    `${JSON.stringify({ metrics, profile: { categories: profile.categories, functions: profile.functions.slice(0, 30) } }, null, 2)}\n`,
  );
  return { metrics, profile };
}

if (require.main === module) {
  const [dir, windowSeconds] = process.argv.slice(2);
  buildReport(path.resolve(dir), Number(windowSeconds));
}

module.exports = { buildReport, category };
