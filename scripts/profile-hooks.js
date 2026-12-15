const fs = require('node:fs');
const path = require('node:path');
const { monitorEventLoopDelay } = require('node:perf_hooks');

const dir = process.env.PROFILE_DIR;
if (!dir) {
  throw new Error('PROFILE_DIR не задано');
}

const pools = [];
const pg = require('pg');
const BasePool = pg.Pool;
pg.Pool = class TrackedPool extends BasePool {
  constructor(...args) {
    super(...args);
    pools.push(this);
  }
};

const toMs = (nanoseconds) => nanoseconds / 1e6;
const perSecond = monitorEventLoopDelay({ resolution: 10 });
const total = monitorEventLoopDelay({ resolution: 10 });
perSecond.enable();
total.enable();

const samples = [];
let lastTime = process.hrtime.bigint();
let lastCpu = process.cpuUsage();

function sample() {
  const now = process.hrtime.bigint();
  const cpu = process.cpuUsage();
  const wallMicros = Number(now - lastTime) / 1000;
  const cpuMicros = cpu.user - lastCpu.user + (cpu.system - lastCpu.system);
  const memory = process.memoryUsage();
  const pool = pools.reduce(
    (sum, p) => ({
      total: sum.total + p.totalCount,
      idle: sum.idle + p.idleCount,
      waiting: sum.waiting + p.waitingCount,
    }),
    { total: 0, idle: 0, waiting: 0 },
  );
  samples.push({
    at: Date.now(),
    cpuPercent: (cpuMicros / wallMicros) * 100,
    rssMb: memory.rss / 1024 / 1024,
    heapMb: memory.heapUsed / 1024 / 1024,
    loopP50: toMs(perSecond.percentile(50)),
    loopP99: toMs(perSecond.percentile(99)),
    loopMax: toMs(perSecond.max),
    pool,
  });
  perSecond.reset();
  lastTime = now;
  lastCpu = cpu;
}

function writeMetrics() {
  fs.writeFileSync(
    path.join(dir, 'metrics.json'),
    JSON.stringify({
      samples,
      loopTotal: {
        p50: toMs(total.percentile(50)),
        p99: toMs(total.percentile(99)),
        max: toMs(total.max),
      },
    }),
  );
}

setInterval(() => {
  sample();
  if (fs.existsSync(path.join(dir, 'stop'))) {
    writeMetrics();
    process.exit(0);
  }
}, 1000);
