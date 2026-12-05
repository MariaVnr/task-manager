# AI Interaction - Реалізація CI/CD для Task Manager

## 1. План реалізації CI/CD

### Мета взаємодії

Скласти покроковий план CI/CD для Task Manager, узгоджений зі spec та ADR-0009, ADR-0010 і ADR-0011.

### Prompt

Склади покроковий план реалізації CI/CD для мого Task Manager на Node.js 24, Express і PostgreSQL.

Врахуй:

- GitHub Actions: форматування, lint, build, tests і перевірка комітів;
- Docker-образ у GHCR, staging на Render і деплой через Deploy Hook;
- ендпоінти `/health`, `/ready`, `/version`;
- міграції БД, включно з безпечним створенням індексів;
- захист `main` через PR і required checks;
- перевірку, що на staging розгорнуто образ із потрібним commit SHA;
- узгодженість зі `spec.md` та ADR-0009, ADR-0010 і ADR-0011.

Розбий роботу на невеликі етапи. Для кожного вкажи конкретні дії, файли, команди, перевірки та рекомендований Conventional Commit. Пояснюй важливі рішення й попереджай про ризики. Не вигадуй структуру репозиторію: якщо бракує інформації, спочатку попроси потрібні файли або дерево проєкту.

### AI Response

#### План виконання (з урахуванням твого spec і ADR-0009/0010/0011)

##### Етап 0. Підготовка

1. Заверши Завдання 3: PR #3 у Ready і merge (merge commit).
2. `git checkout main && git pull`, потім `git checkout -b feat/ci-cd`.
3. Правки в документах із мого огляду: `Status` і `Decision Drivers` в ADR-0009/10/11, merge commit замість squash у 10.2, прибрати `concurrency` або додати його в spec, виправити таблиці та картинки, `npm run format`.
4. Коміт: `docs: add CI/CD spec and ADR-0009..0011`. Коміт зі spec має бути **першим** у гілці.

##### Етап 1. Код застосунку (ендпойнти)

5. `GET /health` повертає 200 `{status:"ok"}`, БД не перевіряє.
6. `GET /ready` робить `SELECT 1`: 200 `{status:"ready"}` або 503.
7. `GET /version` повертає `{sha: process.env.GIT_SHA}`. Без змінної віддавай `"unknown"`.
8. Тести: unit/integration на всі три (включно з 503 при недоступній БД) і E2E на `/version`.
9. Коміт: `feat: add /health, /ready and /version endpoints`.

##### Етап 2. Міграції без простою

10. Розклади файли за типами:

    ```
    migrations/schema/001_init.sql
    migrations/data/
    migrations/indexes/
    ```

11. Скрипти в `package.json`: `migrate:schema`, `migrate:data`, `migrate:indexes`, `migrate:test` (для тестової БД) і `seed`.
12. Індекси: `CREATE INDEX CONCURRENTLY` без транзакції (`noTransaction`).
13. Seed лишається окремим скриптом (`npm run seed`), у міграції не входить.
14. Перевір локально з нуля: `make test` має пройти.
15. Коміт: `refactor(db): split migrations into schema, data and indexes`.

##### Етап 3. Docker

16. `Dockerfile`: multi-stage, `node:24-alpine`, тільки production-залежності, `ARG GIT_SHA` → `ENV GIT_SHA`.
17. `docker-entrypoint.sh`:
    - `migrate:schema`; помилка зупиняє старт (`set -e`);
    - `migrate:data`;
    - `migrate:indexes &` у фоні;
    - `exec node src/server.js`.
18. `.dockerignore` (node_modules, .env, reports, .git).
19. Скрипт `build` у `package.json` (перевірка, що застосунок завантажується).
20. Локальна перевірка:

    ```
    docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -t task-manager .
    docker run -p 3000:3000 -e DATABASE_URL=... task-manager
    curl localhost:3000/version
    ```

21. Коміт: `build: add Dockerfile and migrating entrypoint`.

##### Етап 4. commitlint

22. Встанови `@commitlint/cli` і `@commitlint/config-conventional`, додай `commitlint.config.js`.
23. Husky hook `commit-msg`: `npx commitlint --edit $1`.
24. Додай скрипт `format:check` (`prettier --check .`), якщо його ще немає.
25. Коміт: `chore: add commitlint with commit-msg hook`.

##### Етап 5. CI (`.github/workflows/ci.yml`)

26. Тригери: `pull_request` у main (типи `opened, synchronize, reopened, edited`).
27. П'ять окремих jobs:
    - `format`: `npm run format:check`;
    - `lint`: `npm run lint`;
    - `build`: `npm run build` та `docker build`;
    - `test`: service `postgres:17` із базою `taskmanager_test`, `TEST_DATABASE_URL`, `npm run migrate:test`, `npm test`;
    - `commits`: commitlint для комітів PR (`--from base.sha --to head.sha`) і для назви PR.
28. У кожному job: `actions/checkout`, `actions/setup-node` (Node 24, `cache: npm`), `npm ci`.
29. Коміт: `ci: add pull request workflow`.

##### Етап 6. CD (`.github/workflows/cd.yml`)

30. Тригер: `push` у main. Права: `packages: write`.
31. Кроки:
    1. вхід у GHCR через `GITHUB_TOKEN`;
    2. `docker build --build-arg GIT_SHA=${{ github.sha }}`;
    3. пуш з тегами `<sha>` і `staging`, отримати digest;
    4. `curl -X POST "$RENDER_DEPLOY_HOOK&imgURL=ghcr.io/...@sha256:..."`;
    5. цикл до 5 хвилин: `curl /version`, успіх лише при збігу SHA, інакше `exit 1`.
32. Секрети: у GitHub тільки `RENDER_DEPLOY_HOOK` (і URL стейджа як variable).
33. Коміт: `ci: add staging delivery workflow`.

##### Етап 7. Render (вручну, у веб-інтерфейсі)

34. Створи **Render Postgres** (free).
35. Зроби пакет GHCR публічним (Package settings → Change visibility).
36. Створи **Web Service → Existing Image**. Auto-Deploy вимкни.
37. Змінні середовища: `DATABASE_URL` (internal URL бази), `SESSION_SECRET`, `NODE_ENV=production`.
38. **Health Check Path = `/ready`**.
39. Скопіюй Deploy Hook URL у секрет GitHub `RENDER_DEPLOY_HOOK`.

##### Етап 8. Ruleset для main

40. GitHub → Settings → Rules → Rulesets → New branch ruleset (target: main):
    - Require a pull request;
    - Require status checks: `format`, `lint`, `build`, `test`, `commits` (+ up to date);
    - Block force pushes;
    - Bypass list порожній.
41. Скріншот налаштувань для доказів.
    Примітка: чекбокси статусів з'являться, лише коли workflow уже раз запускався, тому цей етап після першого PR із CI.

##### Етап 9. PR і перший деплой

42. Відкрий PR `feat/ci-cd` → main. Дочекайся 5 зелених jobs.
43. Після налаштування Ruleset зроби merge commit.
44. Спостерігай запуск CD. Перевір:

    ```
    curl https://<staging>/version
    git rev-parse HEAD
    ```

    SHA мають збігатися. Скріншот. Перший запит може зайняти до хвилини через засинання.

45. Перевір blue-green: зроби ще один деплой і поки він іде, ганяй `curl /health`, щоб не було помилок. Скріншот логів Render.

##### Етап 10. Аудит (докази)

46. П'ять гілок від main, у кожній одне порушення, і PR для кожної:
    - `audit/bad-format`: зайві пробіли;
    - `audit/lint-error`: `var x = 1;` без використання;
    - `audit/failing-test`: `assert.equal(1, 2)`;
    - `audit/bad-commit`: коміт `fixed stuff`;
    - `audit/broken-build`: синтаксична помилка або зламаний Dockerfile.
47. Для кожного PR: скріншот червоного job і кнопки Merge, що заблокована.
48. Окремо спробуй `git push origin main` напряму і зроби скріншот відмови.
49. Закрий PR без мерджа, видали гілки.
50. Зведи все в `docs/ci-audit.md`: таблиця «порушення → який job упав → скріншот».
    Для CD додай негативний кейс: наприклад, збірка зі зламаним `/ready` або невалідна міграція. CD має впасти, а стара версія лишитися живою.

##### Етап 11. Документація

51. README: розділ «CI/CD» (схема PR → CI → merge → CD → staging, URL стейджа, як перевірити `/version`, як запустити seed).
52. `DEFENSE.md` на одну сторінку **твоїми словами**: що реалізовано, чому ці перевірки, ключові рішення з посиланнями на ADR, докази (аудит, `/version`, sha).
53. AI-логи `ai/07-ci-cd.md` у форматі попередніх, My Feedback пиши сама.
54. Усі коміти, де допомагав AI, мають `Co-Authored-By`.

##### Етап 12. Здача

55. Репозиторій чистий, CI зелений, `/version` на стейджі збігається з main.
56. У Classroom: посилання на PR, URL стейджа, `DEFENSE.md` → «Здати».

##### Порядок і ризики

- Етапи 1–4 можна робити локально й комітити по одному, Етапи 5–6 після них.
- Ruleset (етап 8) налаштовується після першого запуску CI.
- Ризик: Deploy Hook із `imgURL` працює лише для сервісу типу Existing Image. Якщо створиш сервіс з репозиторію, схема зламається.
- Ризик: безкоштовна база Render живе 30 днів, тож не створюй її зарано.

### My Feedback

- Корисне: поділ роботи на 12 невеликих етапів, де для кожного є файли, команди та готовий Conventional Commit, і попередження про ризики (перший запуск CD буде частково червоним, пакет у GHCR спершу приватний).
- Погоджуюся: з порядком «спершу код (ендпойнти, міграції, Docker), потім CI, потім CD, а Ruleset і аудит після». За цим планом я й працювала.
- Змінила: Ruleset я налаштувала не до, а після першого запуску CI у PR, бо перевірки з'явилися у списку обов'язкових лише після запуску.
- Взяла до уваги: spec і ADR я додала наприкінці гілки, а не першими, тому в DEFENSE не стверджую, що специфікація була першою.

