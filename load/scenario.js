import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:3100';
const VUS = Number(__ENV.VUS || 20);
const WARMUP_SECONDS = Number(__ENV.WARMUP_SECONDS || 15);
const DURATION_SECONDS = Number(__ENV.DURATION_SECONDS || 60);
const THINK_TIME = Number(__ENV.THINK_TIME || 1);

const PASSWORD = 'load-test-password';
const HEAVY_USERS = 10;
const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const SEARCH_WORDS = ['report', 'budget', 'meeting', 'invoice', 'design', 'release'];
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const BUDGETS_MS = { S1: 200, S2: 200, S3: 200, S4: 100, S5: 100, S6: 500 };

const PATTERN = [
  'S1',
  'S2',
  'S1',
  'S3',
  'S1',
  'S4',
  'S1',
  'S5',
  'S1',
  'S3',
  'S1',
  'S2',
  'S4',
  'S1',
  'S6',
  'S3',
  'S1',
  'S2',
  'S4',
  'S5',
];

const thresholds = {
  'http_req_failed{phase:measure}': ['rate<0.01'],
  'http_req_duration{phase:measure}': ['avg>=0'],
  'http_reqs{phase:measure}': ['count>=0'],
};
for (const [scenario, budget] of Object.entries(BUDGETS_MS)) {
  thresholds[`http_req_duration{phase:measure,scn:${scenario}}`] = [`p(95)<${budget}`];
}

export const options = {
  noCookiesReset: true,
  scenarios: {
    typical: {
      executor: 'constant-vus',
      vus: VUS,
      duration: `${WARMUP_SECONDS + DURATION_SECONDS}s`,
      gracefulStop: '10s',
    },
  },
  thresholds,
};

let loggedIn = false;
let iteration = 0;
const taskIds = [];

function userNumber() {
  if (__VU % 10 === 0) {
    return ((__VU / 10 - 1) % HEAVY_USERS) + 1;
  }
  return HEAVY_USERS + 1 + (__VU % 990);
}

function email() {
  return `load-user-${String(userNumber()).padStart(4, '0')}@example.test`;
}

function phase() {
  return exec.instance.currentTestRunDuration >= WARMUP_SECONDS * 1000 ? 'measure' : 'warmup';
}

function params(scn, name) {
  return { headers: JSON_HEADERS, tags: { scn, phase: phase(), name } };
}

function login(scn) {
  const body = JSON.stringify({ email: email(), password: PASSWORD });
  const res = http.post(`${BASE_URL}/auth/login`, body, params(scn, 'POST /auth/login'));
  check(res, { 'вхід 200': (r) => r.status === 200 });
}

function createTask(scn) {
  const body = JSON.stringify({
    title: `Load task ${__VU}-${iteration}`,
    description: 'created by load test',
    priority: PRIORITIES[iteration % PRIORITIES.length],
    deadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  const res = http.post(`${BASE_URL}/tasks`, body, params(scn, 'POST /tasks'));
  const created = check(res, { 'створення 201': (r) => r.status === 201 });
  if (created) {
    taskIds.push(res.json('id'));
    if (taskIds.length > 10) {
      taskIds.shift();
    }
  }
}

function get(scn, path, name) {
  const res = http.get(`${BASE_URL}${path}`, params(scn, name));
  check(res, { [`${scn} 200`]: (r) => r.status === 200 });
}

const steps = {
  S1: () => get('S1', '/tasks', 'GET /tasks'),
  S2: () => get('S2', '/tasks?status=todo&due_before=2026-06-30', 'GET /tasks?status&due_before'),
  S3: () => {
    const word = SEARCH_WORDS[iteration % SEARCH_WORDS.length];
    get('S3', `/tasks?q=${word}`, 'GET /tasks?q');
  },
  S4: () => createTask('S4'),
  S5: () => {
    const id = taskIds[iteration % taskIds.length];
    const body = JSON.stringify({ status: STATUSES[iteration % STATUSES.length] });
    const res = http.patch(
      `${BASE_URL}/tasks/${id}/status`,
      body,
      params('S5', 'PATCH /tasks/:id/status'),
    );
    check(res, { 'S5 200': (r) => r.status === 200 });
  },
  S6: () => login('S6'),
};

export default function () {
  if (!loggedIn) {
    login('init');
    createTask('init');
    loggedIn = true;
  }
  steps[PATTERN[(iteration + __VU) % PATTERN.length]]();
  iteration += 1;
  sleep(THINK_TIME);
}