### Follow-up Prompt

як в коді мені реалізувати /health, /ready, /version вкажи дії, файли з якими ти працюєш, який код краще прописати і поясни його, об я могла розуміти

## 2. Ендпойнти /health, /ready, /version

### Мета взаємодії

Зрозуміти, навіщо потрібні три службові ендпойнти, і реалізувати їх у коді Task Manager.

### Prompt

як в коді мені реалізувати /health, /ready, /version вкажи дії, файли з якими ти працюєш, який код краще прописати і поясни його, об я могла розуміти

### AI Response

Розберу все по діях: який файл, який код і що в ньому відбувається. Код той самий, що в `step2-system-endpoints.patch`, тож якщо ти вже його застосувала, тут просто пояснення до нього.

#### Спершу: навіщо три різні ендпойнти

| Ендпойнт       | Питання, на яке відповідає                                              | Хто ним користується                            |
| -------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| `GET /health`  | «Процес живий і відповідає?»                                            | ти або моніторинг, для швидкої перевірки        |
| `GET /ready`   | «Можна давати цьому екземпляру трафік?» Тобто чи працює зв'язок з базою | Render (Health Check Path)                      |
| `GET /version` | «Який коміт зараз задеплоєно?»                                          | CD-workflow після деплою, а також ти на захисті |

`/health` і `/ready` розділені навмисно. Якщо база впала, процес сам по собі живий (`/health` = 200), але обслуговувати запити він не може (`/ready` = 503).

---

#### Дія 1. Створи `src/system/routes.js`

Це новий файл. Системні ендпойнти не належать ні до `auth`, ні до `tasks`, тому їм окрема папка.

```js
const express = require('express');

function createSystemRouter({ checkDatabase, version }) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/ready', async (req, res) => {
    await checkDatabase();
    res.json({ status: 'ready' });
  });

  router.get('/version', (req, res) => {
    res.json({ sha: version });
  });

  return router;
}

module.exports = { createSystemRouter };
```

**Пояснення:**

- **`createSystemRouter({ checkDatabase, version })` — фабрика**, як `createAuthModule` чи `createTasksModule` у твоєму проєкті. Вона не створює підключення до бази сама, а отримує готові залежності параметрами. Це той самий підхід, що вже описаний у spec 3.3 («постійні залежності передаються через фабрики»).
- **`checkDatabase` — функція, а не об'єкт бази.** Router не знає, як перевіряється база, він лише її викликає. Так виконуються два правила:
  - у роутах немає SQL (spec 3.2);
  - у тестах можна підставити функцію, яка навмисно «падає», і БД не потрібна.
- **`/health`** нічого не перевіряє і одразу відповідає `200 {"status":"ok"}`. Якщо процес зміг відповісти, значить він живий.
- **`/ready` — асинхронний.** `await checkDatabase()` чекає, поки база відповість:
  - база доступна → `200 {"status":"ready"}`;
  - база недоступна → `checkDatabase` кидає помилку `ServiceUnavailable`. Тобі не треба писати `try/catch`: у тебе **Express 5**, а він сам передає помилки з `async`-обробників у глобальний обробник. Той поверне `503` у твоєму стандартному форматі `{ error: { code: "DATABASE_UNAVAILABLE", ... } }`. У тебе навіть є тест, який це перевіряє: «помилка в async-обробнику теж потрапляє в глобальний обробник».
- **`/version`** просто віддає рядок, переданий при старті. Звідки цей рядок береться, видно в діях 2 і 4.

---

#### Дія 2. `src/config.js`: прочитати `GIT_SHA`

Додай один рядок в об'єкт, який повертає `loadConfig`:

```js
return {
  databaseUrl,
  port: Number(env.PORT) || 3000,
  cookieOptions: { secure: env.NODE_ENV === 'production' },
  version: env.GIT_SHA || 'unknown', // ← новий рядок
};
```

**Пояснення:**

- Уся конфігурація з `process.env` у тебе читається в одному місці, у `config.js`, тому SHA теж беремо тут.
- Змінну `GIT_SHA` пізніше задасть Docker-образ: CD збирає його з `--build-arg GIT_SHA=<sha коміта>`.
- Локально `GIT_SHA` немає, тож буде `'unknown'`. Застосунок не падає, а одразу видно, що це не задеплоєна версія.

---

#### Дія 3. `src/index.js`: підключити router

Зверху додай імпорт:

```js
const { createSystemRouter } = require('./system/routes');
```

Зміни `createApplication`:

```js
function createApplication({ db, cookieOptions, log, version = 'unknown' } = {}) {
  const authRepo = db ? createPgAuthRepository({ db }) : createMemoryAuthRepository();
  const tasksRepo = db ? createPgTasksRepository({ db }) : createMemoryTasksRepository();

  const auth = createAuthModule({ authRepo, cookieOptions });
  const tasks = createTasksModule({ tasksRepo, authenticate: auth.authenticate });

  const system = createSystemRouter({
    checkDatabase: db ? () => db.verify() : async () => {},
    version,
  });

  return createApp({
    log,
    routes: [
      { path: '/', router: system },
      { path: '/auth', router: auth.router },
      { path: '/tasks', router: tasks.router },
    ],
  });
}
```

**Пояснення:**

- **`index.js` — це твій Composition Root:** тут збираються всі модулі, тому і системний router підключаємо тут.
- **`version = 'unknown'`** — значення за замовчуванням. Тоді старі тести, які викликають `createApplication()` без `version`, не ламаються.
- **`checkDatabase: db ? () => db.verify() : async () => {}`:**

  - якщо застосунок запущено з базою (`db` є), перевірка викликає `db.verify()`. Ця функція вже є в `src/shared/db.js` і робить `SELECT now()`. Якщо з'єднання немає, вона кидає `ServiceUnavailable`, і саме тому `/ready` дає 503;
  - якщо бази немає (тести з memory-репозиторіями), перевірка — порожня функція, і `/ready` завжди 200.

  Новий SQL писати не довелося: ти використовуєш наявну перевірку, ту саму, що при старті сервера.

- **`{ path: '/', router: system }` стоїть першим у списку.** Так маршрути `/health`, `/ready` і `/version` реєструються до `/auth` і `/tasks` і не потребують сесії. Автентифікація в тебе підключається тільки всередині `tasks`, тож системних маршрутів вона не торкається.

---

#### Дія 4. `src/server.js`: передати версію

Знайди рядок створення застосунку і додай `version`:

```js
const app = createApplication({
  db,
  cookieOptions: config.cookieOptions,
  version: config.version, // ← нове
});
```

**Пояснення.** Повний шлях даних виглядає так:

```
Docker build --build-arg GIT_SHA → змінна оточення GIT_SHA → config.version
  → createApplication({ version }) → createSystemRouter({ version }) → GET /version
```

---

#### Дія 5. Тести: створи `tests/unit/system-routes.test.js`

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../../src/app');
const { createApplication } = require('../../src/index');
const { createLogger } = require('../../src/shared/logger');
const { createSystemRouter } = require('../../src/system/routes');
const { ServiceUnavailable } = require('../../src/shared/errors');
const { startServer } = require('../helpers/http-client');

const silent = createLogger(() => {});

function appWith({ checkDatabase = async () => {}, version = 'abc123' } = {}) {
  const router = createSystemRouter({ checkDatabase, version });
  return createApp({ routes: [{ path: '/', router }], log: silent });
}

test('GET /health повертає 200 і не перевіряє БД', async (t) => {
  let checked = false;
  const s = await startServer(
    appWith({
      checkDatabase: async () => {
        checked = true;
      },
    }),
  );
  t.after(s.close);

  const res = await fetch(`${s.base}/health`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.equal(checked, false);
});

test('GET /ready повертає 200, коли БД доступна', async (t) => {
  const s = await startServer(appWith());
  t.after(s.close);

  const res = await fetch(`${s.base}/ready`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ready' });
});

test('GET /ready повертає 503, коли БД недоступна', async (t) => {
  const s = await startServer(
    appWith({
      checkDatabase: async () => {
        throw new ServiceUnavailable();
      },
    }),
  );
  t.after(s.close);

  const res = await fetch(`${s.base}/ready`);
  const body = await res.json();

  assert.equal(res.status, 503);
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
});

test('GET /version повертає SHA, переданий під час складання застосунку', async (t) => {
  const sha = 'a'.repeat(40);
  const s = await startServer(createApplication({ log: silent, version: sha }));
  t.after(s.close);

  const res = await fetch(`${s.base}/version`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sha });
});

test('без GIT_SHA /version повертає unknown', async (t) => {
  const s = await startServer(createApplication({ log: silent }));
  t.after(s.close);

  const res = await fetch(`${s.base}/version`);

  assert.deepEqual(await res.json(), { sha: 'unknown' });
});
```

**Пояснення:**

- **`silent`** — логер, який нікуди не пише, щоб тести не засмічували вивід.
- **`appWith(...)`** — допоміжна функція: збирає застосунок тільки з системним router-ом і потрібною «фейковою» перевіркою БД. Реальна база не потрібна, тому це unit-тест.
- **`startServer`** — твій наявний helper з `tests/helpers/http-client.js`: піднімає справжній HTTP-сервер на випадковому порту.
- Що перевіряє кожен тест:
  1. **`/health`** відповідає 200 і **не** викликає перевірку БД. Через змінну `checked` видно, що функцію не викликали;
  2. **`/ready`** з доступною базою → 200;
  3. **`/ready`** з «впалою» базою: підставляємо функцію, яка кидає `ServiceUnavailable` → 503 з кодом `DATABASE_UNAVAILABLE`. Так ми перевіряємо саме те, на що спиратиметься Render;
  4. **`/version`** через справжній `createApplication`: перевіряє весь шлях з дії 3, від параметра до відповіді;
  5. **без версії** → `unknown`.
- Тести перевіряють **тіло відповіді**, а не лише статус. Це вимога з твого spec («Тести перевіряють результат, а не лише код статусу»).

---

#### Дія 6. Перевір і закоміть

```bash
git checkout main && git pull
git checkout -b feat/system-endpoints
# ...зміни з дій 1–5...

npm run format          # Prettier вирівняє код
make check              # формат, лінт, усі тести, збірка

npm start
# в іншому терміналі:
curl localhost:3000/health     # {"status":"ok"}
curl localhost:3000/ready      # {"status":"ready"}
curl localhost:3000/version    # {"sha":"unknown"}

make db-down
curl localhost:3000/ready      # 503 DATABASE_UNAVAILABLE
curl localhost:3000/health     # 200, процес живий
make db-up

git add src tests
git commit -m "feat: add health, ready and version endpoints"
git push -u origin feat/system-endpoints
```

Ручна перевірка з `make db-down` наочно показує різницю між `/health` і `/ready`. Її варто зробити хоча б раз, і це гарний матеріал для `DEFENSE.md`.

### My Feedback

- Корисне: таблиця «на яке питання відповідає ендпойнт» і пояснення, чому `/health` та `/ready` розділені: процес може бути живим, а база недоступною. Також ідея, що роутер отримує функцію `checkDatabase`, а не базу, тому в ньому немає SQL і його легко тестувати.
- Погоджуюся: з окремою папкою `src/system`, бо ці ендпойнти не належать ні до `auth`, ні до `tasks`.
- Змінила: у моєму коді параметр називається `gitSha`, SHA читає `loadConfig`, а тести лежать в `tests/integration/system.test.js` і перевіряють ще й 503 на справжній БД. У відповіді була версія з `tests/unit/system-routes.test.js`.
- Перевірила: `make check` пройшов, тестів стало 153.

### Follow-up Prompt

Допоможи мені реалізувати етап 4 - Dockerfile та `docker/entrypoint.sh` - у моєму Task Manager. Працюй покроково й пояснюй код зрозуміло для того, хто вперше це робить

## 3. Dockerfile та entrypoint

### Мета взаємодії

Зібрати Docker-образ Task Manager, який виконує міграції під час старту контейнера.

### Prompt

Допоможи мені реалізувати етап 4 - Dockerfile та `docker/entrypoint.sh` - у моєму Task Manager. Працюй покроково й пояснюй код зрозуміло для того, хто вперше це робить

### AI Response

**Етап 4. Dockerfile +** `docker/entrypoint.sh`
Мета цього етапу - підготувати Docker-образ Task Manager, який можна однаково використовувати на staging і production. Під час запуску контейнера спочатку виконуватимуться необхідні міграції бази даних, а потім запускатиметься сервер.

#### **1. Створюємо** `docker-entrypoint.sh`

Створи в корені проєкту файл `docker-entrypoint.sh`:

```

#!/bin/sh

# Зупиняємо скрипт, якщо будь-яка команда завершується з помилкою.
set -e

# Перевіряємо, чи задано адресу бази даних.
: "${DATABASE_URL:?DATABASE_URL is required}"

# 1. Спочатку застосовуємо зміни структури бази даних.
echo "migrate: schema"
node scripts/migrate.js schema

# 2. Потім виконуємо міграції даних.
echo "migrate: data"
node scripts/migrate.js data

# 3. Запускаємо міграції індексів у фоновому режимі.
echo "migrate: indexes (background)"
(node scripts/migrate.js indexes || echo "migrate: indexes failed" >&2) &

# 4. Запускаємо сервер.
exec node src/server.js
```

##### **Пояснення коду**

- `#!/bin/sh` — вказує операційній системі, що файл потрібно виконувати через оболонку `sh`.

- `set -e` — зупиняє скрипт, якщо команда завершується помилкою. Це важливо, щоб сервер не запустився після невдалої міграції структури або даних.

- `: "${DATABASE_URL:?...}"` — перевіряє наявність змінної середовища `DATABASE_URL`. Якщо її немає, скрипт завершується з помилкою.

- `node scripts/migrate.js schema` — застосовує міграції структури бази даних.

- `node scripts/migrate.js data` — виконує міграції, пов'язані з даними.

- `(...) &` — запускає міграції індексів у фоновому процесі. Символ `&` дозволяє скрипту не чекати завершення цієї команди й перейти до запуску сервера.

- `|| echo ...` — виводить повідомлення в лог, якщо фонова міграція завершилася помилкою.

- `exec node src/server.js` — запускає Node.js-сервер замість процесу shell. Завдяки `exec` сервер отримує сигнали зупинки безпосередньо від Docker або платформи розгортання.

**Важливо:** фонова міграція індексів не блокує запуск сервера, але це означає, що застосунок може почати обслуговувати запити до завершення створення індексів. Помилка фонової міграції також не зупинить сервер. Це компроміс, який потрібно усвідомлено зафіксувати в ADR.

#### **2. Створюємо** `Dockerfile`

У корені проєкту створи файл `Dockerfile`:

```

FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# Копіюємо маніфести залежностей.
COPY package.json package-lock.json ./

# Встановлюємо лише production-залежності.
RUN npm ci --omit=dev --ignore-scripts

# Копіюємо файли застосунку.
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY docker-entrypoint.sh ./

# Нормалізуємо закінчення рядків і надаємо право виконання.
RUN sed -i 's/\r$//' docker-entrypoint.sh && chmod +x docker-entrypoint.sh

# Передаємо SHA коміту в образ.
ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA

# Запускаємо застосунок від непривілейованого користувача.
USER node

EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
```

##### **Пояснення коду**

**Базовий образ і робоча директорія**

- `FROM node:24-slim` — використовує офіційний образ Node.js 24 на базі Debian. Варіант `slim` компактніший за повний образ.

- `ENV NODE_ENV=production` — встановлює режим production.

- `WORKDIR /app` — задає робочу директорію всередині контейнера.

**Встановлення залежностей**

- `COPY package.json package-lock.json ./` — копіює файли залежностей до контейнера.

- `RUN npm ci --omit=dev --ignore-scripts` — встановлює залежності з lock-файлу, пропускаючи `devDependencies`.

Чому використовується `--ignore-scripts`? У проєкті може бути скрипт `prepare`, який запускає Husky. Але Husky потрібен для розробки, а не для production-образу. Тому ми не запускаємо lifecycle-скрипти під час встановлення залежностей.

**Важливо:** `node-pg-migrate` потрібно перенести з `devDependencies` до `dependencies`, оскільки міграції виконуються безпосередньо в production-контейнері.

**Копіювання файлів**

- `COPY src ./src` — копіює серверну частину застосунку.

- `COPY migrations ./migrations` — копіює файли міграцій.

- `COPY scripts ./scripts` — копіює допоміжні скрипти.

- `COPY docker-entrypoint.sh ./` — копіює скрипт запуску контейнера.

**Підготовка entrypoint**

- `sed -i 's/\r$//' docker-entrypoint.sh` — прибирає Windows-закінчення рядків CRLF, які можуть завадити виконанню shell-скрипту в Linux.

- `chmod +x docker-entrypoint.sh` — надає файлу право на виконання.

**Передавання SHA коміту**

- `ARG GIT_SHA=unknown` — оголошує аргумент збірки Docker.

- `ENV GIT_SHA=$GIT_SHA` — зберігає його як змінну середовища контейнера.

Завдяки цьому endpoint `/version` зможе повертати SHA коміту, з якого було створено образ.

**Безпека та порт**

- `USER node` — запускає застосунок від непривілейованого користувача, а не від `root`.

- `EXPOSE 3000` — документує порт, який використовує сервер.

- `ENTRYPOINT` — задає команду, що виконуватиметься під час запуску контейнера.

#### **3. Створюємо** `.dockerignore`

У корені проєкту створи `.dockerignore`:

```

node_modules
.git
.github
.husky
.env
.env.*
coverage
reports
.stryker-tmp
tests
ai
adr
docs
standards
docker
*.md
Dockerfile
.dockerignore
```

Цей файл визначає, що Docker не повинен копіювати в контекст збірки.

Наприклад:

- `node_modules` — не копіюємо локальні залежності, оскільки вони встановлюються всередині образу.

- `.git` — не копіюємо історію Git.

- `.env` і `.env.*` — не допускаємо потрапляння локальних секретів до образу.

- `tests`, `coverage`, `.stryker-tmp` — не включаємо тестові файли й результати перевірок.

- `docs`, `adr`, `standards`, `ai` — не копіюємо документацію, яка не потрібна для запуску сервера.

#### **4. Перевіряємо Docker-образ**

Потрібен встановлений і запущений Docker Desktop

Відкрий PowerShell у корені проєкту.

Спочатку отримай SHA поточного коміту:

```
$sha = git rev-parse HEAD
```

Потім збери образ:

```
docker build --build-arg GIT_SHA=$sha -t task-manager:local .
```

Що відбувається:

- `docker build` — запускає збірку образу.

- `--build-arg GIT_SHA=$sha` — передає SHA коміту в Dockerfile.

- `-t task-manager:local` — задає образу ім'я та тег.

- `.` — використовує поточну директорію як контекст збірки.

Якщо збірка успішна, запускаємо контейнер:

```
docker run --rm -p 3000:3000 -e DATABASE_URL=postgres://taskmanager:taskmanager@host.docker.internal:5439/taskmanager_api task-manager:local
```

Тут:

- `--rm` — автоматично видаляє контейнер після зупинки.

- `-p 3000:3000` — відкриває порт контейнера на комп'ютері.

- `-e DATABASE_URL=...` — передає адресу тестової бази даних.

- `task-manager:local` — образ, який ми щойно зібрали.

В іншому вікні PowerShell виконай:

```
curl.exe localhost:3000/health
curl.exe localhost:3000/ready
curl.exe localhost:3000/version
$sha
```

Очікуваний результат:

- `/health` повертає HTTP 200.

- `/ready` повертає HTTP 200.

- `/version` повертає SHA, який збігається зі значенням `$sha`.

- У логах видно запуск міграцій і повідомлення про запуск сервера.

Після перевірки зупини контейнер через `Ctrl+C`.

**Якщо Docker Desktop у тебе недоступний**, як зараз, не потрібно вдавати, що збірка перевірена. Можна перевірити структуру Dockerfile, команди й shell-скрипт окремо, а фактичний `docker build` залишити для CI або іншого середовища з Docker-демоном.

#### **5. Комітимо зміни**

Після перевірки виконай:

```
git add Dockerfile docker-entrypoint.sh .dockerignore
git commit -m "build: add Dockerfile and migrating entrypoint" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

Перевір історію:

```
git log --oneline -4
```

У ній мають бути коміти попередніх етапів і новий коміт із Dockerfile та entrypoint.

### My Feedback

- Корисне: пояснення `set -e`, `exec`, перевірки `: "${DATABASE_URL:?...}"` і запуску міграції індексів у фоні. Також чому в `npm ci` потрібен `--ignore-scripts`: скрипт `prepare` запускає husky, якого немає серед production-залежностей.
- Погоджуюся: з `node:24-slim`, запуском від користувача `node` та передачею SHA через `ARG` і `ENV` наприкінці Dockerfile, щоб не ламати кеш шарів.
- Змінила: у промпті я написала `docker/entrypoint.sh`, а ШІ створив `docker-entrypoint.sh` у корені, і я залишила так. Після помилки `exec format error` довелося виправляти Dockerfile, бо файл мав невидимий BOM, а видалення CRLF було замало.
- Перевірила: контейнер запустився, `/health`, `/ready` і `/version` відповіли, а SHA збігся з `git rev-parse HEAD`.

### Follow-up Prompt

Поясни мені, як працюють commitlint, Conventional Commits і Git hook `commit-msg`. Яку проблему вирішує кожен із них? Як Git передає повідомлення коміту до hook, як commitlint його перевіряє та що відбувається при помилці?

## 4. Як працюють commitlint, Conventional Commits і hook commit-msg

### Мета взаємодії

Зрозуміти, як три частини (формат, hook і перевірка) працюють разом, перш ніж їх налаштовувати.

### Prompt

Поясни мені, як працюють commitlint, Conventional Commits і Git hook `commit-msg`. Яку проблему вирішує кожен із них? Як Git передає повідомлення коміту до hook, як commitlint його перевіряє та що відбувається, якщо повідомлення не відповідає правилам? Наведи приклади правильних і неправильних комітів для мого Task Manager.

### AI Response

Ці три речі працюють як ланцюжок:

- **Conventional Commits** — це _правило_, яким має бути повідомлення коміту;
- **commitlint** — _перевіряльник_, який читає повідомлення і звіряє його з правилом;
- **`commit-msg` hook** — _момент_, коли Git сам запускає перевіряльник, ще до того як коміт створено.

#### 1. Conventional Commits: яку проблему вирішує

Без домовленості історія виглядає так:

```
fix
update
changes in tasks
WIP
asdf
```

З такої історії не зрозуміло, що змінилося, чи це нова функція чи виправлення, і що варто згадати в описі релізу.

Conventional Commits задає єдиний формат:

```
<type>(<scope>): <опис>

[тіло: необов'язкове, що і чому змінилося]

[футер: необов'язковий, наприклад BREAKING CHANGE: або Refs: #12]
```

- **type** — тип зміни: `feat`, `fix`, `docs`, `test`, `refactor`, `build`, `ci`, `chore`, `perf`, `style`, `revert`;
- **scope** — необов'язкове уточнення, де саме зміна: `tasks`, `auth`, `db`, `api`;
- **опис** — коротко, що зроблено.

Що це дає:

- історію можна читати і фільтрувати: наприклад, `git log --oneline --grep "^fix"` покаже всі виправлення;
- з комітів можна автоматично генерувати changelog і номер версії: `feat` дає нову minor-версію, `fix` — patch, `BREAKING CHANGE` — major.

#### 2. Git hook `commit-msg`: коли запускається перевірка

**Git hook** — це скрипт, який Git сам запускає в певний момент. Під час `git commit` порядок такий:

```
git commit -m "..."
   │
   ├─ 1. pre-commit   ← у тебе: make check (формат, лінт, тести)
   │
   ├─ 2. Git записує текст повідомлення у файл .git/COMMIT_EDITMSG
   │
   ├─ 3. commit-msg   ← запускається з одним аргументом: ШЛЯХОМ до цього файлу
   │        код виходу 0  → продовжуємо
   │        код виходу ≠0 → коміт скасовано
   │
   └─ 4. коміт створюється
```

**Як Git передає повідомлення.** Hook отримує не сам текст, а **шлях до файлу** з текстом. Це перший аргумент скрипту, у shell він доступний як `$1`, і зазвичай це `.git/COMMIT_EDITMSG`. Так зроблено, бо повідомлення може бути багаторядковим, і hook навіть може його змінити.

**Husky** — інструмент, що зберігає hooks у репозиторії, у папці `.husky/`, щоб вони були в усіх, хто склонував проєкт. Скрипт `"prepare": "husky"` у твоєму `package.json` під час `npm install` налаштовує Git брати hooks саме звідти. У тебе вже є `.husky/pre-commit` і `.husky/pre-push`, а для перевірки комітів додається третій файл:

`.husky/commit-msg`

```sh
npx --no -- commitlint --edit "$1"
```

- `"$1"` — той самий шлях до файлу з повідомленням, який передав Git;
- `--edit "$1"` — каже commitlint прочитати повідомлення з цього файлу;
- `npx --no` — запустити commitlint з локальних `node_modules`, нічого не завантажуючи з інтернету.

#### 3. commitlint: як перевіряє

Конфіг `commitlint.config.js`:

```js
module.exports = { extends: ['@commitlint/config-conventional'] };
```

Що відбувається всередині:

1. **Розбір.** commitlint ділить повідомлення на частини: `type`, `scope`, `subject` (опис), `body`, `footer`.
2. **Перевірка правил.** Кожне правило має рівень: `0` — вимкнено, `1` — попередження, `2` — помилка. Основні правила `config-conventional`:

| Правило              | Що вимагає                                                     |
| -------------------- | -------------------------------------------------------------- |
| `type-empty`         | type обов'язковий                                              |
| `type-enum`          | type лише з дозволеного списку (`feat`, `fix`, `docs`…)        |
| `type-case`          | type малими літерами                                           |
| `subject-empty`      | після `:` має бути опис                                        |
| `subject-full-stop`  | опис без крапки в кінці                                        |
| `subject-case`       | опис не з великої літери в стилі `Add Search` або `ADD SEARCH` |
| `header-max-length`  | перший рядок не довший за 100 символів                         |
| `body-leading-blank` | між заголовком і тілом порожній рядок (попередження)           |

3. **Результат:**
   - є хоча б одна **помилка** → commitlint виводить список проблем і завершується з кодом `1` → Git **скасовує коміт**;
   - є лише **попередження** → їх видно, але коміт створюється.

Коміти злиття (`Merge branch ...`, `Merge pull request #3 ...`) commitlint за замовчуванням пропускає.

#### 4. Що бачиш, коли повідомлення неправильне

```
$ git commit -m "fixed stuff"

⧗   input: fixed stuff
✖   subject may not be empty [subject-empty]
✖   type may not be empty [type-empty]

✖   found 2 problems, 0 warnings
ⓘ   Get help: https://github.com/conventional-changelog/commitlint/#what-is-commitlint

husky - commit-msg script failed (code 1)
```

Коміт **не створено**, а зміни лишаються в staging, нічого не втрачено. Просто повтори з правильним повідомленням:

```bash
git commit -m "fix(tasks): return 404 for foreign task"
```

Нюанс саме твого проєкту: `pre-commit` запускає `make check` **до** `commit-msg`. Тобто тести проганяються, і лише потім відхиляється повідомлення. Тому формат краще перевіряти одразу, щоб не чекати тести двічі.

#### 5. Приклади для Task Manager

**✅ Правильні:**

```
feat(tasks): add search by description
fix(tasks): return 404 instead of 403 for foreign task
fix(auth): reject session cookie with invalid uuid format
test(tasks): cover deadline validation boundaries
refactor(db): move retry logic into query wrapper
docs: add CI/CD spec and ADR 0009-0011
build: add Dockerfile, entrypoint and split migrations
ci: add pull request checks
chore: update eslint to v10
perf(tasks): add index on tasks (user_id, deadline)
feat(api)!: rename due_before query parameter to deadline_before
```

Останній приклад зі знаком `!` позначає **несумісну зміну**: старі клієнти, що передають `due_before`, перестануть працювати. Те саме можна записати футером:

```
feat(api): rename due_before query parameter to deadline_before

BREAKING CHANGE: clients must send deadline_before instead of due_before.
```

**❌ Неправильні, і чому:**

| Повідомлення                       | Що не так                            |
| ---------------------------------- | ------------------------------------ |
| `fixed stuff`                      | немає type і двокрапки               |
| `update tasks`                     | `update` — не дозволений type        |
| `Feat: add search`                 | type з великої літери (`type-case`)  |
| `feat add search`                  | немає `:` після type                 |
| `feat:`                            | порожній опис (`subject-empty`)      |
| `fix: Return 404 For Foreign Task` | опис у Start Case (`subject-case`)   |
| `docs: update readme.`             | крапка в кінці (`subject-full-stop`) |
| `feature(tasks): add search`       | правильно `feat`, а не `feature`     |
| `wip`                              | немає type і опису                   |

#### 6. Чому одного hook недостатньо

Hook — локальний захист, і його можна обійти:

- `git commit --no-verify` пропускає і `pre-commit`, і `commit-msg`;
- коміт, зроблений у вебінтерфейсі GitHub, hooks не запускає;
- при squash-мерджі повідомлення коміту в `main` — це назва PR, яку локальний hook не бачить.

### My Feedback

- Корисне: ланцюжок «правило → місце запуску → перевірка»: Conventional Commits це правило, `commit-msg` це момент, коли Git запускає перевірку, а commitlint це сама перевірка. Також пояснення, що Git передає hook шлях до файлу з повідомленням (`$1`).
- Погоджуюся: з розділом «чому одного hook недостатньо». Hook можна обійти через `--no-verify`, тому commitlint є ще й у CI.
- Взяла до уваги: GitHub-коміти на зразок `Merge pull request #…` commitlint ігнорує, тож вони не ламають перевірку.

### Follow-up Prompt

Допоможи мені реалізувати commitlint і Git hook `commit-msg` у моєму Task Manager. Працюй покроково й пояснюй код зрозуміло для початківця, який уперше налаштовує ці інструменти.

## 5. Налаштування commitlint і hook commit-msg

### Мета взаємодії

Підключити commitlint до Git через Husky, щоб коміти з неправильним форматом не створювалися.

### Prompt

Допоможи мені реалізувати commitlint і Git hook `commit-msg` у моєму Task Manager. Працюй покроково й пояснюй код зрозуміло для початківця, який уперше налаштовує ці інструменти.

### AI Response

#### **Етап 5. Commitlint + Git hook** `commit-msg`

Мета цього етапу — налаштувати автоматичну перевірку повідомлень Git-комітів за стандартом **Conventional Commits**.

Завдяки цьому всі коміти в репозиторії матимуть єдиний формат, а Git не дозволятиме створювати коміти з повідомленнями, які не відповідають правилам.

##### **1. Встановлюємо commitlint**

Відкрий PowerShell у корені проєкту та виконай:

```
npm install -D @commitlint/cli @commitlint/config-conventional
```

###### **Пояснення**

Ми встановлюємо два пакети:

- `@commitlint/cli` — інструмент, який перевіряє повідомлення Git-комітів.

- `@commitlint/config-conventional` — готовий набір правил стандарту Conventional Commits.

Параметр `-D` означає, що пакети встановлюються як `devDependencies`, оскільки вони потрібні під час розробки, але не потрібні для запуску застосунку в production.

Після виконання команди npm автоматично оновить `package.json` і `package-lock.json`.

Перевір, чи з'явилися пакети:

```
npm ls @commitlint/cli @commitlint/config-conventional
```

Очікуваний результат — обидва пакети відображаються у списку встановлених залежностей.

##### **2. Створюємо конфігурацію** `commitlint.config.js`

У корені проєкту створи файл `commitlint.config.js`:

```

module.exports = {
  extends: ['@commitlint/config-conventional'],
};
```

###### **Пояснення коду**

- `module.exports` — експортує конфігурацію, щоб commitlint міг її прочитати.

- `extends` — вказує, що потрібно використовувати правила іншої конфігурації.

- `@commitlint/config-conventional` — підключає правила Conventional Commits.

Тобто ми не прописуємо всі правила вручну, а використовуємо готову конфігурацію.

Вона перевіряє структуру повідомлення коміту, зокрема тип коміту, заголовок та його формат.

##### **3. Створюємо Git hook** `commit-msg`

Тепер потрібно підключити commitlint до Git через Husky.

У папці `.husky` створи файл `commit-msg`:

```

npx --no -- commitlint --edit "$1"
```

###### **Пояснення коду**

Розберемо команду на частини:

- `npx` — запускає встановлений npm-пакет.

- `--no` — забороняє автоматичне завантаження пакета, якщо його немає локально.

- `commitlint` — запускає перевірку повідомлення коміту.

- `--edit "$1"` — передає commitlint шлях до тимчасового файлу з повідомленням коміту.

`$1` — перший аргумент, який Git передає hook. У цьому випадку це шлях до файлу з текстом майбутнього коміту.

Таким чином, коли ти виконуєш `git commit`, Git запускає hook `commit-msg`, а той передає повідомлення на перевірку commitlint.

Якщо повідомлення правильне — коміт створюється. Якщо ні — Git перериває створення коміту.

Важливо для Windows

Створи файл через VS Code і збережи його в кодуванні **UTF-8 без BOM**.

Не використовуй `Set-Content` або `echo` у Windows PowerShell 5.1 для створення цього файлу, оскільки вони можуть додати BOM. Це здатне спричинити помилку виконання hook.

Також переконайся, що файл має назву саме `commit-msg`, без розширення `.txt`.

##### **4. Розбираємо правила Conventional Commits**

Commitlint перевірятиме повідомлення за стандартом Conventional Commits.

Загальний формат:

```
тип(область): опис
```

Область необов'язкова, тому можна писати й без неї:

```
тип: опис
```

Основні типи, які використовуватимемо в Task Manager:

| Тип        | Призначення                         |
| ---------- | ----------------------------------- |
| `feat`     | Додавання нової функціональності    |
| `fix`      | Виправлення помилок                 |
| `docs`     | Зміни документації                  |
| `style`    | Зміни форматування без зміни логіки |
| `refactor` | Рефакторинг коду                    |
| `perf`     | Покращення продуктивності           |
| `test`     | Додавання або зміна тестів          |
| `build`    | Зміни збірки та залежностей         |
| `ci`       | Зміни CI/CD                         |
| `chore`    | Інші технічні зміни                 |
| `revert`   | Скасування попереднього коміту      |

За замовчуванням конфігурація Conventional Commits також перевіряє правила заголовка, зокрема непорожній опис і відсутність крапки в кінці. Якщо потрібні суворіші обмеження щодо малої літери, їх можна додатково налаштувати.

###### **Приклади повідомлень**

**Правильні повідомлення**

Прийняти

```
feat: add task creation
fix: correct login validation
build: add Dockerfile
ci: configure GitHub Actions
chore: add commitlint configuration
```

**Неправильні повідомлення**

Відхилити

```
fixed stuff
Add new feature
feat: Add Feature
feat(ci): add pipeline.
wip: something
```

##### **5. Перевіряємо роботу hook**

Тепер перевіримо, чи справді Git блокує неправильні повідомлення комітів.

Спочатку додай файли до індексу Git:

```
git add commitlint.config.js .husky/commit-msg package.json package-lock.json
```

###### **Перевірка неправильного повідомлення**

Виконай:

```
git commit -m "fixed stuff"
```

Очікуваний результат — commitlint виведе помилку, а Git не створить коміт.

У твоїй попередній перевірці команда завершилася з кодом `1`. Це означає, що hook правильно заблокував коміт.

Зроби скріншот результату — він стане доказом для аудиту.

###### **Перевірка правильного повідомлення**

Тепер виконай:

```
git commit -m "chore: add commitlint with commit-msg hook" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

Тут використовується два параметри `-m`:

- перший задає заголовок коміту;

- другий додає тіло коміту з інформацією про співавтора.

Між заголовком і тілом Git автоматично вставляє порожній рядок.

Очікуваний результат — hook пропускає повідомлення, а Git створює коміт.

**Зверни увагу:** перед `commit-msg` у тебе також запускається `pre-commit`, який виконує `npm run check`. Тому перед створенням коміту спочатку пройдуть перевірки форматування, лінтера, тестів і збірки, передбачені цією командою.

##### **6. Що потрібно знати про Merge-коміти**

GitHub може створювати merge-коміти з повідомленнями на зразок:

```
Merge pull request #15 from user/feat/example
```

Commitlint за замовчуванням ігнорує стандартні merge-коміти, тому такі повідомлення не повинні спричиняти помилки перевірки.

Це важливо, оскільки ми використовуємо PR для внесення змін у `main`, і GitHub може автоматично створювати merge-коміти під час злиття гілок.

##### **7. Комітимо зміни**

Після успішних перевірок переконайся, що всі потрібні файли додані:

```
git status
```

Потім створи коміт:

```
git add commitlint.config.js .husky/commit-msg package.json package-lock.json
git commit -m "chore: add commitlint with commit-msg hook" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

Перевір історію:

```
git log --oneline -4
```

У результаті має з'явитися новий коміт із налаштуванням commitlint.

### My Feedback

- Корисне: покрокова інструкція (пакети, `commitlint.config.js`, файл `.husky/commit-msg`) і попередження для Windows: файл hook треба зберігати як UTF-8 без BOM, а не створювати через `Set-Content`.
- Погоджуюся: з конфігом `@commitlint/config-conventional` без власних правил, цього достатньо для вимог завдання.
- Перевірила: коміт `chore: add commitlint with commit-msg hook` пройшов через hook.

### Follow-up Prompt

Допоможи мені реалізувати етап 6 - GitHub Actions CI для мого Task Manager. Працюй покроково й пояснюй усе зрозуміло для початківця, який уперше налаштовує CI.

## 6. GitHub Actions CI

### Мета взаємодії

Написати `ci.yml` з п'ятьма незалежними перевірками і зрозуміти кожен його рядок.

### Prompt

Допоможи мені реалізувати етап 6 - GitHub Actions CI для мого Task Manager. Працюй покроково й пояснюй усе зрозуміло для початківця, який уперше налаштовує CI.

### AI Response

#### **Етап 5. GitHub Actions — CI (**`.github/workflows/ci.yml`**)**

Мета цього етапу — налаштувати автоматичну перевірку Task Manager за допомогою GitHub Actions.

Тепер перевірки, які раніше запускалися локально, виконуватимуться автоматично на GitHub під час створення або оновлення Pull Request у гілку `main`.

Ми створимо один workflow із п'ятьма незалежними jobs: `format`, `lint`, `build`, `test` і `commits`.

##### **1. Створюємо** `.github/workflows/ci.yml`

Спочатку переконайся, що в корені проєкту є папка `.github/workflows`. Якщо її немає, створи її.

Усередині створи файл `ci.yml`:

```

name: CI

on:
  pull_request:
    branches: [main]
    # Зміна назви PR також запускає перевірку.
    types: [opened, synchronize, reopened, edited]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.event.pull_request.number }}
  cancel-in-progress: true

env:
  # Вимикаємо Husky hooks у CI.
  HUSKY: 0

jobs:
  format:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run format:check

  lint:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run lint

  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run build
      - name: Docker image builds
        run: docker build --build-arg GIT_SHA=${{ github.event.pull_request.head.sha }} -t task-manager:ci .

  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    services:
      postgres:
        image: postgres:17
        env:
          POSTGRES_USER: taskmanager
          POSTGRES_PASSWORD: taskmanager
          POSTGRES_DB: taskmanager_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U taskmanager -d taskmanager_test"
          --health-interval 2s
          --health-timeout 3s
          --health-retries 20
    env:
      TEST_DATABASE_URL: postgres://taskmanager:taskmanager@localhost:5432/taskmanager_test
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run migrate:test
      - run: npm test

  commits:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - name: Commit messages
        run: >-
          npx --no -- commitlint
          --from ${{ github.event.pull_request.base.sha }}
          --to ${{ github.event.pull_request.head.sha }}
          --verbose
      - name: Pull request title
        env:
          PR_TITLE: ${{ github.event.pull_request.title }}
        run: printf '%s\n' "$PR_TITLE" | npx --no -- commitlint --verbose
```

Тепер розберемо конфігурацію частинами, щоб ти розуміла, що саме відбуватиметься після створення Pull Request.

##### **2. Налаштовуємо запуск workflow**

```
name: CI

on:
  pull_request:
    branches: [main]
    types: [opened, synchronize, reopened, edited]
```

###### **Пояснення**

- `name: CI` — назва workflow, яку ти бачитимеш у GitHub Actions.

- `on` — визначає події, які запускають workflow.

- `pull_request` — означає, що перевірки запускатимуться під час роботи з Pull Request.

- `branches: [main]` — обмежує запуск PR, цільовою гілкою яких є `main`.

- `types` — перелік подій, на які реагує workflow:

  - `opened` — створили Pull Request;

  - `synchronize` — у гілку PR додали нові коміти;

  - `reopened` — закритий PR відкрили повторно;

  - `edited` — змінили назву або опис PR.

Остання подія важлива, оскільки в нас є окрема перевірка назви Pull Request через commitlint.

##### **3. Налаштовуємо дозволи та паралельні запуски**

```
permissions:
  contents: read

concurrency:
  group: ci-${{ github.event.pull_request.number }}
  cancel-in-progress: true

env:
  HUSKY: 0
```

###### **Пояснення**

`permissions`

Визначає права доступу workflow.

- `contents: read` — дозволяє GitHub Actions читати вміст репозиторію.

- Ми не надаємо зайвих дозволів на зміну файлів або створення релізів.

`concurrency`

Керує одночасними запусками CI для одного Pull Request.

- `group` — створює групу запусків за номером PR.

- `cancel-in-progress: true` — скасовує попередній незавершений запуск, якщо з'явився новий.

Наприклад, якщо ти відкрила PR, а потім внесла нові зміни, старий CI не потрібно завершувати повністю. GitHub скасує його та запустить перевірки для нової версії.

`env: HUSKY: 0`

Вимикає Git hooks Husky у середовищі CI.

Локально Husky потрібен для перевірок перед комітом, але в GitHub Actions ці перевірки запускаються окремими jobs. Тому повторний запуск локальних hooks під час `npm ci` не потрібен.

##### **4. Створюємо job** `format`

```
format:
  runs-on: ubuntu-latest
  timeout-minutes: 10
  steps:
    - uses: actions/checkout@v6
    - uses: actions/setup-node@v6
      with:
        node-version: 24
        cache: npm
    - run: npm ci
    - run: npm run format:check
```

###### **Пояснення**

Цей job перевіряє форматування коду.

- `runs-on: ubuntu-latest` — запускає перевірку на віртуальній машині Ubuntu.

- `timeout-minutes: 10` — обмежує тривалість job десятьма хвилинами.

- `actions/checkout@v6` — завантажує код репозиторію на runner.

- `actions/setup-node@v6` — встановлює потрібну версію Node.js.

- `node-version: 24` — використовує Node.js 24, як і в локальному проєкті.

- `cache: npm` — кешує npm-залежності, щоб прискорити наступні запуски.

- `npm ci` — встановлює залежності відповідно до `package-lock.json`.

- `npm run format:check` — перевіряє, чи відповідають файли правилам форматування.

Зверни увагу: `format:check` лише перевіряє форматування, а не виправляє його автоматично.

##### **5. Створюємо job** `lint`

```
lint:
  runs-on: ubuntu-latest
  timeout-minutes: 10
  steps:
    - uses: actions/checkout@v6
    - uses: actions/setup-node@v6
      with:
        node-version: 24
        cache: npm
    - run: npm ci
    - run: npm run lint
```

###### **Пояснення**

Цей job відповідає за статичний аналіз коду.

Його структура майже така сама, як у `format`:

1. Завантажує код репозиторію.

2. Встановлює Node.js 24.

3. Встановлює залежності.

4. Запускає ESLint через `npm run lint`.

Якщо лінтер знаходить помилки, job завершується невдало.

Навіщо окремий job? Щоб бачити результат перевірки форматування та статичного аналізу незалежно один від одного.

##### **6. Створюємо job** `build`

```
build:
  runs-on: ubuntu-latest
  timeout-minutes: 15
  steps:
    - uses: actions/checkout@v6
    - uses: actions/setup-node@v6
      with:
        node-version: 24
        cache: npm
    - run: npm ci
    - run: npm run build
    - name: Docker image builds
      run: docker build --build-arg GIT_SHA=${{ github.event.pull_request.head.sha }} -t task-manager:ci .
```

###### **Пояснення**

Цей job перевіряє, чи можна зібрати застосунок і створити його Docker-образ.

Спочатку виконується:

```
npm run build
```

Це запускає build-скрипт із `package.json`.

Потім виконується:

```
docker build --build-arg GIT_SHA=${{ github.event.pull_request.head.sha }} -t task-manager:ci .
```

Розберемо команду:

- `docker build` — збирає Docker-образ.

- `--build-arg GIT_SHA=...` — передає SHA коміту PR у Dockerfile.

- `${{ github.event.pull_request.head.sha }}` — GitHub Actions expression, яка повертає SHA останнього коміту гілки PR.

- `-t task-manager:ci` — задає образу назву й тег.

- `.` — використовує поточну директорію як контекст збірки.

У результаті ми перевіряємо не лише Node.js-збірку, а й те, чи справді Dockerfile може створити образ.

Важливо: цей job тільки збирає образ. Він не запускає контейнер і не розгортає застосунок на staging.

##### **7. Створюємо job** `test`

Це один із найважливіших jobs, оскільки він перевіряє роботу застосунку з реальною PostgreSQL.

```
test:
  runs-on: ubuntu-latest
  timeout-minutes: 15
  services:
    postgres:
      image: postgres:17
      env:
        POSTGRES_USER: taskmanager
        POSTGRES_PASSWORD: taskmanager
        POSTGRES_DB: taskmanager_test
      ports:
        - 5432:5432
      options: >-
        --health-cmd "pg_isready -U taskmanager -d taskmanager_test"
        --health-interval 2s
        --health-timeout 3s
        --health-retries 20
  env:
    TEST_DATABASE_URL: postgres://taskmanager:taskmanager@localhost:5432/taskmanager_test
```

###### **Пояснення**

**PostgreSQL service**

```
services:
  postgres:
    image: postgres:17
```

GitHub Actions запускає окремий контейнер PostgreSQL 17 для цього job.

Це тимчасова тестова база даних. Вона не має відношення до staging або production і знищується після завершення job.

**Облікові дані**

```
env:
  POSTGRES_USER: taskmanager
  POSTGRES_PASSWORD: taskmanager
  POSTGRES_DB: taskmanager_test
```

Ці змінні створюють користувача, пароль і базу даних для тестування.

Оскільки база використовується лише всередині тимчасового середовища CI, ці тестові значення не є production-секретами.

**Порт**

```
ports:
  - 5432:5432
```

Порт PostgreSQL усередині контейнера прив'язується до порту 5432 runner.

**Перевірка готовності БД**

```
options: >-
  --health-cmd "pg_isready -U taskmanager -d taskmanager_test"
  --health-interval 2s
  --health-timeout 3s
  --health-retries 20
```

Ці параметри змушують GitHub Actions перевіряти, чи готова PostgreSQL приймати підключення.

- `pg_isready` — перевіряє доступність сервера PostgreSQL.

- `--health-interval 2s` — інтервал між перевірками.

- `--health-timeout 3s` — час очікування однієї перевірки.

- `--health-retries 20` — кількість спроб.

**TEST****_****DATABASE****_****URL**

```
env:
  TEST_DATABASE_URL: postgres://taskmanager:taskmanager@localhost:5432/taskmanager_test
```

Це адреса тестової бази даних, яку використовуватимуть тести.

Зверни увагу на відмінність від локального середовища: локально ти використовуєш порт `5439`, а в CI — `5432`.

Саме тому перед налаштуванням workflow потрібно було перевірити, чи тести не використовують жорстко прописаний порт.

###### **Кроки виконання тестів**

```
steps:
  - uses: actions/checkout@v6
  - uses: actions/setup-node@v6
    with:
      node-version: 24
      cache: npm
  - run: npm ci
  - run: npm run migrate:test
  - run: npm test
```

Послідовність така:

1. Завантажується код репозиторію.

2. Встановлюється Node.js 24.

3. Встановлюються npm-залежності.

4. `npm run migrate:test` — застосовує міграції до тестової бази.

5. `npm test` — запускає автоматизовані тести.

Чому міграції виконуються перед тестами? Тому що тести повинні працювати з підготовленою структурою бази даних, а не з порожньою PostgreSQL.

##### **8. Створюємо job** `commits`

```
commits:
  runs-on: ubuntu-latest
  timeout-minutes: 10
  steps:
    - uses: actions/checkout@v6
      with:
        fetch-depth: 0
    - uses: actions/setup-node@v6
      with:
        node-version: 24
        cache: npm
    - run: npm ci
    - name: Commit messages
      run: >-
        npx --no -- commitlint
        --from ${{ github.event.pull_request.base.sha }}
        --to ${{ github.event.pull_request.head.sha }}
        --verbose
    - name: Pull request title
      env:
        PR_TITLE: ${{ github.event.pull_request.title }}
      run: printf '%s\n' "$PR_TITLE" | npx --no -- commitlint --verbose
```

###### **Пояснення**

Цей job перевіряє, чи відповідають повідомлення комітів і назва Pull Request стандарту Conventional Commits.

**Завантаження повної історії**

```
with:
  fetch-depth: 0
```

За замовчуванням `actions/checkout` завантажує обмежену історію Git.

Але для перевірки всіх комітів PR нам потрібні базовий і кінцевий коміти, а також доступна історія між ними.

`fetch-depth: 0` завантажує повну історію.

**Перевірка повідомлень комітів**

```
npx --no -- commitlint \
  --from ... \
  --to ... \
  --verbose
```

- `--from` — SHA базового коміту цільової гілки.

- `--to` — SHA останнього коміту гілки PR.

- `--verbose` — виводить детальні результати перевірки.

Commitlint перевіряє повідомлення комітів у зазначеному діапазоні.

**Перевірка назви Pull Request**

```
env:
  PR_TITLE: ${{ github.event.pull_request.title }}
run: printf '%s\n' "$PR_TITLE" | npx --no -- commitlint --verbose
```

Тут назва PR передається через змінну середовища `PR_TITLE`.

Це безпечніше, ніж безпосередньо вставляти текст назви PR у shell-команду.

Команда `printf` передає назву commitlint через стандартний ввід, після чого commitlint перевіряє її за тими самими правилами Conventional Commits.

Наприклад:

- `ci: add CI/CD pipeline` — правильна назва.

- `Feat/ci cd` — неправильна назва.

Таким чином, ми контролюємо не тільки повідомлення комітів, а й назви Pull Request.

##### **9. Перевіряємо конфігурацію локально**

Перед відправленням змін на GitHub потрібно переконатися, що YAML-файл не містить синтаксичних помилок.

###### **Перевірка через actionlint**

Якщо `actionlint` уже встановлений, виконай:

```
actionlint .github/workflows/ci.yml
```

Очікуваний результат — команда завершується без повідомлень про помилки.

`actionlint` перевіряє синтаксис і структуру GitHub Actions workflow.

###### **Перевірка форматування**

```
npx prettier --check .github/workflows/ci.yml
```

Очікуваний результат — Prettier повідомляє, що файл відповідає правилам форматування.

###### **Перевірка команд commitlint**

Переконайся, що перевірка повідомлень комітів працює з реальною історією Git, а перевірка назви PR відхиляє неправильний формат.

Наприклад, для перевірки назви PR:

```
"Feat/ci cd" | npx --no -- commitlint --verbose
```

Команда повинна завершитися з помилкою.

А правильна назва:

```
"ci: add CI/CD pipeline" | npx --no -- commitlint --verbose
```

має пройти перевірку.

**Важливо:** локальні перевірки не запускають повноцінно всі jobs GitHub Actions. Остаточну перевірку виконання workflow зробимо вже на GitHub.

##### **10. Створюємо коміт і відправляємо гілку**

Після перевірок додай файл до Git:

```
git add .github/workflows/ci.yml
```

Створи коміт:

```
git commit -m "ci: add pull request workflow" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

Потім відправ гілку на GitHub:

```
git push -u origin feat/ci-cd
```

Тут:

- `git push` — відправляє коміти на GitHub.

- `-u origin` — встановлює віддалену гілку як upstream.

- `feat/ci-cd` — назва твоєї робочої гілки.

##### **11. Перевіряємо CI на GitHub**

Після push потрібно відкрити Pull Request із гілки `feat/ci-cd` у `main`.

Назва PR має відповідати Conventional Commits:

```
ci: add CI/CD pipeline
```

Для першої перевірки можна створити PR як Draft, щоб не зливати зміни в `main` до завершення тестування.

На GitHub відкрий вкладку **Checks**

Там мають відображатися п'ять jobs:

| Job       | Що перевіряє                       |
| --------- | ---------------------------------- |
| `format`  | Форматування                       |
| `lint`    | Статичний аналіз                   |
| `build`   | Збірку застосунку та Docker-образу |
| `test`    | Тести з PostgreSQL 17              |
| `commits` | Повідомлення комітів і назву PR    |

Очікуваний результат

Усі п'ять jobs мають завершитися успішно.

Якщо якийсь job завершився помилкою, відкрий його та переглянь лог. Саме там буде команда, яка не пройшла, і повідомлення про причину.

Зроби скріншот загального результату Checks — він знадобиться для аудиту та захисту.

### My Feedback

- Корисне: розбір кожного job окремо (`format`, `lint`, `build`, `test`, `commits`), пояснення service container `postgres:17` для job `test` і перевірка `ci.yml` через `actionlint` ще до пушу.
- Погоджуюся: з п'ятьма окремими jobs, назви яких збігаються зі spec і потім потрапили в Ruleset.
- Взяла до уваги: у заголовку відповіді ШІ написав «Етап 5» замість 6, нумерація в його відповідях збилася. Тому орієнтуюся на свій план, а не на цифри з заголовків.
- Перевірила: у PR #4 усі п'ять перевірок пройшли зеленим.

### Follow-up Prompt

поясни, як GitHub Actions збирає Docker-образ і перевіряє commitlint.

## 7. Збірка Docker-образу і перевірка commitlint у GitHub Actions

### Мета взаємодії

З'ясувати, що саме відбувається на runner-і, коли CI збирає образ і перевіряє коміти.

### Prompt

поясни, як GitHub Actions збирає Docker-образ і перевіряє commitlint.

### AI Response

Обидві речі працюють за однією схемою: GitHub запускає команду на чистій машині, а результат визначає **код виходу**. `0` означає успіх, будь-яке інше число означає, що крок і весь job червоні.

#### 1. Як збирається Docker-образ

Образ збирається у двох місцях, і мета в них різна.

**У CI (job `build`): лише перевірка, що образ збирається.**

```yaml
- run: docker build --build-arg GIT_SHA=${{ github.event.pull_request.head.sha }} -t task-manager:ci .
```

Docker уже встановлений на runner-і `ubuntu-latest`. Команда читає твій `Dockerfile` і виконує його кроки по черзі (`npm ci --omit=dev`, копіювання `src`, `migrations`, `scripts`, запис `GIT_SHA` у `ENV`). Якщо будь-який крок падає (наприклад, зламаний `Dockerfile` або відсутній файл), `docker build` повертає ненульовий код, і job `build` червоний. Образ нікуди не публікується і зникає разом із runner-ом.

**У CD (`cd.yml`): справжня збірка й публікація.**

1. **Вхід у GHCR.** `GITHUB_TOKEN` це тимчасовий ключ, який GitHub видає кожному запуску. Його достатньо, бо в workflow є `permissions: packages: write`.
2. **Збірка з двома тегами.** `-t ...:<sha>` і `-t ...:staging`. SHA коміту (`GITHUB_SHA`) передається як `--build-arg GIT_SHA`, тому `/version` потім повертає саме його.
3. **`docker push` обох тегів.** Образ потрапляє в реєстр `ghcr.io`.
4. **Digest.** `docker inspect ... RepoDigests` дає адресу виду `ghcr.io/mariavnr/task-manager@sha256:...`. Digest це відбиток вмісту образу. Тег можна перезаписати, а digest ні, тому Render отримує саме цей образ.
5. **Далі** цей digest іде в deploy hook, і Render сам його завантажує.

#### 2. Як перевіряється commitlint

Job `commits` перевіряє два різні об'єкти.

**Крок 1: коміти PR.**

```yaml
- uses: actions/checkout@v6
  with:
    fetch-depth: 0
- run: npx --no -- commitlint --from <base.sha> --to <head.sha> --verbose
```

- `fetch-depth: 0` завантажує **всю історію**. За замовчуванням `checkout` бере лише один коміт, і commitlint не мав би що перевіряти.
- `base.sha` це кінчик `main`, `head.sha` це останній коміт твоєї гілки. Діапазон між ними і є «коміти цього PR».
- Для кожного повідомлення commitlint застосовує правила з `commitlint.config.js` (`@commitlint/config-conventional`): тип з переліку, тема з малої літери, без крапки в кінці.
- Якщо знайдено хоч одну помилку, команда повертає код `1`, і job червоний. Merge-коміти (`Merge pull request…`) пакет пропускає сам.

**Крок 2: назва PR.**

```yaml
env:
  PR_TITLE: ${{ github.event.pull_request.title }}
run: printf '%s\n' "$PR_TITLE" | npx --no -- commitlint --verbose
```

Назва береться з події `pull_request` і передається в commitlint через stdin. Її записано в змінну середовища, а не вставлено прямо в команду. Інакше хтось міг би дати PR назву з shell-командою, і вона виконалась би на runner-і.

Через тип `edited` в `on.pull_request.types` перейменування PR перезапускає цю перевірку.

#### Чому в обох випадках CI блокує merge

Сам по собі червоний job лише інформує. Блокує Ruleset, у якому `build` і `commits` стоять серед п'яти обов'язкових перевірок: поки хоч одна не `success`, кнопка Merge сіра.

### My Feedback

- Корисне: різниця між `docker build` у CI (перевіряє лише те, що образ збирається) і в CD (збірка, два теги, push, digest). Також чому в job `commits` потрібен `fetch-depth: 0` і чому назву PR передають через змінну середовища.
- Погоджуюся: з тим, що перевіряються і діапазон комітів PR, і назва PR.
- Взяла до уваги: сам по собі червоний job нічого не блокує, мердж блокує Ruleset з обов'язковими перевірками.

### Follow-up Prompt

Поясни мені, як працює GitHub Container Registry (GHCR) і допоможи налаштувати публікацію Docker-образу мого Task Manager. Покажи, як GitHub Actions авторизується через `GITHUB_TOKEN`, що означає `packages: write`, як формується назва образу `ghcr.io/mariavnr/task-manager`, навіщо потрібні два теги — commit SHA та `staging`, і як зробити пакет публічним.

## 8. GitHub Container Registry і публікація образу

### Мета взаємодії

Зрозуміти, як працює GHCR, і налаштувати публікацію образу Task Manager з GitHub Actions.

### Prompt

Поясни мені, як працює GitHub Container Registry (GHCR) і допоможи налаштувати публікацію Docker-образу мого Task Manager. Покажи, як GitHub Actions авторизується через `GITHUB_TOKEN`, що означає `packages: write`, як формується назва образу `ghcr.io/mariavnr/task-manager`, навіщо потрібні два теги - commit SHA та `staging`, і як зробити пакет публічним. Пояснюй кожну команду й налаштування, а також різницю між Docker-образом, контейнером і тегом.

### AI Response

#### GHCR і публікація образу Task Manager

##### 1. Образ, контейнер, тег

- **Образ (image)** це готовий «знімок» файлової системи й команди запуску: Node.js, твій код, `node_modules`, entrypoint. Він лише лежить і не виконується. Збирається командою `docker build` за `Dockerfile`.
- **Контейнер (container)** це запущений екземпляр образу. З одного образу можна запустити багато контейнерів. Саме це робить `docker run` у тебе локально і Render на стейджі.
- **Тег (tag)** це мітка-назва версії образу після двокрапки: `task-manager:staging`. Тег лише вказівник на конкретний вміст і може пізніше вказувати на інший образ.
- **Digest** (`sha256:...`) це відбиток вмісту образу. Він незмінний, тому на відміну від тега точно визначає образ.

Аналогія: образ це рецепт із заготовленим тістом, контейнер це випечений пиріг, тег це наклейка «свіжа партія», digest це номер партії, який не можна перепризначити.

##### 2. Що таке GHCR і як формується назва

**GHCR (GitHub Container Registry)** це склад образів на GitHub за адресою `ghcr.io`. Образи зберігаються під акаунтом або організацією.

Назва складається з частин:

```
ghcr.io / mariavnr / task-manager : staging
 реєстр    власник     образ        тег
```

- Власник і ім'я мають бути **малими літерами**, а твій акаунт `MariaVnr` має велику. Тому в `cd.yml` стоїть `${GITHUB_REPOSITORY,,}`: `GITHUB_REPOSITORY` це `MariaVnr/task-manager`, а `,,` у bash перетворює рядок на малі літери.
- Назва образу формально може бути будь-якою, ми беремо назву репозиторію, щоб було зрозуміло, чий це образ.

##### 3. Авторизація через `GITHUB_TOKEN`

Щоб запушити образ, треба довести реєстру, хто ти. У документації GitHub це робиться командою `docker login ghcr.io -u USERNAME --password-stdin`, куди токен передають через pipe: `echo $CR_PAT | docker login ghcr.io -u USERNAME --password-stdin`. Для workflow документація каже, що `GITHUB_TOKEN` можна використати, щоб публікувати пакети, пов'язані з репозиторієм workflow. [github](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)[github](https://docs.github.com/en/enterprise-server@3.9/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

У твоєму `cd.yml`:

```yaml
- name: Log in to GHCR
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  run: echo "$GITHUB_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
```

- `secrets.GITHUB_TOKEN` це **тимчасовий** ключ. GitHub сам створює його на початку кожного запуску й анулює після завершення. Створювати чи зберігати його вручну не треба.
- `-u "$GITHUB_ACTOR"` це ім'я користувача, який запустив workflow (ти).
- `--password-stdin` бере пароль зі стандартного входу, тому токен не потрапляє в рядок команди та історію. У логах GitHub замінює його на `***`.
- Токен не зашитий у образ чи код: він існує лише в пам'яті цього job.

##### 4. Що означає `packages: write`

```yaml
permissions:
  contents: read
  packages: write
```

`permissions` обмежує, що саме може робити `GITHUB_TOKEN` у цьому workflow. Це принцип найменших прав:

- `contents: read` дозволяє `actions/checkout` читати код;
- `packages: write` дозволяє публікувати пакети (пушити образи) в GHCR.

Все інше (редагувати issues, PR, інші ресурси) токену заборонено. Без `packages: write` `docker push` завершиться помилкою на кшталт `denied: permission_denied`.

##### 5. Що робить кожна команда збірки

```bash
IMAGE="ghcr.io/${GITHUB_REPOSITORY,,}"
docker build --build-arg GIT_SHA="$GITHUB_SHA" -t "$IMAGE:$GITHUB_SHA" -t "$IMAGE:staging" .
docker push "$IMAGE:$GITHUB_SHA"
docker push "$IMAGE:staging"
echo "ref=$(docker inspect --format '{{index .RepoDigests 0}}' "$IMAGE:$GITHUB_SHA")" >> "$GITHUB_OUTPUT"
```

- `docker build ... .` збирає образ за `Dockerfile` з поточної папки (`.`).
- `--build-arg GIT_SHA=...` передає SHA коміту в `ARG GIT_SHA` у Dockerfile. Звідти він потрапляє в `ENV`, і `/version` його повертає.
- Два `-t` дають **одному** образу **дві назви**. Збирається все один раз.
- `docker push` відправляє образ у GHCR. Шари, що вже є, повторно не вантажаться, тому другий `push` майже миттєвий.
- `docker inspect ... RepoDigests` читає digest, який реєстр присвоїв після push.
- `>> "$GITHUB_OUTPUT"` записує значення як вихід кроку, і наступний крок бере його як `steps.image.outputs.ref`.

##### 6. Навіщо два теги

| Тег            | Що означає                                  | Навіщо                                                                                             |
| -------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `<sha коміту>` | кожен коміт має свій тег                    | точно відомо, з якого коду зібрано образ; можна повернутися до будь-якої версії                    |
| `staging`      | рухомий вказівник «те, що зараз на стейджі» | у Render вказано `ghcr.io/mariavnr/task-manager:staging`, тож не треба міняти налаштування сервісу |

Тег `staging` перезаписується при кожному деплої. Тому сам деплой іде за **digest**, а не за тегом: Render отримує саме той образ, який зібрав цей запуск.

##### 7. Як зв'язати пакет з репозиторієм (рекомендую додати)

Документація радить додати до Dockerfile мітку `org.opencontainers.image.source`, щоб підключити репозиторій і забезпечити в workflow потрібні права для `GITHUB_TOKEN`. Додай другим рядком у `Dockerfile`, після `FROM`: [github](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

```dockerfile
FROM node:24-slim

LABEL org.opencontainers.image.source="https://github.com/MariaVnr/task-manager"
```

Тоді пакет з'явиться на сторінці репозиторію, а токен workflow матиме права на пуш наступних версій.

##### 8. Як зробити пакет публічним

За замовчуванням пакет закритий: коли ви вперше публікуєте пакет, видимість за замовчуванням приватна. Render без облікових даних не зможе завантажити приватний образ, тому пакет треба відкрити (це можна зробити лише після першого запуску CD, коли пакет вже існує): [github](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

1. GitHub → твоя аватарка → **Your profile** → вкладка **Packages**.
2. Відкрий пакет `task-manager`.
3. Праворуч **Package settings**.
4. Прокрути донизу до **Danger Zone** → **Change visibility** → **Public**.
5. Введи назву пакета для підтвердження.

Публічний пакет може завантажити будь-хто, тому в образі не має бути секретів. У нас вони приходять через змінні середовища Render, а `.env` виключений через `.dockerignore`.

##### 9. Як перевірити

Після першого успішного кроку «Build and publish image» і зміни видимості:

```powershell
docker logout ghcr.io
docker pull ghcr.io/mariavnr/task-manager:staging
docker image ls ghcr.io/mariavnr/task-manager
```

`docker logout` потрібен, щоб перевірити саме анонімне завантаження, як це зробить Render. Якщо `pull` вдався без входу, пакет справді публічний. На сторінці пакета в GitHub мають бути обидва теги: SHA коміту і `staging`.

### My Feedback

- Корисне: різниця між образом, контейнером, тегом і digest (аналогія з пирогом), пояснення `GITHUB_TOKEN` як тимчасового ключа і `packages: write` як мінімально потрібного права.
- Погоджуюся: з двома тегами. Тег із SHA дає точну відповідність коміту, а `staging` це рухомий вказівник для Render, при цьому сам деплой іде за digest.
- Взяла до уваги: перша публікація пакета приватна, тому його треба зробити публічним після першого запуску CD, інакше Render не зможе завантажити образ.
- Планую: додати в Dockerfile `LABEL org.opencontainers.image.source`, щоб пов'язати пакет із репозиторієм.

### Follow-up Prompt

Як створити staging на Render і підключити його до CD-workflow, щоб після merge образ із GHCR розгортався автоматично?
