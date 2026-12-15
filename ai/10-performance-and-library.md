# AI Interaction - Продуктивність і винесення модуля в бібліотеку

## 1. Навантажувальне тестування k6: аналіз і структура файлів

### Мета взаємодії

Зрозуміти, які маршрути та формати запитів реально є в Task Manager, і домовитися про структуру файлів навантажувального тесту до будь-яких змін коду.

### Prompt

Допоможи реалізувати навантажувальне тестування мого Task Manager за допомогою k6.  
Перед реалізацією поясни структуру файлів і призначення кожного з них. Не змінюй бізнес-логіку застосунку заради тесту. Використовуй лише фактичні маршрути та формати запитів із мого коду.

### AI Response

Нічого не змінюю в застосунку: це лише розбір структури. Усе нижче зверено з кодом `main`.

#### Що я перевірила в коді

| Що            | Факт з коду                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Реєстрація    | `POST /auth/register`, тіло `{ "email", "password" }` (пароль від 8 символів), відповідь 201 `{ id, email }`                                                                       |
| Вхід          | `POST /auth/login`, те саме тіло, відповідь 200 і cookie `sid` (`httpOnly`, `secure` лише при `NODE_ENV=production`)                                                               |
| Захист        | усі `/tasks/*` вимагають cookie `sid`, інакше 401                                                                                                                                  |
| Створення     | `POST /tasks`, тіло `{ title, description?, priority?, deadline? }`, відповідь 201. `priority` це `low`, `medium` або `high`. `deadline` має бути датою ISO 8601 **не в минулому** |
| Список        | `GET /tasks` з необов'язковими `q`, `status`, `priority`, `due_before` (дата ISO 8601), відповідь 200 з масивом                                                                    |
| Одне завдання | `GET /tasks/:id`                                                                                                                                                                   |
| Зміна статусу | `PATCH /tasks/:id/status`, тіло `{ "status": "todo" \| "in_progress" \| "done" }`                                                                                                  |
| Службові      | `GET /health`, `/ready` (робить `SELECT 1`), `/version` (повертає `{ sha }`)                                                                                                       |
| Запуск        | порт 3000, змінна `DATABASE_URL`, `GIT_SHA` для `/version`                                                                                                                         |
| База          | Docker Postgres 17, порт `127.0.0.1:5439`, користувач `taskmanager`, база `taskmanager_api`                                                                                        |

Про код, який впливає на тест (це спостереження, а не висновок про вузьке місце):

- `GET /tasks` не має `LIMIT`, тож для користувача з багатьма завданнями поверне їх усі.
- Пошук `q` іде через `title ILIKE '%…%'`.
- Паролі хешує argon2id, тому реєстрація й вхід потребують CPU.
- Дедлайн у минулому дає 400. Тому в сценарії дедлайн треба вираховувати відносно поточного часу.

#### Структура файлів

```
load/
  k6/
    script.js          сценарії S1–S6, пороги, вхід
  seed.js              наповнення окремої бази для навантаження
scripts/
  load.js              запуск: сервер → k6 (кілька разів) → звіт
reports/
  load/
    <дата>-<sha>/      сирі результати k6 і summary.md
Makefile               нові цілі: seed-load, load, load-smoke
spec.md                новий розділ: сценарії, дані, бюджети
adr/0012-load-testing-tool.md   чому k6
ai/09-….md             журнал взаємодії з AI
```

| Файл                         | Призначення                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load/k6/script.js`          | Єдиний сценарій k6, який виконується у власному рантаймі k6, а не в Node. Кожен віртуальний користувач входить один раз під своїм обліковим записом, а k6 сам веде його cookie. Далі він виконує запити за частками: список, фільтри, пошук, створення, зміна статусу. Тут же задаються прогрів, тривалість і пороги p95.                                                                                                                                                   |
| `load/seed.js`               | Створює окрему базу `taskmanager_load` (не ту, на якій працюють розробка й тести) і заповнює її через звичайні міграції та прямі `INSERT`. Користувачі отримують один і той самий хеш пароля, який рахується один раз, щоб seed не тривав годинами. Частина користувачів «важка», з тисячами завдань, бо поведінка списку залежить від обсягу даних. Seed детермінований, тобто однаковий за кожного запуску, а контрольна сума даних дозволяє перевірити, що дані ті самі. |
| `scripts/load.js`            | Оркестратор. Запускає застосунок як звичайний `node` проти бази `taskmanager_load` і чекає `/ready`. Читає `/version` і записує SHA в звіт. Запускає k6 у Docker із зафіксованою версією образу кілька разів підряд (повтори потрібні для розкиду). Збирає результати й пише `summary.md` з p50/p95/p99, RPS і часткою помилок.                                                                                                                                             |
| `reports/load/<дата>-<sha>/` | Сирий JSON кожного прогону й підсумок. Назва містить SHA коміту, тому «до» і «після» можна порівняти. Базовий прогін після запису не змінюють.                                                                                                                                                                                                                                                                                                                              |
| `Makefile`                   | Три цілі: `make seed-load` (наповнити базу), `make load` (повний прогін із повторами), `make load-smoke` (короткий прогін на одного користувача, щоб перевірити, що сценарій узагалі працює).                                                                                                                                                                                                                                                                               |
| `spec.md`                    | Фіксує, що саме міряємо: сценарії, співвідношення запитів, розмір даних, кількість користувачів, бюджети p95. Без цього цифри нічого не доводять.                                                                                                                                                                                                                                                                                                                           |
| `adr/0012-…`                 | Рішення про інструмент: k6 через Docker проти autocannon, з Considered Options у твоєму стилі (`Good` і `Bad`).                                                                                                                                                                                                                                                                                                                                                             |

#### Що я пропоную міряти (змішаний профіль)

| №   | Запит                            | Навіщо                               |
| --- | -------------------------------- | ------------------------------------ |
| S1  | `GET /tasks`                     | найчастіший запит                    |
| S2  | `GET /tasks?status=…&priority=…` | фільтри та індекси                   |
| S3  | `GET /tasks?q=…`                 | `ILIKE`, який не використовує індекс |
| S4  | `POST /tasks`                    | запис                                |
| S5  | `PATCH /tasks/:id/status`        | типова зміна                         |
| S6  | `GET /tasks?due_before=…`        | фільтр за дедлайном                  |

`POST /auth/login` лишається поза профілем: вхід виконується один раз на користувача. Масову реєстрацію ми робимо в seed, а не через API.

#### Обмеження, яких я дотримуюсь

- Код у `src/` не змінюю: для тесту потрібні лише нові файли та рядки в `Makefile`.
- Тестувати буду локально (Node на хості, Postgres і k6 у Docker), а не staging на Render. Free-тариф засинає й ділить CPU, тому цифри були б нестабільні.
- Секретів у репозиторії не буде. Параметри з'єднання з локальною базою беруться з тих самих значень, що вже є в `docker-compose.yml`.
- Husky запускає перевірки на `pre-push`, тому нові `.js` файли мають пройти Prettier і ESLint. Файл k6 доведеться виключити з ESLint, бо його глобальні змінні (`__ENV`, імпорти `k6/...`) для Node невідомі.

### My Feedback

- Корисне: таблиця фактів, звірених із кодом `main` (маршрути, тіла запитів, cookie `sid`), і таблиця файлів із призначенням кожного. Сценарії S1-S6 прив'язані до конкретних запитів.
- Погоджуюся: що `src/` не змінюється, а навантаження йде проти окремої бази `taskmanager_load`, локально, а не проти staging на Render.
- Взяла до уваги: спостереження про `GET /tasks` без `LIMIT` і `ILIKE` без індексу подано як спостереження, а не як висновок про вузьке місце; висновки робимо лише після вимірювань. Дедлайн у сценарії рахується від поточного часу, бо дедлайн у минулому дає 400.

## 2. Реалізація `load/seed.js`

### Мета взаємодії

Отримати відтворюваний набір даних для навантаження: окрема база, детермінований seed, контрольна сума.

### Prompt

Допоможи реалізувати це. Прописуй код тут, у відповіді, з поясненнями до кожного блоку коду.

### AI Response

#### Крок 1. Що саме робимо

Нам потрібна окрема база `taskmanager_load` із великою кількістю даних. На порожній базі навантажувальний тест нічого не покаже: список із 5 завдань завжди швидкий. Окрема база потрібна ще й для безпеки: seed очищає таблиці, і він не повинен зачепити твою робочу базу чи базу тестів.

#### Крок 2. Файл `load/seed.js` (новий)

##### 2.1. Підключення бібліотек і адреси баз

Пояснення:

- `pg` потрібен, щоб ходити в базу. `hash` із `src/auth/password.js` це той самий argon2, яким застосунок хешує паролі, тому користувачі seed зможуть увійти через звичайний `POST /auth/login`.
- Адреси за замовчуванням збігаються з `docker-compose.yml` (порт 5439, користувач і пароль `taskmanager`). Їх можна перевизначити змінними `LOAD_ADMIN_DATABASE_URL` і `LOAD_DATABASE_URL`.
- «Адмінська» адреса веде на `taskmanager_api` і потрібна лише для команди `CREATE DATABASE`.

```js
// Наповнює окрему базу taskmanager_load даними для навантажувального тесту.
// Дані детерміновані (без random() і поточного часу), тому однакові за кожного запуску.
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { hash } = require('../src/auth/password');

const ADMIN_URL =
  process.env.LOAD_ADMIN_DATABASE_URL ??
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_api';
const LOAD_URL =
  process.env.LOAD_DATABASE_URL ??
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_load';
```

##### 2.2. Розмір даних

Пояснення: «важкі» користувачі потрібні, бо час відповіді `GET /tasks` залежить від кількості завдань у користувача. Один звичайний користувач із 50 завданнями цього не покаже. Разом виходить 10×5000 + 990×50 = 99 500 завдань.

```js
const USERS = 1000;
const HEAVY_USERS = 10; // користувачі 1..HEAVY_USERS мають багато завдань
const HEAVY_TASKS = 5000;
const REGULAR_TASKS = 50;
const PASSWORD = 'load-test-password';
```

##### 2.3. Захист від очищення чужої бази

Пояснення: seed виконує `TRUNCATE`, тобто видаляє всі дані. Якщо хтось випадково вкаже адресу `taskmanager_api`, дані було б втрачено. Тому seed відмовляється працювати з базою, назва якої не закінчується на `_load`.

```js
function databaseName(url) {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}

// Захист: очищаємо лише базу, назва якої закінчується на _load.
function assertLoadDatabase(url) {
  const name = databaseName(url);
  if (!/^[a-z0-9_]+_load$/.test(name)) {
    throw new Error(`Refusing to seed "${name}": database name must end with _load`);
  }
  return name;
}
```

##### 2.4. Створення бази й міграції

Пояснення:

- `CREATE DATABASE` не можна виконати всередині самої нової бази, тому підключаємося до `taskmanager_api` і створюємо її звідти, лише якщо вона ще не існує.
- Таблиці створюємо тими самими міграціями, що й для застосунку (`scripts/migrate.js all`), а не окремою копією схеми. Тоді навантажувальна база завжди має ту саму структуру й ті самі індекси, що й справжня.

```js
async function ensureDatabase(name) {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (rowCount === 0) {
      await admin.query(`CREATE DATABASE "${name}"`);
      process.stdout.write(`created database ${name}\n`);
    }
  } finally {
    await admin.end();
  }
}

function migrate() {
  const script = path.resolve(__dirname, '../scripts/migrate.js');
  const result = spawnSync(process.execPath, [script, 'all'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: LOAD_URL },
  });
  if (result.status !== 0) {
    throw new Error('migrations failed');
  }
}
```

##### 2.5. Наповнення даними

Пояснення:

- **Один хеш пароля на всіх.** argon2 навмисно повільний. Рахувати 1000 хешів означало б чекати хвилини, а нам вхід у seed не потрібен. Усі користувачі мають однаковий пароль, тож вистачає одного хешу.
- **`TRUNCATE ... RESTART IDENTITY`** очищає таблиці й скидає лічильники `id`. Завдяки цьому повторний запуск дає точно ті самі дані.
- **Дані генерує сама база** через `generate_series`. Це в десятки разів швидше, ніж 100 000 окремих `INSERT` із Node.
- **Жодного `random()` і поточного часу.** Значення виводяться з номера рядка. Тому дані однакові за кожного запуску, а прогони «до» і «після» порівнюються чесно.
- **Дедлайни в 2030 році.** Застосунок забороняє дедлайн у минулому, а такі дані не «застаріють» з часом.
- **Слово в назві, статус і пріоритет залежать від номера по-різному** (`n/3`, `n%3`, `n/5`). Інакше деякі комбінації фільтрів (наприклад, `q=invoice&status=done`) ніколи б не зустрілися й повертали б 0 рядків.
- **`ANALYZE`** оновлює статистику, за якою Postgres вибирає план запиту. Без нього плани на свіжих даних можуть бути випадковими.

```js
async function fill(client) {
  const passwordHash = await hash(PASSWORD); // один хеш на всіх: argon2 дорогий

  await client.query('TRUNCATE sessions, tasks, users RESTART IDENTITY CASCADE');

  await client.query(
    `INSERT INTO users (email, password_hash, created_at)
     SELECT 'user' || n || '@load.test', $1,
            TIMESTAMPTZ '2026-01-01 00:00:00+00' + n * interval '1 second'
     FROM generate_series(1, $2::int) AS n`,
    [passwordHash, USERS],
  );

  // Дедлайни лежать далеко в майбутньому, щоб дані не «старіли» з часом.
  await client.query(
    `INSERT INTO tasks (user_id, title, description, status, priority, deadline, created_at, updated_at)
     SELECT u.n,
            'Task ' || t.n || ' ' || (ARRAY['report','invoice','meeting','review','deploy','backup'])[1 + (t.n / 3) % 6],
            'Description of task ' || t.n || ' for user ' || u.n,
            (ARRAY['todo','in_progress','done'])[1 + t.n % 3],
            (ARRAY['low','medium','high'])[1 + (t.n / 5) % 3],
            CASE WHEN t.n % 4 = 0 THEN NULL
                 ELSE TIMESTAMPTZ '2030-01-01 00:00:00+00' + (t.n % 365) * interval '1 day' END,
            TIMESTAMPTZ '2026-01-01 00:00:00+00' + (u.n * 100000 + t.n) * interval '1 minute',
            TIMESTAMPTZ '2026-01-01 00:00:00+00' + (u.n * 100000 + t.n) * interval '1 minute'
     FROM generate_series(1, $1::int) AS u(n)
     CROSS JOIN LATERAL generate_series(1, CASE WHEN u.n <= $2::int THEN $3::int ELSE $4::int END) AS t(n)`,
    [USERS, HEAVY_USERS, HEAVY_TASKS, REGULAR_TASKS],
  );

  await client.query('ANALYZE users');
  await client.query('ANALYZE tasks');
}
```

##### 2.6. Контрольна сума

Пояснення: це «відбиток» даних. Якщо в тебе і в мене збігається сума, значить, ми тестуємо на однакових даних. У звіті вона доводить, що «до» і «після» міряли на одному наборі.

```js
async function checksum(client) {
  const { rows } = await client.query(
    `SELECT user_id, title, description, status, priority,
            to_char(deadline AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') AS deadline
     FROM tasks ORDER BY id`,
  );
  const sum = crypto.createHash('md5');
  for (const row of rows) {
    sum.update(JSON.stringify(row));
  }
  return sum.digest('hex');
}
```

##### 2.7. Головна функція

Пояснення: тут усе виконується по порядку: перевірка назви бази, створення бази, міграції, наповнення, підсумок. Після виконання скрипт друкує, скільки даних створено, дані для входу й контрольну суму. Будь-яка помилка завершує скрипт із кодом 1, щоб `make` зупинився.

```js
async function main() {
  const name = assertLoadDatabase(LOAD_URL);
  await ensureDatabase(name);
  migrate();

  const client = new Client({ connectionString: LOAD_URL });
  await client.connect();
  try {
    await fill(client);
    const counts = await client.query(
      `SELECT (SELECT count(*) FROM users)::int AS users,
              (SELECT count(*) FROM tasks)::int AS tasks,
              (SELECT max(c) FROM (SELECT count(*) AS c FROM tasks GROUP BY user_id) s)::int AS max_per_user,
              (SELECT min(c) FROM (SELECT count(*) AS c FROM tasks GROUP BY user_id) s)::int AS min_per_user`,
    );
    const { users, tasks, max_per_user: maxPerUser, min_per_user: minPerUser } = counts.rows[0];
    process.stdout.write(
      `database: ${name}\nusers: ${users}\ntasks: ${tasks}\n` +
        `tasks per user: min ${minPerUser}, max ${maxPerUser}\n` +
        `login: user<N>@load.test / ${PASSWORD} (N = 1..${USERS}, heavy: 1..${HEAVY_USERS})\n` +
        `checksum: ${await checksum(client)}\n`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  process.stderr.write(`seed failed: ${error.message}\n`);
  process.exit(1);
});
```

#### Крок 3. Скрипт у `package.json`

Пояснення: так seed запускається однією командою `npm run seed:load`, а `--env-file-if-exists=.env` підхоплює твій `.env`, якщо він є (так само працюють інші скрипти проєкту). У блок `scripts`, перед рядком `"migrate"`, додай:

```json
"seed:load": "node --env-file-if-exists=.env load/seed.js",
```

#### Крок 4. Ціль у `Makefile`

Пояснення: `make seed-load` спершу піднімає Postgres у Docker (`db-up`), а потім запускає seed. У першому рядку допиши `seed-load` в кінець `.PHONY`:

```makefile
.PHONY: setup fmt lint test coverage mutation build check db-up db-down migrate migrate-test seed-load
```

В кінець файлу додай ціль (перед `npm` стоїть символ Tab, не пробіли):

```makefile
seed-load: db-up
	npm run seed:load
```

#### Крок 5. Запуск і що має вийти

```powershell
npm run format
make seed-load
```

Очікуваний вивід:

```
database: taskmanager_load
users: 1000
tasks: 99500
tasks per user: min 50, max 5000
login: user<N>@load.test / load-test-password (N = 1..1000, heavy: 1..10)
checksum: 789291e872ea615b8ce71e78d89da504
```

Що перевірити:

- Контрольна сума збігається з моєю.
- Повторний `make seed-load` дає ту саму суму. Так і має бути.
- Спроба `$env:LOAD_DATABASE_URL="postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_api"; npm run seed:load` закінчується помилкою `Refusing to seed "taskmanager_api"`. Після цього закрий вікно PowerShell або зніми змінну командою `Remove-Item Env:LOAD_DATABASE_URL`.

### My Feedback

- Корисне: захист від очищення чужої бази (назва має закінчуватися на `_load`), один хеш пароля на всіх користувачів і генерація даних через `generate_series`.
- Погоджуюся: що seed детермінований (без `random()` і поточного часу), а контрольна сума доводить, що «до» і «після» міряли на однакових даних.
- Взяла до уваги: спершу значення слова, статусу й пріоритету залежали від одного номера, тому деякі комбінації фільтрів повертали б 0 рядків; тепер вони залежать від номера по-різному.

## 3. Команда `make load`: оркестратор навантажувального запуску

### Мета взаємодії

Автоматизувати весь цикл: PostgreSQL, застосунок, `/ready`, однакові дані, прогрів, вимірювані запуски, звіт із SHA з `/version`.

### Prompt

Допоможи реалізувати команду `make load` для автоматизованого навантажувального тестування Task Manager.  
Потрібно, щоб команда:

1. Перевіряла доступність PostgreSQL.
2. Запускала або перевіряла готовність Node.js-застосунку.
3. Перевіряла endpoint `/ready`.
4. Підготовлювала однаковий набір тестових даних.
5. Виконувала окремий прогрівальний запуск k6.
6. Виконувала кілька вимірюваних запусків.
7. Зберігала сирі результати та підсумкові метрики.
8. Зберігала SHA коміту з `/version` і параметри тестування.

Врахуй, що Docker volume PostgreSQL зберігає дані між перезапусками контейнера. Тому підготовка тестових даних повинна повертати базу до визначеного початкового стану, а не просто додавати нові записи.  
Спочатку проаналізуй наявні Makefile, Docker Compose, package.json та скрипти запуску. Запропонуй зміни, а потім реалізуй їх невеликими кроками. Пояснюй кожну команду та не видаляй наявні перевірки.

### AI Response

Спершу аналіз наявного, потім що пропоную змінити, потім реалізація кроками. Усе, що нижче, я запускала: Postgres, застосунок і k6 1.7.0 працюють разом. `npm run check` проходить, 155 тестів зелені. Одного я не змогла перевірити: сам `docker run` (у мене немає Docker-демона). Команду, яку скрипт збирає для Docker, я перевірила, а запуск на твоєму Docker Desktop покаже перший прогін.

#### Аналіз наявного

| Файл                         | Що є                                                                                            | Що з цього випливає                                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Makefile`                   | `db-up` робить `docker compose up -d --wait`. Цілі `test`/`check` залежать від `db-up`          | `--wait` чекає healthcheck Postgres, тому `make load: db-up` сам гарантує готовність контейнера. Існуючі цілі лишаю без змін  |
| `docker-compose.yml`         | Лише сервіс `db` (порт `127.0.0.1:5439`, том `task-manager-pgdata`). Застосунку в compose немає | Застосунок має запускати сам скрипт. Том зберігає дані між перезапусками, тож `seed` має очищати таблиці, а не додавати рядки |
| `package.json`               | Скрипти запускаються як `node --env-file-if-exists=.env …`                                      | Нові скрипти пишу в тому ж стилі                                                                                              |
| `src/server.js`, `config.js` | Старт вимагає `DATABASE_URL`, порт з `PORT`, SHA з `GIT_SHA`                                    | Скрипт сам задає ці змінні й вказує базу `taskmanager_load`, тож `taskmanager_api` не зачіпається                             |
| `src/system/routes.js`       | `/ready` робить `SELECT 1`, `/version` повертає `{ sha }`                                       | Саме їх використовую для кроків 3 і 8                                                                                         |
| `.gitignore`                 | `reports/` ігнорується повністю                                                                 | Звіт про базову лінію має потрапити в git, тому дозволяю `reports/load/` (крім великого `app.log`)                            |
| `eslint.config.js`           | Усі `.js` вважаються CommonJS                                                                   | Сценарій k6 використовує `import`, тому для нього потрібен окремий блок                                                       |

#### Що пропоную

Скрипт замість набору команд у Makefile. Сценарій має умови, повторні спроби й обробку помилок, а GNU Make на Windows у цьому незручний. Тому `make load` лише викликає `npm run load`.

| Вимога             | Як реалізовано                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. PostgreSQL      | `SELECT 1` до 10 разів, інакше помилка «Run make db-up»                                                                                            |
| 2. Застосунок      | Якщо порт вільний, запускається `node src/server.js` проти `taskmanager_load`. Якщо задано `LOAD_BASE_URL`, використовується вже запущений         |
| 3. `/ready`        | Опитування до 30 с, очікується `200` і `{status:"ready"}`                                                                                          |
| 4. Однакові дані   | `seed` перед стартом і **перед кожним прогоном**. Він робить `TRUNCATE … RESTART IDENTITY`. Контрольна сума має збігатися, інакше тест зупиняється |
| 5. Прогрів         | Окремий запуск k6 на 15 с, результати відкидаються                                                                                                 |
| 6. Вимірювання     | 5 запусків по 60 с, 20 користувачів, пауза 1 с                                                                                                     |
| 7. Результати      | `raw/*.json` і `raw/*.log` (сирі), `summary.json` і `summary.md` (підсумок)                                                                        |
| 8. SHA і параметри | `meta.json`: SHA з `/version`, ознака `dirty`, параметри, дані, процесор, RAM, версії Node, Postgres і k6                                          |

Прогін після прогону без перезапуску застосунку не псує дані, бо `seed` викликається перед кожним прогоном. Застосунок лишається теплим, а k6 щоразу входить заново.

#### Крок 1. Спільні адреси баз

`load/seed.js` і `scripts/load.js` потребують тих самих адрес. Щоб не дублювати, виношу їх в окремий файл.

**Новий файл `load/config.js`:**

```js
// Спільні адреси баз для seed і навантажувального запуску.
// ADMIN_URL потрібна лише для CREATE DATABASE, LOAD_URL веде на базу для навантаження.
const ADMIN_URL =
  process.env.LOAD_ADMIN_DATABASE_URL ??
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_api';
const LOAD_URL =
  process.env.LOAD_DATABASE_URL ??
  'postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_load';

module.exports = { ADMIN_URL, LOAD_URL };
```

**У `load/seed.js`** видали два блоки `const ADMIN_URL = …` і `const LOAD_URL = …`, а на їхнє місце (після `require('../src/auth/password')`) встав:

```js
const { ADMIN_URL, LOAD_URL } = require('./config');
```

Коміт: `refactor(load): share database urls between seed and runner`

#### Крок 2. Сценарій k6

Це файл, який k6 виконує сам (у своєму рантаймі, не в Node). Що він робить:

- Кожен віртуальний користувач входить **один раз** як `user<номер VU>@load.test`. Користувачі 1–10 «важкі», з 5000 завдань. Тому у 20 VU рівно половина важких.
- k6 за замовчуванням скидає cookie на кожній ітерації, а `noCookiesReset: true` це вимикає. Без цього вхід довелося б робити щоразу.
- Запити йдуть за фіксованим циклом із 20 слотів (S1 30 %, S2 20 %, S3 15 %, S4 10 %, S5 15 %, S6 10 %). Без `random`, тож прогони відтворювані.
- `responseType: 'none'` відкидає тіло відповіді на боці k6. Генератор навантаження не витрачає CPU на розбір 5000 завдань.
- Дедлайн для `POST /tasks` рахується від поточного часу, бо застосунок відхиляє дедлайн у минулому.
- `latency_total` це загальна затримка запитів S1–S6 **без входу**. Інакше повільні запити argon2 спотворили б загальний p99.
- `thresholds` це бюджети p95 зі spec. Якщо їх перетнуто, k6 завершується кодом 99, а скрипт це фіксує, але не падає.

**Новий файл `load/k6/script.js`:**

```js
// Сценарій k6: змішаний профіль S1-S6 для Task Manager.
// Виконується у рантаймі k6, а не в Node.js.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const VUS = Number(__ENV.VUS || 20);
const DURATION = __ENV.DURATION || '60s';
const THINK_SECONDS = Number(__ENV.THINK || 1);
const PASSWORD = 'load-test-password';

// Затримка всіх запитів S1-S6 разом, без входу (вхід робиться один раз і хешує пароль).
const latencyTotal = new Trend('latency_total', true);

// Бюджети p95 у мілісекундах для кожного сценарію.
const BUDGETS = { S1: 200, S2: 200, S3: 200, S4: 100, S5: 100, S6: 500 };

const thresholds = { http_req_failed: ['rate<0.01'] };
for (const [name, ms] of Object.entries(BUDGETS)) {
  thresholds[`http_req_duration{scenario:${name}}`] = [`p(95)<${ms}`];
}

export const options = {
  vus: VUS,
  duration: DURATION,
  noCookiesReset: true, // cookie sid живе між ітераціями одного користувача
  thresholds,
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// Фіксований цикл із 20 слотів задає частки: S1 30 %, S2 20 %, S3 15 %, S4 10 %, S5 15 %, S6 10 %.
// prettier-ignore
const CYCLE = [
  'S1', 'S2', 'S1', 'S3', 'S5', 'S1', 'S4', 'S2', 'S1', 'S6',
  'S3', 'S1', 'S5', 'S2', 'S1', 'S4', 'S3', 'S5', 'S2', 'S6',
];
const WORDS = ['report', 'invoice', 'meeting', 'review', 'deploy', 'backup'];
const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const JSON_HEADERS = { 'Content-Type': 'application/json' };

// Стан одного віртуального користувача (у k6 кожен VU має власну копію модуля).
let loggedIn = false;
const createdIds = [];

function login() {
  const response = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: `user${__VU}@load.test`, password: PASSWORD }),
    { headers: JSON_HEADERS, tags: { scenario: 'login' } },
  );
  check(response, { 'login: 200': (r) => r.status === 200 });
  loggedIn = response.status === 200;
}

function get(scenario, path, expected = 200) {
  const response = http.get(`${BASE_URL}${path}`, {
    tags: { scenario },
    responseType: 'none',
  });
  latencyTotal.add(response.timings.duration);
  check(response, { [`${scenario}: ${expected}`]: (r) => r.status === expected });
}

function createTask() {
  const deadline = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const response = http.post(
    `${BASE_URL}/tasks`,
    JSON.stringify({
      title: `Load task ${__VU}-${__ITER}`,
      description: 'created by k6',
      priority: PRIORITIES[__ITER % 3],
      deadline,
    }),
    { headers: JSON_HEADERS, tags: { scenario: 'S4' } },
  );
  latencyTotal.add(response.timings.duration);
  check(response, { 'S4: 201': (r) => r.status === 201 });
  if (response.status === 201) {
    createdIds.push(response.json('id'));
  }
}

function changeStatus() {
  if (createdIds.length === 0) {
    createTask(); // немає що змінювати: спершу створюємо (рахується як S4)
    return;
  }
  const id = createdIds[__ITER % createdIds.length];
  const response = http.patch(
    `${BASE_URL}/tasks/${id}/status`,
    JSON.stringify({ status: STATUSES[__ITER % 3] }),
    { headers: JSON_HEADERS, tags: { scenario: 'S5' } },
  );
  latencyTotal.add(response.timings.duration);
  check(response, { 'S5: 200': (r) => r.status === 200 });
}

export default function () {
  if (!loggedIn) {
    login();
    if (!loggedIn) {
      sleep(THINK_SECONDS);
      return;
    }
  }

  switch (CYCLE[(__ITER + __VU) % CYCLE.length]) {
    case 'S1':
      get('S1', '/tasks');
      break;
    case 'S2':
      get('S2', `/tasks?status=${STATUSES[__ITER % 3]}&priority=${PRIORITIES[(__ITER + 1) % 3]}`);
      break;
    case 'S3':
      get('S3', `/tasks?q=${WORDS[__ITER % WORDS.length]}`);
      break;
    case 'S4':
      createTask();
      break;
    case 'S5':
      changeStatus();
      break;
    case 'S6':
      get('S6', '/tasks?due_before=2030-06-01T00:00:00Z');
      break;
  }
  sleep(THINK_SECONDS);
}
```

**ESLint.** Без цього блоку лінт падає на `import` і на змінних `__ENV`, `__VU`, `__ITER`. У `eslint.config.js` перед рядком `{ ignores: [...] }` додай:

```js
  {
    files: ['load/k6/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly' },
    },
  },
```

Існуючі правила не змінено, лише додано виняток для папки `load/k6`.

Коміт: `test(load): add k6 scenario with mixed S1-S6 profile`

#### Крок 3. Оркестратор `scripts/load.js`

Файл складається з частин 3.1–3.8 підряд. Усе пишеться в один файл.

###### 3.1. Налаштування

Усі параметри мають значення за замовчуванням, а змінні середовища їх перевизначають. Режим `--smoke` це швидка перевірка (2 користувачі, 1 прогін, 10 с). `K6_BIN` дозволяє запустити k6 без Docker, наприклад у CI. `LOAD_LABEL` додається до назви папки (`baseline`, `after`).

```js
// Автоматизований навантажувальний запуск (make load).
// PostgreSQL → seed → застосунок → /ready → /version → прогрів k6 → N вимірюваних прогонів → звіт.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { ADMIN_URL, LOAD_URL } = require('../load/config');

const root = path.resolve(__dirname, '..');
const smoke = process.argv.includes('--smoke');
const env = process.env;

const config = {
  vus: Number(env.LOAD_VUS ?? (smoke ? 2 : 20)),
  warmup: env.LOAD_WARMUP ?? (smoke ? '5s' : '15s'),
  duration: env.LOAD_DURATION ?? (smoke ? '10s' : '60s'),
  runs: Number(env.LOAD_RUNS ?? (smoke ? 1 : 5)),
  think: Number(env.LOAD_THINK ?? 1),
  port: Number(env.LOAD_PORT ?? 3100),
  k6Image: env.LOAD_K6_IMAGE ?? 'grafana/k6:1.7.0',
  k6Bin: env.K6_BIN ?? null,
  label: env.LOAD_LABEL ?? (smoke ? 'smoke' : ''),
};
const externalApp = Boolean(env.LOAD_BASE_URL);
const baseUrl = env.LOAD_BASE_URL ?? `http://127.0.0.1:${config.port}`;
const SCENARIOS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

const log = (message) => process.stdout.write(`[load] ${message}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toSeconds(text) {
  const match = /^(\d+)(s|m)$/.exec(text);
  if (!match) {
    throw new Error(`Unsupported duration "${text}" (use 30s or 2m)`);
  }
  return Number(match[1]) * (match[2] === 'm' ? 60 : 1);
}

function git(...args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
}
```

###### 3.2. Вимога 1: перевірка PostgreSQL

Тут до 10 спроб із паузою 1 с: контейнер може ще прокидатися. Якщо не вийшло, скрипт каже, що робити. `postgresVersion` потрібна лише для звіту.

```js
// ---- 1. PostgreSQL ----------------------------------------------------------

async function checkPostgres() {
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const client = new Client({ connectionString: ADMIN_URL });
    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      return;
    } catch (error) {
      await client.end().catch(() => {});
      if (attempt === 10) {
        throw new Error(`PostgreSQL is unavailable (${error.message}). Run "make db-up" first.`, {
          cause: error,
        });
      }
      await sleep(1000);
    }
  }
}

async function postgresVersion() {
  const client = new Client({ connectionString: LOAD_URL });
  await client.connect();
  try {
    const { rows } = await client.query('SHOW server_version');
    return rows[0].server_version;
  } finally {
    await client.end();
  }
}
```

###### 3.3. Вимога 4: повернення бази до початкового стану

Це відповідь на твоє зауваження про Docker volume. Скрипт викликає `load/seed.js`, який виконує `TRUNCATE … RESTART IDENTITY`, тобто видаляє все й скидає лічильники `id`, а потім заповнює таблиці детермінованими даними. Дані з минулих запусків (у томі) не накопичуються. Скрипт читає з виводу seed кількість рядків і контрольну суму, щоб потім порівнювати.

```js
// ---- 2. Початковий стан даних ----------------------------------------------

// seed очищає таблиці й заповнює їх заново, тому база щоразу повертається до однакового стану.
function seedDatabase() {
  const result = spawnSync(process.execPath, [path.join(root, 'load', 'seed.js')], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`seed failed:\n${result.stderr || result.stdout}`);
  }
  const pick = (name) => new RegExp(`^${name}: (\\w+)`, 'm').exec(result.stdout)?.[1];
  return { users: Number(pick('users')), tasks: Number(pick('tasks')), checksum: pick('checksum') };
}
```

###### 3.4. Вимоги 2 і 3: застосунок, `/ready`, `/version`

- `startApp` запускає `node src/server.js` окремим процесом. Підставляє адресу бази `taskmanager_load` і `GIT_SHA`. Вивід іде у файл `raw/app.log`, щоб не засмічувати термінал логами запитів.
- `NODE_ENV` не `production`, бо тоді cookie стає `secure` і не працює по `http`.
- `isReachable` перед стартом перевіряє, чи порт уже зайнятий, щоб не міряти чужий процес.
- `waitReady` опитує `/ready` до 30 с. Якщо процес застосунку впав під час очікування, одразу видає помилку.

```js
// ---- 3. Застосунок ----------------------------------------------------------

async function isReachable() {
  try {
    await fetch(`${baseUrl}/health`);
    return true;
  } catch {
    return false;
  }
}

function startApp(rawDir, sha) {
  const logFd = fs.openSync(path.join(rawDir, 'app.log'), 'a');
  return spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: {
      ...env,
      DATABASE_URL: LOAD_URL,
      PORT: String(config.port),
      GIT_SHA: sha,
      NODE_ENV: 'load', // не production, інакше cookie буде secure і не працюватиме по http
    },
    stdio: ['ignore', logFd, logFd],
  });
}

async function waitReady(app) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (app && app.exitCode !== null) {
      throw new Error(`application exited with code ${app.exitCode} (see raw/app.log)`);
    }
    try {
      const response = await fetch(`${baseUrl}/ready`);
      if (response.status === 200 && (await response.json()).status === 'ready') {
        return;
      }
    } catch {
      // сервер ще не слухає порт
    }
    await sleep(500);
  }
  throw new Error(`${baseUrl}/ready did not become ready within 30 s`);
}

async function fetchVersion() {
  const response = await fetch(`${baseUrl}/version`);
  return (await response.json()).sha;
}
```

###### 3.5. Вимоги 5 і 6: запуск k6

Одна функція запускає k6 і для прогріву, і для вимірювань. Різниця лише в імені файлу й тривалості.

- За замовчуванням це `docker run` з образом `grafana/k6:1.7.0` (версію зафіксовано). Папка `load/k6` монтується лише для читання. Папка `raw` монтується для запису результатів.
- `host.docker.internal` це адреса твого комп'ютера зсередини контейнера. На Docker Desktop для Windows вона працює сама. Прапорець `--add-host` додає її на Linux.
- `--summary-export` записує підсумок у JSON. Лог консолі k6 теж зберігається.
- Код виходу 99 означає, що k6 відпрацював, але перетнуто пороги. Це результат, а не збій. Будь-який інший ненульовий код це помилка, і скрипт зупиняється.

```js
// ---- 4. k6 ------------------------------------------------------------------

function k6Version() {
  if (!config.k6Bin) {
    return config.k6Image;
  }
  const result = spawnSync(config.k6Bin, ['version'], { encoding: 'utf8' });
  return (result.stdout || 'unknown').split('\n')[0].replace(/^k6 /, '').trim();
}

// Повертає true, якщо k6 завершився кодом 99 (перетнуто пороги). Інші ненульові коди це помилка.
function runK6({ name, duration, rawDir }) {
  const k6Url = config.k6Bin
    ? baseUrl
    : baseUrl.replace(/\/\/(localhost|127\.0\.0\.1)/, '//host.docker.internal');
  const k6Env = { BASE_URL: k6Url, VUS: config.vus, DURATION: duration, THINK: config.think };
  const scriptDir = path.join(root, 'load', 'k6');

  let command;
  let args;
  if (config.k6Bin) {
    command = config.k6Bin;
    args = ['run', '--summary-export', path.join(rawDir, `${name}.json`)];
    args.push(path.join(scriptDir, 'script.js'));
  } else {
    command = 'docker';
    args = ['run', '--rm', '--add-host', 'host.docker.internal:host-gateway'];
    args.push('-v', `${rawDir}:/out`, '-v', `${scriptDir}:/scripts:ro`);
    for (const [key, value] of Object.entries(k6Env)) {
      args.push('-e', `${key}=${value}`);
    }
    args.push(config.k6Image, 'run', '--summary-export', `/out/${name}.json`, '/scripts/script.js');
  }

  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...env, ...(config.k6Bin ? k6Env : {}) },
  });
  if (result.error) {
    throw new Error(`cannot run ${command}: ${result.error.message}`);
  }
  fs.writeFileSync(path.join(rawDir, `${name}.log`), `${result.stdout}\n${result.stderr}`);
  if (result.status !== 0 && result.status !== 99) {
    const tail = result.stderr.trim().split('\n').slice(-3).join('\n');
    throw new Error(`k6 failed with exit code ${result.status}, see raw/${name}.log\n${tail}`);
  }
  return result.status === 99;
}
```

###### 3.6. Вимога 7: метрики з сирих результатів

- `readRun` дістає з JSON одного прогону p50 (`med`), p95, p99 і кількість запитів для кожного сценарію та для `latency_total`.
- `aggregate` рахує для кожної метрики **середнє, мінімум, максимум і розкид** `(max−min)/середнє` по всіх прогонах. Розкид потрібен, щоб відрізнити справжню зміну від шуму.
- RPS це кількість запитів поділена на тривалість прогону.

```js
// ---- 5. Метрики й звіт ------------------------------------------------------

function readRun(file) {
  const metrics = JSON.parse(fs.readFileSync(file, 'utf8')).metrics;
  const values = (name) => metrics[name]?.values ?? metrics[name] ?? null;
  const pack = (trend) =>
    trend?.count > 0 && {
      p50: trend.med,
      p95: trend['p(95)'],
      p99: trend['p(99)'],
      count: trend.count,
    };

  const failed = values('http_req_failed');
  const result = { total: pack(values('latency_total')), errorRate: failed?.rate ?? failed?.value };
  for (const name of SCENARIOS) {
    result[name] = pack(values(`http_req_duration{scenario:${name}}`));
  }
  return result;
}

function stats(numbers) {
  const mean = numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  return { mean, min, max, spreadPct: mean === 0 ? 0 : ((max - min) / mean) * 100 };
}

function aggregate(runs, durationSeconds) {
  const out = {};
  for (const key of ['total', ...SCENARIOS]) {
    const items = runs.map((run) => run[key]).filter(Boolean);
    if (items.length === 0) {
      continue;
    }
    out[key] = {
      p50: stats(items.map((item) => item.p50)),
      p95: stats(items.map((item) => item.p95)),
      p99: stats(items.map((item) => item.p99)),
      rps: stats(items.map((item) => item.count / durationSeconds)),
    };
  }
  out.errorRate = stats(runs.map((run) => run.errorRate ?? 0));
  return out;
}
```

###### 3.7. Підсумок у `summary.md`

Таблиця для DEFENSE та PR. Вгорі стоять умови запуску (SHA, параметри, дані, комп'ютер), а під таблицею частка помилок і скільки прогонів перетнули пороги.

```js
const ms = (value) => value.toFixed(1);

function renderSummary(meta, result, crossed) {
  const lines = [
    `# Load test: ${meta.commit.sha.slice(0, 7)}${meta.commit.dirty ? ' (dirty)' : ''}`,
    '',
    `- Date: ${meta.startedAt}`,
    `- Commit: ${meta.commit.sha} (/version: ${meta.versionSha})`,
    `- Parameters: ${meta.params.vus} VU, warmup ${meta.params.warmup}, ${meta.params.runs} runs x ${meta.params.duration}, think ${meta.params.think} s`,
    `- Data: ${meta.dataset.users} users, ${meta.dataset.tasks} tasks, checksum ${meta.dataset.checksum}`,
    `- Environment: ${meta.environment.cpu} (${meta.environment.cores} cores), ${meta.environment.ramGb} GB RAM, ${meta.environment.platform}, Node ${meta.environment.node}, PostgreSQL ${meta.environment.postgres}, k6 ${meta.environment.k6}`,
    '',
    `Values are the mean of ${meta.params.runs} runs; "range" is min-max, "spread" is (max-min)/mean.`,
    '',
    '| Scenario | p50, ms | p95, ms | p95 range | p95 spread | p99, ms | RPS |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const key of ['total', ...SCENARIOS]) {
    const row = result[key];
    if (!row) {
      continue;
    }
    lines.push(
      `| ${key} | ${ms(row.p50.mean)} | ${ms(row.p95.mean)} | ${ms(row.p95.min)}-${ms(row.p95.max)} | ${row.p95.spreadPct.toFixed(0)} % | ${ms(row.p99.mean)} | ${row.rps.mean.toFixed(1)} |`,
    );
  }
  lines.push(
    '',
    `- Error rate: ${(result.errorRate.mean * 100).toFixed(2)} % (max over runs ${(result.errorRate.max * 100).toFixed(2)} %)`,
    `- Thresholds crossed in ${crossed} of ${meta.params.runs} runs`,
    '',
  );
  return lines.join('\n');
}
```

###### 3.8. Головний сценарій

Тут усе збирається по порядку, 7 кроків, які видно в терміналі.

- Назва папки з результатами: `дата-час-SHA[-dirty][-мітка]`. Тому «до» і «після» не плутаються, а `dirty` чесно попереджає, що в робочій папці були незакомічені зміни.
- `meta.json` записується **до** прогонів, тож навіть при збої лишаються SHA й параметри.
- Перед кожним прогоном виконується `seed`, і скрипт перевіряє збіг контрольної суми.
- `finally` завжди зупиняє застосунок, навіть після помилки чи Ctrl+C.
- Якщо `/version` показує `unknown` або SHA не збігається з поточним комітом, виводиться попередження.

```js
// ---- Головний сценарій ------------------------------------------------------

async function main() {
  const sha = git('rev-parse', 'HEAD') || 'unknown';
  const dirty = git('status', '--porcelain') !== '';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const name = [stamp, sha.slice(0, 7), dirty ? 'dirty' : '', config.label].filter(Boolean);
  const runDir = path.join(root, 'reports', 'load', name.join('-'));
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  log('1/7 checking PostgreSQL');
  await checkPostgres();

  log('2/7 resetting test data (seed)');
  const dataset = seedDatabase();
  log(`    ${dataset.users} users, ${dataset.tasks} tasks, checksum ${dataset.checksum}`);

  let app = null;
  const stopApp = () => app && app.exitCode === null && app.kill();
  process.on('SIGINT', () => {
    stopApp();
    process.exit(130);
  });

  try {
    log(`3/7 ${externalApp ? 'checking' : 'starting'} the application at ${baseUrl}`);
    if (!externalApp) {
      if (await isReachable()) {
        throw new Error(
          `port ${config.port} is already in use (set LOAD_PORT or stop the process)`,
        );
      }
      app = startApp(rawDir, sha);
    }
    await waitReady(app);

    log('4/7 /ready is OK, reading /version');
    const versionSha = await fetchVersion();
    if (versionSha === 'unknown' || versionSha !== sha) {
      log(`    WARNING: /version reports "${versionSha}", checkout is ${sha.slice(0, 7)}`);
    }

    const meta = {
      startedAt: new Date().toISOString(),
      commit: { sha, dirty },
      versionSha,
      externalApp,
      params: { ...config, k6Bin: undefined },
      dataset,
      environment: {
        cpu: os.cpus()[0].model.trim(),
        cores: os.cpus().length,
        ramGb: Math.round(os.totalmem() / 1024 ** 3),
        platform: `${os.platform()} ${os.release()}`,
        node: process.versions.node,
        postgres: await postgresVersion(),
        k6: k6Version(),
      },
    };
    fs.writeFileSync(path.join(runDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

    log(`5/7 warm-up run (${config.warmup}, results are discarded)`);
    runK6({ name: 'warmup', duration: config.warmup, rawDir });

    log(`6/7 measured runs: ${config.runs} x ${config.duration}`);
    const runs = [];
    let crossed = 0;
    for (let index = 1; index <= config.runs; index += 1) {
      const fresh = seedDatabase();
      if (fresh.checksum !== dataset.checksum) {
        throw new Error(`data differs after reset: ${fresh.checksum} != ${dataset.checksum}`);
      }
      log(`    run ${index}/${config.runs}`);
      if (runK6({ name: `run-${index}`, duration: config.duration, rawDir })) {
        crossed += 1;
      }
      runs.push(readRun(path.join(rawDir, `run-${index}.json`)));
    }

    log('7/7 writing the report');
    const result = aggregate(runs, toSeconds(config.duration));
    meta.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(runDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
    fs.writeFileSync(
      path.join(runDir, 'summary.json'),
      `${JSON.stringify({ result, runs, thresholdsCrossedRuns: crossed }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(runDir, 'summary.md'), renderSummary(meta, result, crossed));
    log(`done: ${path.relative(root, runDir)}`);
  } finally {
    stopApp();
  }
}

main().catch((error) => {
  process.stderr.write(`[load] failed: ${error.message}\n`);
  process.exit(1);
});
```

Коміт: `test(load): add automated load test runner`

#### Крок 4. Підключення: `package.json`, `Makefile`, `.gitignore`

**`package.json`**, у блок `scripts` (поруч із `seed:load`):

```json
"load": "node --env-file-if-exists=.env scripts/load.js",
```

**`Makefile`**. У `.PHONY` допиши `load load-smoke`, а в кінець файлу додай (перед `npm` символ Tab):

```makefile
load: db-up
	npm run load

load-smoke: db-up
	npm run load -- --smoke
```

`load: db-up` піднімає Postgres (і чекає його healthcheck), а потім запускає скрипт. Наявні цілі `check`, `test`, `lint` не змінювалися.

**`.gitignore`**. Рядок `reports/` заміни на три рядки:

```
reports/*
!reports/load/
reports/load/*/raw/app.log
```

Що це дає: `reports/mutation` лишається ігнорованим, як було. Папка `reports/load` (звіти й сирі JSON) потрапляє в git, щоб базова лінія була доказом у репозиторії. Лише `app.log` ігнорується, бо він великий (по кілька рядків на кожен запит).

Коміт: `build(load): add make load and make load-smoke`

#### Крок 5. Перевірка

```powershell
npm run format
make check
make load-smoke
```

`make load-smoke` займає близько 30 секунд. У кінці має бути `[load] done: reports/load/…-smoke`. Відкрий `summary.md` у цій папці й перевір, що в рядку `Commit` SHA однаковий у двох місцях, а `Error rate` дорівнює 0 %.

Якщо smoke пройшов, запускай повний прогін:

```powershell
$env:LOAD_LABEL = "baseline"
make load
```

Він триває приблизно 6–7 хвилин: прогрів 15 с, п'ять прогонів по 60 с і п'ять перезаповнень бази. Закрий важкі програми й підключи живлення.

**Що може піти не так на Windows:**

- Брандмауер може спитати дозволу для `node`. Дозволь приватну мережу, інакше k6 з контейнера не дістанеться до застосунку.
- Якщо порт 3100 зайнятий: `$env:LOAD_PORT = "3200"`.
- Якщо Docker не запущений, помилка буде `cannot run docker` або `k6 failed … see raw/warmup.log`.

### My Feedback

- Корисне: спершу аналіз наявних `Makefile`, Docker Compose і `package.json`, потім пропозиція та реалізація невеликими кроками. Логіку винесено в `scripts/load.js`, а `make load` лише викликає `npm run load`.
- Погоджуюся: що через Docker volume дані зберігаються між запусками, тому seed робить `TRUNCATE ... RESTART IDENTITY` перед кожним прогоном і порівнює контрольну суму.
- Взяла до уваги: код виходу k6 99 (перетнуто пороги) це результат, а не збій; `latency_total` рахується без входу, щоб argon2 не спотворював p99. Сам `docker run` без Docker-демона перевірити не вдалося, тому перший прогін на Docker Desktop покаже реальний результат.

## 4. Інструменти профілювання для Node.js 24

### Мета взаємодії

Обрати вбудовані інструменти профілювання та отримати команди запуску застосунку з профілем.

### Prompt

Промпт: Пояснити, які інструменти профілювання підходять для Node.js 24. Покажи, як запустити застосунок із профілюванням

### AI Response

Нижче вибір інструментів і готові команди. Я перевірила їх на справжньому застосунку: профіль створюється, а в ньому вже видно `stringify` у `express/lib/response.js` і `parseDate` у `postgres-date`. Тестувала я на Node 22, а не 24. Ці прапорці однакові в обох версіях і не нові.

#### Які інструменти підходять

| Інструмент                                                     | Що показує                                             | Установка         | Підходить?                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------ | ----------------- | ------------------------------------------------------------- |
| `node --cpu-prof`                                              | У яких функціях іде час процесора (файл `.cpuprofile`) | Вбудований у Node | **Так, головний**                                             |
| `node --heap-prof`                                             | Які функції виділяють пам'ять                          | Вбудований        | Так, для RAM                                                  |
| `perf_hooks` (`monitorEventLoopDelay`, `eventLoopUtilization`) | Затримка event loop: чи блокується Node                | Вбудований        | **Так**, відповідає «CPU чи очікування»                       |
| `process.cpuUsage()`, `process.memoryUsage()`                  | CPU і RAM процесу в числах                             | Вбудований        | Так, для звіту                                                |
| `--trace-gc`                                                   | Паузи збирача сміття                                   | Вбудований        | За потреби                                                    |
| `--inspect` + Chrome DevTools                                  | Профілювання «наживо» мишкою                           | Вбудований        | Зручно для розвідки, але важко відтворити в звіті             |
| `node --prof` + `--prof-process`                               | Старий V8-профайлер, текстовий звіт                    | Вбудований        | Можна, але `--cpu-prof` зручніший                             |
| `clinic`, `0x`                                                 | Готові flamegraph-звіти                                | `npm install`     | Я не перевіряла їх на Node 24. Для цього завдання не потрібні |

**Рекомендація для проєкту:** `--cpu-prof` плюс `monitorEventLoopDelay` плюс `process.cpuUsage()` і `memoryUsage()`. Вони вбудовані, нічого не додають у `package.json` і відповідають на питання завдання: де витрачається CPU, чи блокується потік, скільки RAM.

Як читати результат:

- Велика частка `(idle)` означає, що процес чекає (база, мережа, пул), а не рахує.
- Малий `(idle)` і високі функції в списку означає, що вузьке місце в обчисленнях.
- Затримка event loop (p99, max) показує, чи довго блокується потік.

#### Як запустити застосунок із профілюванням

Запускай через `node`, а не через `npm start`. `npm` додає зайву обгортку, і сигнал зупинки може не дійти до застосунку.

**Вікно 1: профільований застосунок** (PowerShell у корені проєкту):

```powershell
make db-up
make seed-load

$env:DATABASE_URL = "postgres://taskmanager:taskmanager@127.0.0.1:5439/taskmanager_load"
$env:PORT = "3100"
$env:GIT_SHA = (git rev-parse HEAD)

node --cpu-prof --cpu-prof-dir=reports/profile --heap-prof --heap-prof-dir=reports/profile src/server.js
```

Що робить кожен прапорець:

- `--cpu-prof` вмикає CPU-профайлер від старту.
- `--heap-prof` вмикає профайлер пам'яті.
- `--cpu-prof-dir` і `--heap-prof-dir` кладуть файли в `reports/profile`, а не розкидають по проєкту.
- Змінні задають базу для навантаження, порт і SHA для `/version`.

**Вікно 2: навантаження** (застосунок уже працює, тому скрипт його не запускає, а використовує готовий):

```powershell
$env:LOAD_BASE_URL = "http://127.0.0.1:3100"
make load-smoke
```

**Завершення.** Повернись у вікно 1 і натисни **Ctrl+C**. Профіль записується лише під час нормального виходу. Код у `src/server.js` обробляє `SIGINT`: закриває сервер і базу, а потім виходить, тому файли з'являться в `reports/profile`:

```
CPU.<дата>.<pid>.0.001.cpuprofile
Heap.<дата>.<pid>.0.002.heapprofile
```

Якщо закрити вікно або вбити процес примусово, файлів не буде.

#### Як подивитися результат

- **VS Code:** відкрий `.cpuprofile` файлом. Він покаже таблицю функцій і дерево викликів.
- **Chrome DevTools:** вкладка Performance, кнопка «Load profile…», вибери `.cpuprofile`. Для `.heapprofile` вкладка Memory.
- **Швидко в терміналі:** зверху списку шукай функції з найбільшою «власною» часткою (self time).

#### Затримка event loop та CPU/RAM у числах

Профайлер не дає затримки event loop. Для неї потрібен невеликий файл, який підключається до процесу перед запуском і не чіпає код застосунку. Наприклад, `scripts/profile-hooks.js`:

```js
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');

const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
const startCpu = process.cpuUsage();
const startElu = performance.eventLoopUtilization();

process.once('exit', () => {
  const cpu = process.cpuUsage(startCpu);
  const elu = performance.eventLoopUtilization(startElu);
  const mb = (bytes) => (bytes / 1024 / 1024).toFixed(0);
  const memory = process.memoryUsage();
  console.log(
    JSON.stringify({
      eventLoopDelayMs: {
        p50: delay.percentile(50) / 1e6,
        p99: delay.percentile(99) / 1e6,
        max: delay.max / 1e6,
      },
      eventLoopUtilization: elu.utilization,
      cpuUserMs: cpu.user / 1000,
      cpuSystemMs: cpu.system / 1000,
      heapUsedMb: mb(memory.heapUsed),
      rssMb: mb(memory.rss),
    }),
  );
});
```

Підключення: додай до команди `--require ./scripts/profile-hooks.js` перед `src/server.js`. Після Ctrl+C у вікні 1 з'явиться рядок JSON з цими числами.

Дві речі, які треба пам'ятати:

- Профайлер сповільнює застосунок, тому **цифри затримок з профілем не порівнюй із чистими прогонами**. Профіль показує, де витрачається час, а затримки для звіту міряй окремо, без профайлера.
- Для чесного профілю використовуй той самий набір даних і те саме навантаження, що в базовому прогоні.

### My Feedback

- Корисне: таблиця інструментів із оцінкою придатності і готові команди (`--cpu-prof`, `--heap-prof`) разом із робочим процесом у двох вікнах.
- Погоджуюся: що профіль записується лише при нормальному завершенні (Ctrl+C), тому запуск іде через `node`, а не `npm start`.
- Взяла до уваги: профайлер сповільнює застосунок, тому затримки для звіту міряємо окремо, без профілю. Перевірено на Node 22, а не 24.

## 5. Винесення модуля `tasks` у бібліотеку: аналіз і план

### Мета взаємодії

Проаналізувати `src/tasks`, визначити межу бібліотеки та порядок поступового перенесення без зміни поведінки API.

### Prompt

Допоможи винести модуль `tasks` мого Task Manager в окрему бібліотеку всередині того самого репозиторію.  
Поточна архітектура:

- Node.js 24;
- Express;
- PostgreSQL 17;
- JavaScript у застосунку;
- модулі `auth` і `tasks`;
- Modular Monolith.

Я планую використовувати npm workspaces і розмістити бібліотеку в `packages/tasks`.  
Спочатку проаналізуй поточний модуль `src/tasks` та визнач:

1. Які частини належать до бізнес-логіки.
2. Які частини залежать від Express, PostgreSQL або контексту запиту.
3. Які функції, типи та помилки потрібно перенести.
4. Які залежності мають залишитися в основному застосунку.
5. Як організувати публічний контракт бібліотеки.

Бібліотека не повинна знати про конкретні реалізації PostgreSQL, Express або AsyncLocalStorage.  
Після аналізу запропонуй структуру папок і план поступового перенесення. Не переписуй увесь модуль одразу. Пояснюй, навіщо переноситься кожен файл і як зберегти поточну поведінку API.

### AI Response

Спершу читаю код `src/tasks` і те, з чим він пов'язаний. Нічого не переписую, лише аналіз.

Нічого не змінювала, це лише аналіз коду `main`. Я прочитала `src/tasks/*`, `src/shared/errors.js`, `context.js`, `error-handler.js`, `src/auth/index.js`, `Dockerfile` і список тестів.

#### 1. Аналіз `src/tasks`

| Файл                   | Що робить                                                                                                  | Залежності                                                                                                         | Куди                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `validation.js`        | Правила: статуси, пріоритети, довжина заголовка, дата ISO, `id`                                            | `shared/errors` (`ValidationError` із HTTP-статусом 400)                                                           | **Бібліотека**, але з власною помилкою без статусу         |
| `service.js`           | Сценарії: створити, список, отримати, змінити, статус, видалити; перевірка власника; дедлайн не в минулому | `shared/errors` (`ValidationError`, `NotFound`), **`shared/context` (`requireUserId`, тобто `AsyncLocalStorage`)** | **Бібліотека**, після усунення двох прихованих залежностей |
| `repository.memory.js` | Сховище в пам'яті для тестів                                                                               | Нічого зовнішнього. Годинник `now` уже передається аргументом                                                      | **Бібліотека** (еталонна реалізація порту)                 |
| `repository.pg.js`     | SQL: `INSERT`, `SELECT … ILIKE`, `UPDATE`, `DELETE`                                                        | `db.query(sql, params, { retry })`, контракт із `shared/db.js`                                                     | **Застосунок** (реалізація порту)                          |
| `routes.js`            | Express-маршрути, `toResponse`, коди 201/204                                                               | Express, `req.body/query/params`                                                                                   | **Застосунок**                                             |
| `index.js`             | Збирає модуль: service + router                                                                            | Express через routes                                                                                               | **Застосунок** (адаптер)                                   |

#### 2. Що залежить від Express, PostgreSQL чи контексту запиту

| Залежність      | Де                                                                                                    | Як вона просочується в бізнес-логіку                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Контекст запиту | `service.js`: `requireUserId()` викликається в кожному методі                                         | Сервіс сам іде в `AsyncLocalStorage`. Це **прихована залежність**, тому без `runWithContext` не протестуєш (так і працюють поточні тести) |
| HTTP-статуси    | `ValidationError` (400), `NotFound` (404) із `shared/errors`, які успадковують `AppError` зі `status` | Бізнес-правило знає, що результат це 400 чи 404                                                                                           |
| PostgreSQL      | `repository.pg.js`                                                                                    | У сервіс не просочується, бо він працює через `tasksRepo`. Це вже готовий порт                                                            |
| Express         | `routes.js`                                                                                           | У сервіс не просочується                                                                                                                  |
| Час             | `now`                                                                                                 | Уже явна залежність із значенням за замовчуванням                                                                                         |

Висновок: до винесення треба усунути **дві** приховані залежності, `requireUserId` і HTTP-помилки. Усе інше вже розділене правильно.

Побічне спостереження: у `src/tasks/index.js` і `src/auth/index.js` є по два рядки `module.exports`, перший ніколи не діє (його перекриває другий). Це мертвий код, його можна прибрати при перенесенні.

#### 3. Що переносимо

**Функції**

- `createTasksService`.
- `createMemoryTasksRepository`.
- Валідація: `requireObject`, `parseId`, `parseDate`, `validateTitle`, `validateDescription`, `validateEnum` і константи `STATUSES`, `PRIORITIES`, `MAX_TITLE_LENGTH`, `MAX_ID`.

**Типи** (зараз їх немає, це нова робота):

- `Task`, `TaskStatus`, `TaskPriority`;
- `NewTask` (вхід для `insert`), `TaskChanges` (для `update`), `TaskFilter` (`q`, `status`, `priority`, `dueBefore`);
- **`TasksRepository`**: порт із методами `insert`, `list`, `findById`, `update`, `updateStatus`, `remove`. Його сервіс описує, а `repository.pg.js` і пам'ять реалізують;
- `TasksDependencies` і `TasksService`.

**Помилки.** Дві нові, без HTTP, зі змістовним кодом:

- `TasksValidationError` (код `VALIDATION_ERROR`);
- `TaskNotFoundError` (код `NOT_FOUND`).

Повідомлення (`'title is required'`, `'Task not found'`…) переносяться **дослівно**, інакше зміниться тіло відповіді API.

#### 4. Що лишається в застосунку

| Що                                                                         | Чому                                                                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `routes.js` і `toResponse`                                                 | HTTP-подання (прибирає `userId`, форматує відповідь)                                                                       |
| `repository.pg.js`                                                         | SQL і `pg`. Реалізує порт, а бібліотека про нього не знає                                                                  |
| **Адаптер `src/tasks/service.js`**                                         | Тонка обгортка. Підставляє `currentUserId = requireUserId` і перекладає помилки бібліотеки на `ValidationError`/`NotFound` |
| `shared/errors.js`, `error-handler.js`, `context.js`, `db.js`, `logger.js` | Інфраструктура застосунку                                                                                                  |
| `auth` і `authenticate`                                                    | Окремий модуль; залежність передається з `src/index.js`, як і зараз                                                        |
| Composition Root (`src/index.js`)                                          | Єдине місце, де вирішується, яка реалізація сховища                                                                        |

Так збережеться поточна поведінка API: клієнт отримує ті самі статуси й тіла помилок, бо переклад робить адаптер.

#### 5. Публічний контракт бібліотеки

Бібліотека експортує мало й нічого зайвого:

```ts
// @task-manager/tasks
export function createTasksService(deps: TasksDependencies): TasksService;
export function createMemoryTasksRepository(options?: { now?: () => Date }): TasksRepository;
export class TasksValidationError extends Error {
  readonly code: 'VALIDATION_ERROR';
}
export class TaskNotFoundError extends Error {
  readonly code: 'NOT_FOUND';
}
export type {
  Task,
  TaskStatus,
  TaskPriority,
  TaskFilter,
  TasksRepository,
  TasksService,
  TasksDependencies,
};

interface TasksDependencies {
  tasksRepo: TasksRepository; // порт сховища
  currentUserId: () => number; // замість AsyncLocalStorage
  now?: () => Date; // необов'язковий годинник
}
```

Допоміжні функції валідації назовні **не** експортуються: це внутрішня справа бібліотеки. Їх тестують зсередини пакета.

Формат бібліотеки. Це рішення для ADR, і від нього залежить вся збірка:

| Варіант                                                         | Плюси                                                                                          | Мінуси                                                                                |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **A. TypeScript, збирається `tsc` у `dist/` (`.js` + `.d.ts`)** | Контракт перевіряє компілятор, `.d.ts` створюється автоматично, застосунок на JS не змінюється | З'являється крок збірки (`build:lib` перед тестами й запуском), двоетапний Dockerfile |
| B. JavaScript + рукописний `.d.ts`                              | Без збірки                                                                                     | `.d.ts` легко розходиться з кодом, компілятор цього не бачить                         |

Пропоную **A**: завдання вимагає саме типізованого контракту, а гарантію дає лише компілятор.

#### 6. Структура папок

```
packages/
  tasks/
    package.json         назва @task-manager/tasks, private, без dependencies
    tsconfig.json        перевірка типів
    tsconfig.build.json  збірка в dist/
    src/
      index.ts           публічний контракт (єдина точка входу)
      types.ts           Task, TaskFilter, TasksRepository, …
      errors.ts          TasksValidationError, TaskNotFoundError
      validation.ts      правила
      service.ts         сценарії; залежності тільки через аргументи
      repository.memory.ts
    test/                unit-тести сервісу, валідації, пам'яті + boundary-тест
src/
  tasks/
    routes.js            без змін
    repository.pg.js     без змін (реалізує порт)
    service.js           адаптер: підставляє користувача й перекладає помилки
    index.js             без змін (крім прибраного мертвого рядка)
package.json             + "workspaces": ["packages/*"]
```

#### 7. План поступового перенесення

Кожен крок закінчується зеленим `make check`, окремим комітом, і API між кроками не змінюється.

| №   | Крок                                                                                                                                                              | Навіщо                                                     | Як зберегти поведінку                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | Гілка, ADR про межу модуля й про DI (спочатку рішення, потім код)                                                                                                 | Рішення фіксуються до змін                                 | Код не чіпаємо                                                                                                                                                          |
| 1   | Каркас: `packages/tasks` з порожнім `index.ts`, `workspaces`, `tsconfig`, скрипт `build:lib`                                                                      | Переконатися, що збірка й посилання `npm install` працюють | Застосунок не підключає пакет                                                                                                                                           |
| 2   | Типи й помилки (`types.ts`, `errors.ts`)                                                                                                                          | Основа контракту; жодної логіки                            | Нічого не використовує їх                                                                                                                                               |
| 3   | Перенести `validation` разом із тестами `validation.test.js` і `validation.audit.test.js`                                                                         | Найчистіша частина без зовнішніх залежностей               | Повідомлення дослівні. Адаптер перекладає `TasksValidationError` у `ValidationError`                                                                                    |
| 4   | Перенести `service`. `requireUserId()` стає `currentUserId()` з аргументу, а помилки стають помилками бібліотеки. У `src/tasks/service.js` лишається адаптер      | Усунення прихованих залежностей, головний крок             | Порядок перевірок той самий (спершу користувач, потім дані). Помилка `Unauthorized` із `currentUserId` проходить без змін. Це перевіряє `tests/integration/api.test.js` |
| 5   | Перенести `repository.memory` і його тести                                                                                                                        | Еталонна реалізація порту                                  | Інтерфейс однаковий з `repository.pg`                                                                                                                                   |
| 6   | Захист межі: правило ESLint `no-restricted-imports` для `packages/*/src` і архітектурний тест (заборонені `pg`, `express`, `async_hooks`; порожні `dependencies`) | Межу тримає автоматика, а не домовленість                  | Додаються лише перевірки                                                                                                                                                |
| 7   | Збірка й доставка: `Dockerfile` (збирання бібліотеки перед запуском), `.dockerignore`, шлях `stryker.config.json`, скрипти `pretest`/`prestart`, CI               | Бібліотека має доїхати до образу й CI                      | `npm ci`, збірка і `/ready` у контейнері                                                                                                                                |
| 8   | Документація: `spec.md` (розділи 3 і 9), `README`, ADR-и, `mutation-report.md`                                                                                    | Документи узгоджені з кодом                                | Лише текст                                                                                                                                                              |

#### Ризики, про які варто знати наперед

- **Збірка стає обов'язковою.** `npm test` і `npm start` спершу мають виконати `build:lib`, інакше `require('@task-manager/tasks')` не знайде `dist`. Це найчастіше джерело помилок на кроці 7.
- **Docker.** Зараз `COPY src` копіює лише застосунок. Бібліотеку треба або зібрати в образі, або скопіювати готову `dist`. Для цього потрібен двоетапний `Dockerfile`, бо `typescript` це dev-залежність.
- **Мутаційне тестування.** `stryker.config.json` вказує на `src/tasks/validation.js` і `service.js`. Після перенесення шляхи зміняться, а кількість мутантів теж.
- **Типи не захищають вхід.** Дані з HTTP приходять у сервіс як `unknown`, тому валідація залишається в коді.

### My Feedback

- Корисне: розбір кожного файла за залежностями. Знайдено дві приховані залежності сервісу: `requireUserId` (AsyncLocalStorage) і HTTP-помилки з `shared/errors`. Решта вже була розділена правильно.
- Погоджуюся: з адаптером у застосунку, який підставляє користувача і перекладає помилки бібліотеки, щоб відповіді API не змінилися, та з варіантом A (TypeScript, збірка в `dist/`) для ADR-0013.
- Взяла до уваги: ризики плану (збірка стає обов'язковою перед тестами й запуском, двоетапний Dockerfile, шляхи в Stryker).

## 6. Покрокова реалізація бібліотеки `@task-manager/tasks`

### Мета взаємодії

Виконати план з кроками 0-7: каркас, типи, валідація, сховище, сервіс з адаптером, захист межі, Docker і мутаційне тестування.

### Prompt

Реалізуй покроково код з поясненнями.

### AI Response

Усі кроки я реалізувала й перевірила: `npm run check` дає 164 зелені тести, а мутаційне тестування 363 з 363 вбитих. Docker-образ я змоделювала вручну (етап збірки, потім production-шар, застосунок завантажується). Реальний `docker build` покаже твій CI.

Окремо про тести: їхні ~700 рядків — це механічні зміни (імпорти, типи, `currentUserId` замість контексту), тому їх я віддаю архівом `stage-lib-tests.tgz`, а весь решту коду пишу тут.

Скрізь однаковий порядок: створи гілку, виконуй кроки по черзі, після кожного запускай `make check`.

```powershell
git checkout main
git pull
git checkout -b feat/tasks-library
```

#### Крок 0. ADR перед кодом

Рішення фіксуються до змін, бо код потім слідує за ними. Створи два файли в `adr/`: `0013-tasks-library-boundary.md` (де живе бібліотека й чому TypeScript) і `0014-tasks-library-dependency-injection.md` (як передаються залежності).

Повний текст обох у твоєму стилі (`Context`, `Considered Options`, `Decision` прозою, `Consequences` із `Good`/`Bad`, `Pros and Cons`) я підготувала в робочій копії. Ключове з кожного:

**ADR-0013.** Варіанти: папка в `src/` з ESLint, npm workspace, окремий репозиторій; формат: JS із рукописним `.d.ts` або TypeScript у `dist/`. Обрано **workspace `packages/tasks` на TypeScript**. Межу захищають правило ESLint і архітектурний тест, і обидві перевірки текстові, а не повний граф залежностей.

**ADR-0014.** Варіанти: фабрика з аргументами, клас, DI-контейнер, читання контексту всередині. Обрано **фабрику з аргументами й порт `TasksRepository`**. `currentUserId` передається функцією, бо сервіс створюється один раз, а користувач в кожного запиту інший. Вона синхронна. Помилки бібліотеки без HTTP-статусу, статус призначає адаптер.

Скажи, якщо хочеш, щоб я прописала обидва ADR повним текстом тут, як зробила для коду. Коміт:

```powershell
git add adr/0013-tasks-library-boundary.md adr/0014-tasks-library-dependency-injection.md
git commit -m "docs(adr): add ADR-0013 and ADR-0014 for tasks library"
```

#### Крок 1. Каркас бібліотеки

**Навіщо.** Спочатку перевіряємо, що збірка й посилання працюють, поки в пакеті немає логіки. Якщо щось не так, шукати доведеться лише в налаштуваннях.

```powershell
npm install -D typescript typescript-eslint @types/node
mkdir packages\tasks\src, packages\tasks\test
```

**`packages/tasks/package.json`.** `private: true` не дозволяє опублікувати пакет випадково. `main` і `types` вказують на зібране в `dist`. Поля `dependencies` немає навмисно: це й перевіряє тест межі.

```json
{
  "name": "@task-manager/tasks",
  "version": "1.0.0",
  "private": true,
  "description": "Бізнес-логіка завдань Task Manager без залежностей від Express, PostgreSQL і контексту запиту",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"],
  "scripts": {
    "build": "tsc -p tsconfig.build.json && node ../../scripts/rewrite-dts-imports.js dist",
    "typecheck": "tsc -p tsconfig.json"
  },
  "engines": { "node": ">=24" }
}
```

**`packages/tasks/tsconfig.json`** (лише перевірка типів, нічого не створює). `strict` вмикає суворі перевірки. `erasableSyntaxOnly` забороняє `enum` і параметри-властивості, які Node не вміє «стерти» під час запуску тестів напряму.

```json
{
  "compilerOptions": {
    "target": "es2023",
    "module": "esnext",
    "moduleResolution": "bundler",
    "lib": ["es2023"],
    "types": ["node"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "test"]
}
```

**`packages/tasks/tsconfig.build.json`** (збірка в `dist`). `rewriteRelativeImportExtensions` замінює в `.js` імпорти `./x.ts` на `./x.js`. Застосунок на CommonJS отримує звичайний JavaScript.

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "rewriteRelativeImportExtensions": true,
    "verbatimModuleSyntax": false,
    "allowImportingTsExtensions": false,
    "noEmit": false,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

**`scripts/rewrite-dts-imports.js`.** Проблема: у файлах `.d.ts` залишаються імпорти `./types.ts`, які споживач без спеціального налаштування не прочитає. Скрипт замінює їх на `.js`.

```js
// tsc залишає у файлах .d.ts відносні імпорти з розширенням .ts (./types.ts).
// Споживач без allowImportingTsExtensions їх не прочитає, тому замінюємо на .js.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.argv[2] ?? 'dist');

function walk(current) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith('.d.ts')) {
      const source = fs.readFileSync(full, 'utf8');
      const fixed = source.replace(/(from\s+['"]\.{1,2}\/[^'"]*?)\.ts(['"])/g, '$1.js$2');
      if (fixed !== source) {
        fs.writeFileSync(full, fixed);
      }
    }
  }
}

walk(dir);
```

**`packages/tasks/src/index.ts`** (поки порожній):

```ts
export {};
```

**Кореневий `package.json`.** Додай `workspaces`, `typecheck` і `build:lib`, а в `lint` допиши перевірку типів (існуючий `eslint .` лишається):

```json
"lint": "eslint . && npm run typecheck",
"typecheck": "npm run typecheck -w @task-manager/tasks",
"build:lib": "npm run build -w @task-manager/tasks",
```

і в кінець файлу (поза `scripts`):

```json
"workspaces": ["packages/*"]
```

**Перевірка:**

```powershell
npm install
Get-Item node_modules\@task-manager\tasks | Format-List LinkType, Target
npm run build:lib
npm run typecheck
```

Має з'явитися посилання `node_modules/@task-manager/tasks → packages/tasks` і файли в `packages/tasks/dist`.

Коміт: `build(tasks): add packages/tasks workspace skeleton`

#### Крок 2. Типи й помилки

**Навіщо.** Це основа контракту: жодної логіки, тому ризику для поведінки немає. Головне тут порт `TasksRepository`: його описує бібліотека, а реалізують PostgreSQL і пам'ять.

**`packages/tasks/src/types.ts`:**

```ts
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  userId: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  deadline: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Перевірені дані для створення завдання. */
export interface NewTask {
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  deadline?: Date | null;
}

/** Перевірені зміни: присутні лише поля, які треба оновити. */
export interface TaskChanges {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  deadline?: Date;
}

export interface TaskFilter {
  q?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueBefore?: Date;
}

/**
 * Порт сховища. Його описує бібліотека, а реалізують PostgreSQL і пам'ять.
 * Усі методи приймають userId першим аргументом: власника перевіряє сховище.
 */
export interface TasksRepository {
  insert(userId: number, task: NewTask): Promise<Task>;
  list(userId: number, filter?: TaskFilter): Promise<Task[]>;
  findById(userId: number, id: number): Promise<Task | null>;
  update(userId: number, id: number, changes: TaskChanges): Promise<Task | null>;
  updateStatus(userId: number, id: number, status: TaskStatus): Promise<Task | null>;
  remove(userId: number, id: number): Promise<boolean>;
}

export interface TasksDependencies {
  tasksRepo: TasksRepository;
  /** Хто виконує операцію. Синхронна, бо сервіс очікує число, а не Promise. */
  currentUserId: () => number;
  /** Годинник для перевірки дедлайну. За замовчуванням системний. */
  now?: () => Date;
}

/** Вхідні дані приходять ззовні (HTTP), тому типізовані як unknown: їх перевіряє валідація. */
export interface TasksService {
  create(input: unknown): Promise<Task>;
  list(query?: unknown): Promise<Task[]>;
  get(id: unknown): Promise<Task>;
  update(id: unknown, patch: unknown): Promise<Task>;
  setStatus(id: unknown, status: unknown): Promise<Task>;
  remove(id: unknown): Promise<void>;
}
```

**`packages/tasks/src/errors.ts`.** Помилки несуть `code`, але не `status`: HTTP не їхня справа.

```ts
/** Помилки бібліотеки не знають про HTTP: лише змістовний код. Статус призначає застосунок. */
export class TasksValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';

  constructor(message = 'Invalid data') {
    super(message);
    this.name = 'TasksValidationError';
  }
}

export class TaskNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(message = 'Task not found') {
    super(message);
    this.name = 'TaskNotFoundError';
  }
}
```

Перевірка: `npm run typecheck`. Коміт: `feat(tasks): add types, repository port and library errors`

#### Крок 3. Валідація

**Навіщо.** Найчистіша частина: вона ні від чого не залежить. Поведінка зберігається, бо логіка й повідомлення перенесені **дослівно**, змінився лише тип помилки.

**`packages/tasks/src/validation.ts`:**

```ts
import { TasksValidationError } from './errors.ts';

export const STATUSES = ['todo', 'in_progress', 'done'] as const;
export const PRIORITIES = ['low', 'medium', 'high'] as const;
export const MAX_TITLE_LENGTH = 255;
export const MAX_ID = 2147483647;
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

export function requireObject(value: unknown): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TasksValidationError('request body must be a JSON object');
  }
  return value as Record<string, unknown>;
}

export function parseId(value: unknown): number {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TasksValidationError('id must be a positive integer');
  }
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_ID) {
    throw new TasksValidationError('id must be a positive integer');
  }
  return Number(text);
}

function existsInCalendar(match: RegExpExecArray): boolean {
  const [
    year = 0,
    month = 0,
    day = 0,
    hour = 0,
    minute = 0,
    second = 0,
    offsetHour = 0,
    offsetMinute = 0,
  ] = match.slice(1).map((part) => Number(part ?? 0));
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  return (
    calendarDay.getUTCMonth() === month - 1 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59
  );
}

export function parseDate(value: unknown, field: string): Date {
  const match = typeof value === 'string' ? ISO_PATTERN.exec(value) : null;
  if (!match || !existsInCalendar(match)) {
    throw new TasksValidationError(`${field} must be an ISO 8601 date`);
  }
  return new Date(value as string);
}

export function validateTitle(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TasksValidationError('title is required');
  }
  const title = value.trim();
  const length = Array.from(title).length;
  if (length === 0 || length > MAX_TITLE_LENGTH) {
    throw new TasksValidationError(`title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  return title;
}

export function validateDescription(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TasksValidationError('description must be a string');
  }
  return value;
}

export function validateEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (!allowed.includes(value as T)) {
    throw new TasksValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}
```

**Тести.** Розпакуй архів `stage-lib-tests.tgz` (команда нижче) і перенеси старі тести:

```powershell
tar -xzf "$env:USERPROFILE\Downloads\stage-lib-tests.tgz" -C .
git rm tests/unit/validation.test.js tests/unit/validation.audit.test.js
node --test packages/tasks/test/validation.test.ts packages/tasks/test/validation.audit.test.ts
```

Має бути `# tests 33`, `# fail 0`. Попередження `MODULE_TYPELESS_PACKAGE_JSON` нешкідливе.

Коміт: `refactor(tasks): move validation into library`

#### Крок 4. Сховище в пам'яті

**Навіщо.** Воно не залежить від нічого зовнішнього, а сервісні тести нижче використовують його. Тому воно раніше за сервіс, не після, як було в плані. Єдина зміна відносно JS: `sort` порівнює `getTime()`, бо TypeScript не дозволяє віднімати дати.

**`packages/tasks/src/repository.memory.ts`:**

```ts
import type { Task, TasksRepository } from './types.ts';

export interface MemoryRepositoryOptions {
  now?: () => Date;
}

export function createMemoryTasksRepository({
  now = () => new Date(),
}: MemoryRepositoryOptions = {}): TasksRepository {
  const tasks = new Map<number, Task>();
  let nextId = 1;

  const copy = (task: Task): Task => ({ ...task });

  function findOwned(userId: number, id: number): Task | null {
    const task = tasks.get(id);
    return task && task.userId === userId ? task : null;
  }

  return {
    async insert(userId, { title, description, priority, deadline }) {
      const timestamp = now();
      const task: Task = {
        id: nextId++,
        userId,
        title,
        description: description ?? null,
        status: 'todo',
        priority: priority ?? 'medium',
        deadline: deadline ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      tasks.set(task.id, task);
      return copy(task);
    },

    async list(userId, { q, status, priority, dueBefore } = {}) {
      const needle = q === undefined ? undefined : q.toLowerCase();
      return [...tasks.values()]
        .filter((task) => task.userId === userId)
        .filter((task) => needle === undefined || task.title.toLowerCase().includes(needle))
        .filter((task) => status === undefined || task.status === status)
        .filter((task) => priority === undefined || task.priority === priority)
        .filter(
          (task) =>
            dueBefore === undefined || (task.deadline !== null && task.deadline <= dueBefore),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
        .map(copy);
    },

    async findById(userId, id) {
      const task = findOwned(userId, id);
      return task ? copy(task) : null;
    },

    async update(userId, id, changes) {
      const task = findOwned(userId, id);
      if (!task) {
        return null;
      }
      task.title = changes.title ?? task.title;
      task.description = changes.description ?? task.description;
      task.priority = changes.priority ?? task.priority;
      task.deadline = changes.deadline ?? task.deadline;
      task.updatedAt = now();
      return copy(task);
    },

    async updateStatus(userId, id, status) {
      const task = findOwned(userId, id);
      if (!task) {
        return null;
      }
      task.status = status;
      task.updatedAt = now();
      return copy(task);
    },

    async remove(userId, id) {
      return findOwned(userId, id) ? tasks.delete(id) : false;
    },
  };
}
```

```powershell
git rm tests/unit/tasks-repository.memory.test.js
node --test packages/tasks/test/repository.memory.test.ts
```

Коміт: `refactor(tasks): move in-memory repository into library`

#### Крок 5. Сервіс і адаптер (головний крок)

**Навіщо.** Тут прибираються дві приховані залежності. `requireUserId()` стає `currentUserId()` з аргументу, а помилки з HTTP-статусом стають помилками бібліотеки. Порядок перевірок той самий: спершу користувач, потім дані. Тому, наприклад, запит без сесії і з порожнім тілом, як і раніше, дає `UNAUTHORIZED`, а не `VALIDATION_ERROR`.

**`packages/tasks/src/service.ts`:**

```ts
import { TaskNotFoundError, TasksValidationError } from './errors.ts';
import type { NewTask, TaskChanges, TaskFilter, TasksDependencies, TasksService } from './types.ts';
import {
  PRIORITIES,
  STATUSES,
  parseDate,
  parseId,
  requireObject,
  validateDescription,
  validateEnum,
  validateTitle,
} from './validation.ts';

export function createTasksService({
  tasksRepo,
  currentUserId,
  now = () => new Date(),
}: TasksDependencies): TasksService {
  async function requireTask(userId: number, id: number) {
    const task = await tasksRepo.findById(userId, id);
    if (!task) {
      throw new TaskNotFoundError();
    }
    return task;
  }

  return {
    async create(input) {
      const userId = currentUserId();
      const body = requireObject(input);

      const title = validateTitle(body.title);
      const description =
        body.description === undefined || body.description === null
          ? null
          : validateDescription(body.description);
      const newTask: NewTask = { title, description, deadline: null };
      if (body.priority !== undefined) {
        newTask.priority = validateEnum(body.priority, PRIORITIES, 'priority');
      }

      if (body.deadline !== undefined && body.deadline !== null) {
        const deadline = parseDate(body.deadline, 'deadline');
        if (deadline < now()) {
          throw new TasksValidationError('deadline must not be in the past');
        }
        newTask.deadline = deadline;
      }

      return tasksRepo.insert(userId, newTask);
    },

    async list(query) {
      const userId = currentUserId();
      const params = (query ?? {}) as Record<string, unknown>;
      const filters: TaskFilter = {};

      if (params.q !== undefined) {
        if (typeof params.q !== 'string') {
          throw new TasksValidationError('q must be a string');
        }
        const text = params.q.trim();
        if (text.length > 0) {
          filters.q = text;
        }
      }
      if (params.status !== undefined) {
        filters.status = validateEnum(params.status, STATUSES, 'status');
      }
      if (params.priority !== undefined) {
        filters.priority = validateEnum(params.priority, PRIORITIES, 'priority');
      }
      if (params.due_before !== undefined) {
        filters.dueBefore = parseDate(params.due_before, 'due_before');
      }

      return tasksRepo.list(userId, filters);
    },

    async get(id) {
      const userId = currentUserId();
      return requireTask(userId, parseId(id));
    },

    async update(id, patch) {
      const userId = currentUserId();
      const taskId = parseId(id);
      const body = requireObject(patch);
      const changes: TaskChanges = {};

      if (body.title !== undefined) {
        changes.title = validateTitle(body.title);
      }
      if (body.description !== undefined) {
        changes.description = validateDescription(body.description);
      }
      if (body.priority !== undefined) {
        changes.priority = validateEnum(body.priority, PRIORITIES, 'priority');
      }
      if (body.deadline !== undefined) {
        changes.deadline = parseDate(body.deadline, 'deadline');
      }
      if (Object.keys(changes).length === 0) {
        throw new TasksValidationError('no fields to update');
      }

      const task = await tasksRepo.update(userId, taskId, changes);
      if (!task) {
        throw new TaskNotFoundError();
      }
      return task;
    },

    async setStatus(id, status) {
      const userId = currentUserId();
      const taskId = parseId(id);
      const validStatus = validateEnum(status, STATUSES, 'status');

      const task = await tasksRepo.updateStatus(userId, taskId, validStatus);
      if (!task) {
        throw new TaskNotFoundError();
      }
      return task;
    },

    async remove(id) {
      const userId = currentUserId();
      const removed = await tasksRepo.remove(userId, parseId(id));
      if (!removed) {
        throw new TaskNotFoundError();
      }
    },
  };
}
```

**`packages/tasks/src/index.ts`** — публічний контракт (усе, чого тут немає, внутрішнє; функції валідації назовні не виходять):

```ts
// Публічний контракт бібліотеки: усе, що не експортовано тут, є внутрішнім.
export { createTasksService } from './service.ts';
export { createMemoryTasksRepository } from './repository.memory.ts';
export type { MemoryRepositoryOptions } from './repository.memory.ts';
export { TasksValidationError, TaskNotFoundError } from './errors.ts';
export type {
  NewTask,
  Task,
  TaskChanges,
  TaskFilter,
  TaskPriority,
  TaskStatus,
  TasksDependencies,
  TasksRepository,
  TasksService,
} from './types.ts';
```

**Адаптер `src/tasks/service.js`** (замінює старий файл повністю). Він зберігає поточну поведінку API: підставляє `requireUserId` як `currentUserId` і перекладає лише два типи помилок. `Unauthorized` і помилки БД проходять без змін. Оригінал лишається в `cause`. Ім'я `createTasksService` те саме, тому наявні інтеграційні тести працюють без змін.

```js
const {
  createTasksService: createLibraryService,
  TasksValidationError,
  TaskNotFoundError,
} = require('@task-manager/tasks');
const { ValidationError, NotFound } = require('../shared/errors');
const { requireUserId } = require('../shared/context');

const METHODS = ['create', 'list', 'get', 'update', 'setStatus', 'remove'];

// Помилки бібліотеки не мають HTTP-статусу. Тут вони стають помилками застосунку,
// тому відповіді API (статус, code, message) лишаються такими, як були до винесення.
function toAppError(error) {
  const mapped =
    error instanceof TasksValidationError
      ? new ValidationError(error.message)
      : error instanceof TaskNotFoundError
        ? new NotFound(error.message)
        : null;
  if (!mapped) {
    return error; // зокрема Unauthorized із requireUserId та помилки БД
  }
  mapped.cause = error;
  return mapped;
}

function createTasksService({ tasksRepo, now }) {
  const service = createLibraryService({ tasksRepo, currentUserId: requireUserId, now });
  return Object.fromEntries(
    METHODS.map((method) => [
      method,
      async (...args) => {
        try {
          return await service[method](...args);
        } catch (error) {
          throw toAppError(error);
        }
      },
    ]),
  );
}

module.exports = { createTasksService };
```

**`src/tasks/repository.memory.js`** (замість старої реалізації один рядок, щоб старі імпорти не зламалися):

```js
// Сховище в пам'яті живе в бібліотеці. Цей файл лишає старий шлях імпорту для застосунку й тестів.
const { createMemoryTasksRepository } = require('@task-manager/tasks');

module.exports = { createMemoryTasksRepository };
```

**`src/tasks/index.js`** (прибрано мертвий перший `module.exports`, який ніколи не діяв):

```js
const { createTasksService } = require('./service');
const { createTasksRouter } = require('./routes');
const { createMemoryTasksRepository } = require('./repository.memory');
const { createPgTasksRepository } = require('./repository.pg');

function createTasksModule({ tasksRepo, authenticate }) {
  const service = createTasksService({ tasksRepo });
  return { router: createTasksRouter({ tasks: service, authenticate }) };
}

module.exports = { createTasksModule, createMemoryTasksRepository, createPgTasksRepository };
```

**Прибрати старе й перенести тести сервісу:**

```powershell
git rm src/tasks/validation.js tests/unit/tasks-service.test.js tests/unit/tasks-service.boundaries.test.js
```

Файл `src/tasks/repository.pg.js` і `routes.js` не змінюються: SQL і Express лишаються в застосунку.

**Новий тест адаптера `tests/unit/tasks-adapter.test.js`.** Він перевіряє саме те, що клієнт API не помітить змін: статуси, коди й повідомлення збереглися, `Unauthorized` не перекладається, невідома помилка проходить крізь адаптер.

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runWithContext } = require('../../src/shared/context');
const { ValidationError, NotFound, Unauthorized } = require('../../src/shared/errors');
const { createTasksService } = require('../../src/tasks/service');
const { createMemoryTasksRepository } = require('../../src/tasks/repository.memory');

function setup() {
  const tasks = createTasksService({ tasksRepo: createMemoryTasksRepository() });
  const asUser = (fn) => runWithContext({ requestId: 'test', userId: 1 }, fn);
  return { tasks, asUser };
}

test('помилка валідації бібліотеки стає ValidationError зі статусом 400', async () => {
  const { tasks, asUser } = setup();

  await assert.rejects(
    asUser(() => tasks.create({ title: '' })),
    (error) =>
      error instanceof ValidationError &&
      error.status === 400 &&
      error.code === 'VALIDATION_ERROR' &&
      error.message === 'title must be 1-255 characters',
  );
});

test('TaskNotFoundError бібліотеки стає NotFound зі статусом 404', async () => {
  const { tasks, asUser } = setup();

  await assert.rejects(
    asUser(() => tasks.get(999)),
    (error) =>
      error instanceof NotFound &&
      error.status === 404 &&
      error.code === 'NOT_FOUND' &&
      error.message === 'Task not found',
  );
});

test('оригінальна помилка бібліотеки зберігається в cause', async () => {
  const { tasks, asUser } = setup();

  const error = await asUser(() => tasks.get(999)).catch((caught) => caught);

  assert.equal(error.cause.name, 'TaskNotFoundError');
});

test('без користувача в контексті будь-яка операція дає Unauthorized без перекладу', async () => {
  const { tasks } = setup();

  for (const call of [
    () => tasks.create({ title: 'A' }),
    () => tasks.list({}),
    () => tasks.get(1),
    () => tasks.update(1, { title: 'B' }),
    () => tasks.setStatus(1, 'done'),
    () => tasks.remove(1),
  ]) {
    await assert.rejects(call(), (error) => error instanceof Unauthorized && error.status === 401);
  }
});

test('невідома помилка сховища проходить крізь адаптер без змін', async () => {
  const failure = new Error('db is down');
  const tasksRepo = {
    ...createMemoryTasksRepository(),
    findById: async () => Promise.reject(failure),
  };
  const tasks = createTasksService({ tasksRepo });

  await assert.rejects(
    runWithContext({ requestId: 'test', userId: 1 }, () => tasks.get(1)),
    (error) => error === failure,
  );
});
```

**Скрипти в кореневому `package.json`.** Бібліотека має бути зібрана перед тестами й запуском. npm сам викликає `pre…`-скрипти:

```json
"pretest": "npm run build:lib",
"test": "node --env-file-if-exists=.env --test --test-concurrency=1 \"tests/**/*.test.js\" \"packages/*/test/**/*.test.ts\"",
"precoverage": "npm run build:lib",
"coverage": "node --env-file-if-exists=.env --test --test-concurrency=1 --experimental-test-coverage \"tests/**/*.test.js\" \"packages/*/test/**/*.test.ts\"",
"build": "npm run build:lib && node -e \"require('./src/index')\"",
"prestart": "npm run build:lib",
```

(`test`, `coverage` і `build` замінюють свої старі рядки, `pretest`, `precoverage` і `prestart` нові.)

**Перевірка:**

```powershell
make test
```

Має бути зелено, 160 тестів і більше. Найважливіше: **наявні інтеграційні й E2E-тести (`tests/integration/api.test.js`, `tests/e2e/user-journey.test.js`) я не чіпала**. Їхній зелений результат і є доказом, що API не змінився.

Коміт: `refactor(tasks): inject current user and translate errors in adapter`

#### Крок 6. Захист межі

**Навіщо.** Бібліотека «не знає» про `pg` і Express лише доти, доки хтось не додасть імпорт. Межу тримає автоматика, а не домовленість.

**ESLint.** У `eslint.config.js` угорі додай:

```js
const tseslint = require('typescript-eslint');
```

а перед рядком `{ ignores: [...] }` встав два блоки й онови `ignores`. Перший блок забороняє в `packages/*/src` усе, окрім `./файл.ts`. Другий лише підключає TypeScript-парсер для тестів. Правила `no-undef` і `no-unused-vars` вимкнено для `.ts`, їх замінюють TypeScript і `@typescript-eslint/no-unused-vars`.

```js
  {
    // Бібліотека може імпортувати лише власні файли (./файл.ts): ні pg, ні express, ні node:*, ні ../
    files: ['packages/*/src/**/*.ts'],
    languageOptions: { parser: tseslint.parser, sourceType: 'module' },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\./).+',
              message:
                'Бібліотека імпортує лише власні файли (./файл.ts). Зовнішні залежності передаються через DI (ADR-0014).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/*/test/**/*.ts'],
    languageOptions: { parser: tseslint.parser, sourceType: 'module' },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
    },
  },
  { ignores: ['node_modules/', 'coverage/', 'dist/', 'packages/*/dist/'] },
```

Старий рядок `{ ignores: ['node_modules/', 'coverage/', 'dist/'] }` видали, він замінений останнім рядком вище.

**Архітектурний тест `packages/tasks/test/boundary.test.ts`.** Він перевіряє три речі: усі імпорти вказують на файли поруч, у коді (без коментарів) немає заборонених слів, у `package.json` немає `dependencies`. Це страховка на випадок, якщо правило ESLint вимкнуть.

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Архітектурний тест межі: бібліотека не залежить від застосунку та інфраструктури.
const root = join(import.meta.dirname, '..');
const srcDir = join(root, 'src');
const files = readdirSync(srcDir).filter((name) => name.endsWith('.ts'));

function readCode(name: string): string {
  return readFileSync(join(srcDir, name), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

test('у бібліотеці є вихідні файли для перевірки', () => {
  assert.ok(files.length >= 5);
});

test('усі імпорти вказують лише на файли поруч (./файл.ts)', () => {
  for (const name of files) {
    const specifiers = [...readCode(name).matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(
      (match) => match[1],
    );
    for (const specifier of specifiers) {
      assert.match(specifier ?? '', /^\.\/[\w.-]+\.ts$/, `${name} імпортує "${specifier}"`);
    }
  }
});

test('код не згадує Express, PostgreSQL, AsyncLocalStorage і process.env', () => {
  const forbidden = [/\bpg\b/, /\bexpress\b/i, /async_hooks/, /AsyncLocalStorage/, /process\.env/];
  for (const name of files) {
    const code = readCode(name);
    for (const pattern of forbidden) {
      assert.doesNotMatch(code, pattern, `${name} містить ${pattern}`);
    }
  }
});

test('package.json бібліотеки не має dependencies і peerDependencies', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);
});
```

**Перевірка «від противного»** (я її виконала: лінт і тест падають, а після повернення файла все зелене):

```powershell
npm run lint
# тимчасово додай першим рядком у packages/tasks/src/service.ts: import pg from 'pg';
npm run lint
node --test packages/tasks/test/boundary.test.ts
git restore packages/tasks/src/service.ts   # якщо файл уже закомічений
```

Не коміть цю тимчасову зміну. Після `git restore` (або видалення рядка) знову `npm run lint` має пройти.

Коміт: `build(tasks): enforce library boundary with eslint and architecture test`

#### Крок 7. Docker і мутаційне тестування

**Навіщо Docker.** Збірка бібліотеки потребує `typescript` (dev-залежність), а в фінальному образі dev-залежностей немає. Тому два етапи: перший збирає `dist`, другий копіює лише готовий результат.

**`Dockerfile`**: заміни перші рядки до `COPY src ./src` на (решта файла без змін):

```dockerfile
# Етап 1: збираємо бібліотеку з TypeScript (потрібен typescript, тобто dev-залежності)
FROM node:24-slim AS build-lib
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/tasks/package.json packages/tasks/package.json
RUN npm ci --ignore-scripts
COPY scripts/rewrite-dts-imports.js scripts/rewrite-dts-imports.js
COPY packages ./packages
RUN npm run build:lib

# Етап 2: фінальний образ лише з production-залежностями та зібраною бібліотекою
FROM node:24-slim
LABEL org.opencontainers.image.source="https://github.com/MariaVnr/task-manager"

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/tasks/package.json packages/tasks/package.json
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build-lib /app/packages/tasks/dist ./packages/tasks/dist

COPY src ./src
```

`COPY packages/tasks/package.json` перед `npm ci` потрібен, щоб npm знав про workspace й створив посилання.

**`.dockerignore`**: допиши в кінець, щоб локально зібрана `dist` не потрапила в образ (її збирає перший етап):

```
packages/*/dist
packages/*/node_modules
```

**`stryker.config.json`**: заміни два списки.

```json
"testFiles": [
  "packages/tasks/test/validation.test.ts",
  "packages/tasks/test/validation.audit.test.ts",
  "packages/tasks/test/service.test.ts",
  "packages/tasks/test/service.boundaries.test.ts",
  "tests/unit/auth-service.test.js",
  "tests/unit/auth-service.boundaries.test.js"
],
```

```json
"mutate": ["packages/tasks/src/validation.ts", "packages/tasks/src/service.ts", "src/auth/service.js"],
```

**Перевірка:**

```powershell
docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -t task-manager:local .
make mutation
```

У мене мутаційний прогін дав **363 мутанти (258 бібліотека, 105 auth), усі вбиті, 100 %**.

### My Feedback

- Корисне: порядок кроків із окремим комітом на кожен і зеленим `make check` між ними; наявні інтеграційні й E2E-тести не змінювалися, і їхній зелений результат доводить незмінність API.
- Погоджуюся: що межу бібліотеки тримають два незалежні механізми, правило ESLint і архітектурний тест.
- Взяла до уваги: тести (~700 рядків механічних змін) передано архівом `stage-lib-tests.tgz`, решту коду написано у відповіді. Docker-образ перевірено лише вручну, реальний `docker build` покаже CI.

## 7. Dependency Injection для `@task-manager/tasks`

### Мета взаємодії

Переконатися, що бібліотека отримує всі залежності через фабрику й не імпортує конкретні реалізації, без DI-контейнера.

### Prompt

Промпт: Допоможи реалізувати Dependency Injection для бібліотеки `@task-manager/tasks`.  
Потрібно, щоб бібліотека не імпортувала конкретні реалізації своїх залежностей.  
Зараз їй потрібні:

- сховище завдань (`TasksRepository`);
- функція отримання ID поточного користувача (`currentUserId`);
- годинник (`now`).

Планую використовувати фабрику `createTasksService({ tasksRepo, currentUserId, now })` без стороннього DI-контейнера. Пояснюй кожне рішення. Перевір, щоб бібліотека не імпортувала код із `src/shared`, `src/tasks`, Express або PostgreSQL. Не додавай DI-контейнер, якщо звичайної фабрики достатньо.

### AI Response

Нижче те, що змінюється для DI, і причини кожного рішення. Усе перевірено: `npm run check` дає 191 тест, 0 помилок (Prettier, ESLint і `tsc` теж проходять).

#### 1. Що вже було і чого не вистачало

Фабрика `createTasksService({ tasksRepo, currentUserId, now })` у бібліотеці вже існувала. Порт `TasksRepository` теж описаний у самій бібліотеці (`types.ts`). Конкретні реалізації підставляє застосунок: `src/index.js` викликає `createTasksModule`, а той створює адаптер, який передає `requireUserId` як `currentUserId`.

Я знайшов чотири прогалини:

1. Фабрику не перевіряли під час виконання. Застосунок на JavaScript, тож `tsc` його не захищає. Якщо забути передати `tasksRepo`, помилка з'явилась би лише при першому HTTP-запиті, а не на старті.
2. Не було тестів саме на DI: що `currentUserId` читається щоразу, що два сервіси не ділять стан, що помилки сховища не змінюються.
3. Не було перевірки, що памʼять і PostgreSQL поводяться однаково за портом. Інакше «підмінюваність» залежностей лише на словах.
4. Тест меж перевіряв лише вихідники `src`, а не зібраний `dist`, який ти реально підключаєш.

#### 2. Чому звичайної фабрики достатньо

DI-контейнер я не додавав, і ось чому:

- залежностей три, і всі передаються явно;
- збирання відбувається в одному місці, у Composition Root (`src/index.js`);
- немає життєвих циклів (singleton, scoped), які контейнер мав би вирішувати;
- явні аргументи легко читати, а при зміні сигнатури TypeScript одразу показує, що зламалось.

Контейнер має сенс, коли залежностей десятки, є ланцюжки (A потребує B, B потребує C) і треба керувати часом життя. Тут цього немає.

#### 3. Рішення по кожній залежності

- **`tasksRepo`** описаний портом, який належить бібліотеці. Бібліотека визначає, що їй потрібно, а PostgreSQL чи памʼять лише підлаштовуються. Це і є інверсія залежностей.
- **`currentUserId`** це синхронна функція, а не число. Вона викликається на кожній операції і не кешується: один і той самий сервіс обслуговує різних користувачів. Якби ми передали число, довелось би створювати сервіс на кожен запит. Функція синхронна, бо `requireUserId` читає контекст запиту без `await`.
- **`now`** необовʼязковий, за замовчуванням `() => new Date()`. У тестах підставляється фіксований час, у продакшені нічого передавати не треба. Годинник читається лише тоді, коли в завдання є `deadline`.

#### 4. Код

##### 4.1. Перевірка залежностей у фабриці

Це `packages/tasks/src/service.ts`. Перелік методів порту записаний з `satisfies readonly (keyof TasksRepository)[]`. Якщо в порту зʼявиться новий метод, а в переліку його не буде, TypeScript це покаже. Помилка конфігурації це `TypeError`, а не `TasksValidationError`. Тому вона ніколи не перетвориться на HTTP 400: це помилка програміста, а не користувача.

```ts
const REPOSITORY_METHODS = [
  'insert',
  'list',
  'findById',
  'update',
  'updateStatus',
  'remove',
] as const satisfies readonly (keyof TasksRepository)[];

function assertDependencies(dependencies: TasksDependencies): void {
  if (dependencies === null || typeof dependencies !== 'object') {
    throw new TypeError('createTasksService: dependencies object is required');
  }
  const { tasksRepo, currentUserId, now } = dependencies;
  for (const method of REPOSITORY_METHODS) {
    if (typeof tasksRepo?.[method] !== 'function') {
      throw new TypeError(`createTasksService: tasksRepo.${method} must be a function`);
    }
  }
  if (typeof currentUserId !== 'function') {
    throw new TypeError('createTasksService: currentUserId must be a function');
  }
  if (now !== undefined && typeof now !== 'function') {
    throw new TypeError('createTasksService: now must be a function');
  }
}

export function createTasksService(dependencies: TasksDependencies): TasksService {
  assertDependencies(dependencies);
  const { tasksRepo, currentUserId, now = () => new Date() } = dependencies;
  // ... решта без змін
}
```

##### 4.2. Тести DI

Файл `packages/tasks/test/di.test.ts` містить 10 тестів на зазначені вище властивості. Окремо я додав у `service.boundaries.test.ts` шпигунське сховище на основі `createMemoryTasksRepository()`, щоб воно відповідало типу порту без `as unknown as`. У `stryker.config.json` цей тест додано до списку.

##### 4.3. Контрактний тест порту

Файл `tests/integration/tasks-repository.contract.test.js` (16 тестів) запускає одні й ті самі перевірки для `[memory]` і `[postgres]`: значення за замовчуванням, ізоляцію між користувачами, порядок, фільтр `q` (кирилиця, `%`, `_`), комбінації фільтрів, часткове оновлення. Я навмисно зламав memory-реалізацію (регістр у `q`), і тест `[memory]` упав, а `[postgres]` лишився зеленим. Тобто тест справді ловить розбіжності. Після відкату все 16/16.

##### 4.4. Межі бібліотеки

У `boundary.test.ts` заборонено `pg`, `express`, `async_hooks`, `AsyncLocalStorage`, `process.env`, `src/shared`, `src/tasks`. Додано перевірку зібраного `dist`: там дозволені лише `require("./x.js")` і `from './x.js'`. `package.json` бібліотеки не має `dependencies` і `peerDependencies`.

#### 5. Перевірка заборонених імпортів

Я тимчасово додавав у бібліотеку файл з кожним забороненим імпортом. ESLint (`no-restricted-imports`) кожного разу видавав помилку:

| Імпорт                        | Результат |
| ----------------------------- | --------- |
| `../../../src/shared/context` | помилка   |
| `../../../src/tasks/service`  | помилка   |
| `express`                     | помилка   |
| `pg`                          | помилка   |
| `node:async_hooks`            | помилка   |

Тимчасовий файл видалено.

Ще раз перевірити в PowerShell можна так (порожній вивід означає «чисто»):

```powershell
Select-String -Path packages\tasks\src\*.ts -Pattern "from '(?!\./)"
Select-String -Path packages\tasks\src\*.ts -Pattern "src/shared|src/tasks|express|'pg'|async_hooks|process\.env"
```

Мутаційне тестування після змін: 399 мутантів (було 363, нові зʼявились від `assertDependencies`), усі вбиті, 100 %. Після Stryker треба видаляти `.stryker-tmp`, інакше ESLint скаржиться на його файли. Така папка вже в `.gitignore` і `.prettierignore`, а в ESLint її немає. Я не стала це змінювати, бо ти не просила.

### My Feedback

- Корисне: пояснення, чому достатньо фабрики (три залежності, один Composition Root, немає життєвих циклів), і окреме рішення по кожній залежності.
- Погоджуюся: що `currentUserId` це синхронна функція, яка читається на кожній операції, а помилка конфігурації це `TypeError`, а не помилка валідації, тож ніколи не стане відповіддю 400.
- Взяла до уваги: контрактний тест виконує однакові перевірки для памʼяті й PostgreSQL; заборонені імпорти перевірено ESLint, архітектурним тестом і командами `Select-String`.

## 8. Переведення бібліотеки на TypeScript

### Мета взаємодії

Перевести лише бібліотеку на TypeScript, залишивши застосунок на JavaScript і CommonJS, і зрозуміти роль `tsconfig.json`, `package.json`, `.d.ts` та `dist`.

### Prompt

Промпт: Допоможи перевести бібліотеку `@task-manager/tasks` на TypeScript, залишивши основний Node.js-застосунок на JavaScript і CommonJS. Спочатку перевір поточні версії Node.js, TypeScript, package.json і структуру workspace. Не переводь весь застосунок на TypeScript — змінюється лише бібліотека.
Поясни призначення tsconfig.json, package.json, файлів `.d.ts` та результатів компіляції. Перевір, щоб зібрана бібліотека справді працювала в наявному застосунку.

### AI Response

#### Крок 0. Перевірка поточного стану

Версії потрібні, щоб знати, що доступно. Node 24 уміє запускати `.ts`-файли напряму, видаляючи типи, а `typescript` ще не встановлений.

```powershell
node -v
npm -v
npx tsc -v
Get-Content package.json
Get-Content packages\tasks\package.json
Get-ChildItem -Recurse packages\tasks -File | Where-Object { $_.FullName -notmatch 'node_modules' } | Select-Object -ExpandProperty FullName
Get-Item node_modules\@task-manager\tasks | Select-Object LinkType, Target
```

Що шукати у виводі:

- `node -v` має бути `v24.x`. Для нашої схеми потрібна Node 24.
- `npx tsc -v` скаже, що TypeScript не знайдено, і це нормально: ми його ще не ставили.
- У кореневому `package.json` має бути `"type": "commonjs"` і `"workspaces": ["packages/*"]`.
- `LinkType` для `@task-manager/tasks` має бути `SymbolicLink`. Це означає, що застосунок підключає бібліотеку з `packages/tasks`.

#### Крок 1. Встановити TypeScript

Ставимо компілятор у корінь репозиторію, щоб був один на весь workspace. Це лише devDependency: у продакшені він не потрібен.

```powershell
npm install --save-dev typescript @types/node
npx tsc -v
```

`@types/node` потрібен, щоб TypeScript знав про `Buffer`, `process` та інше. Я не вмикаю `--ignore-scripts`, бо husky має відпрацювати.

#### Крок 2. `tsconfig.json`: лише перевірка типів

Цей файл описує, як TypeScript читає код. Він нічого не створює (`noEmit`), лише перевіряє. Створи `packages/tasks/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "es2023",
    "module": "esnext",
    "moduleResolution": "bundler",
    "lib": ["es2023"],
    "types": ["node"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "test"]
}
```

Чому саме так:

- `strict` вмикає всі суворі перевірки. Без нього TypeScript майже нічого не ловить.
- `noUncheckedIndexedAccess` робить `arr[0]` типом `T | undefined`, тобто нагадує про порожні масиви.
- `allowImportingTsExtensions` дозволяє імпорти виду `./service.ts`. Так Node 24 може запускати тести без компіляції.
- `erasableSyntaxOnly` забороняє `enum` та інше, що не можна просто стерти. Інакше Node не зможе запустити такий код.
- `verbatimModuleSyntax` змушує писати `import type` для типів, тож зрозуміло, що зникне після компіляції.

#### Крок 3. Типи: `types.ts`

Спочатку описуємо дані й порти. У JavaScript вони існували лише в голові й у JSDoc. Створи `packages/tasks/src/types.ts`:

```ts
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  userId: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  deadline: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Перевірені дані для створення завдання. */
export interface NewTask {
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  deadline?: Date | null;
}

/** Перевірені зміни: присутні лише поля, які треба оновити. */
export interface TaskChanges {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  deadline?: Date;
}

export interface TaskFilter {
  q?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueBefore?: Date;
}

/**
 * Порт сховища. Його описує бібліотека, а реалізують PostgreSQL і пам'ять.
 * Усі методи приймають userId першим аргументом: власника перевіряє сховище.
 */
export interface TasksRepository {
  insert(userId: number, task: NewTask): Promise<Task>;
  list(userId: number, filter?: TaskFilter): Promise<Task[]>;
  findById(userId: number, id: number): Promise<Task | null>;
  update(userId: number, id: number, changes: TaskChanges): Promise<Task | null>;
  updateStatus(userId: number, id: number, status: TaskStatus): Promise<Task | null>;
  remove(userId: number, id: number): Promise<boolean>;
}

export interface TasksDependencies {
  tasksRepo: TasksRepository;
  /** Синхронна, бо сервіс очікує число, а не Promise. */
  currentUserId: () => number;
  /** Годинник для перевірки дедлайну. За замовчуванням системний. */
  now?: () => Date;
}

/** Вхідні дані приходять ззовні (HTTP), тому типізовані як unknown: їх перевіряє валідація. */
export interface TasksService {
  create(input: unknown): Promise<Task>;
  list(query?: unknown): Promise<Task[]>;
  get(id: unknown): Promise<Task>;
  update(id: unknown, patch: unknown): Promise<Task>;
  setStatus(id: unknown, status: unknown): Promise<Task>;
  remove(id: unknown): Promise<void>;
}
```

Тут важливе рішення: вхідні дані сервісу типізовані як `unknown`, а не як `NewTask`. Дані приходять із HTTP, і саме валідація перетворює `unknown` на `NewTask`. Якби ми написали `NewTask`, TypeScript повірив би, що дані вже перевірені.

#### Крок 4. Помилки: `errors.ts`

Тут два зміни щодо JS-версії: клас не імпортує нічого з `src/shared`, і код помилки зберігається в самому класі. Статус HTTP призначає застосунок, бібліотека про HTTP не знає. Створи `packages/tasks/src/errors.ts`:

```ts
/** Помилки бібліотеки не знають про HTTP: лише змістовний код. Статус призначає застосунок. */
export class TasksValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';

  constructor(message = 'Invalid data') {
    super(message);
    this.name = 'TasksValidationError';
  }
}

export class TaskNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(message = 'Task not found') {
    super(message);
    this.name = 'TaskNotFoundError';
  }
}
```

#### Крок 5. Валідація: `validation.js` → `validation.ts`

Перейменуй файл через git, щоб зберегти історію:

```powershell
git mv packages/tasks/src/validation.js packages/tasks/src/validation.ts
```

Логіку не змінюємо, додаємо типи. Основні правки:

1. Замість `require('../shared/errors')` пишемо `import { TasksValidationError } from './errors.ts'` і міняємо `ValidationError` на `TasksValidationError`.
2. Константи отримують `as const`, тоді `STATUSES` має тип `readonly ['todo', 'in_progress', 'done']`, а не просто `string[]`.
3. Вхідні значення типізуємо як `unknown`, результати як конкретні типи.

Початок файла після змін:

```ts
import { TasksValidationError } from './errors.ts';

export const STATUSES = ['todo', 'in_progress', 'done'] as const;
export const PRIORITIES = ['low', 'medium', 'high'] as const;
export const MAX_TITLE_LENGTH = 255;
export const MAX_ID = 2147483647;
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

export function requireObject(value: unknown): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TasksValidationError('request body must be a JSON object');
  }
  return value as Record<string, unknown>;
}

export function parseId(value: unknown): number {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TasksValidationError('id must be a positive integer');
  }
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_ID) {
    throw new TasksValidationError('id must be a positive integer');
  }
  return Number(text);
}
```

У `existsInCalendar` деструктуризація масиву дає `number | undefined` через `noUncheckedIndexedAccess`. Тому кожному елементу додаємо значення за замовчуванням:

```ts
function existsInCalendar(match: RegExpExecArray): boolean {
  const [
    year = 0,
    month = 0,
    day = 0,
    hour = 0,
    minute = 0,
    second = 0,
    offsetHour = 0,
    offsetMinute = 0,
  ] = match.slice(1).map((part) => Number(part ?? 0));
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  return (
    calendarDay.getUTCMonth() === month - 1 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59
  );
}
```

Інші функції (`parseDate`, `validateTitle`, `validateDescription`) переходять так само: `value: unknown`, повертають `Date`, `string`, `string`. Для переліків потрібна узагальнена функція, щоб результат мав точний тип (`'todo' | 'in_progress' | 'done'`), а не `string`:

```ts
export function validateEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (!allowed.includes(value as T)) {
    throw new TasksValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}
```

Перевірка кроку:

```powershell
npx tsc -p packages/tasks/tsconfig.json
```

Якщо виводу немає, помилок немає.

#### Крок 6. Сервіс і памʼять: `service.ts`, `repository.memory.ts`

Те саме: `git mv`, потім типи.

```powershell
git mv packages/tasks/src/service.js packages/tasks/src/service.ts
git mv packages/tasks/src/repository.memory.js packages/tasks/src/repository.memory.ts
```

У `service.ts` фабрика отримує типи залежностей, а в `repository.memory.ts` реалізація явно оголошується як `TasksRepository`. Тоді TypeScript сам перевіряє, що памʼять відповідає порту:

```ts
import type { Task, TasksRepository } from './types.ts';

export interface MemoryRepositoryOptions {
  now?: () => Date;
}

export function createMemoryTasksRepository({
  now = () => new Date(),
}: MemoryRepositoryOptions = {}): TasksRepository {
  const tasks = new Map<number, Task>();
  let nextId = 1;
  // ... логіка без змін
}
```

Початок `service.ts`:

```ts
import { TaskNotFoundError, TasksValidationError } from './errors.ts';
import type { NewTask, TaskChanges, TaskFilter, TasksDependencies, TasksService } from './types.ts';
// ... імпорти з validation.ts

export function createTasksService(dependencies: TasksDependencies): TasksService {
  const { tasksRepo, currentUserId, now = () => new Date() } = dependencies;
  // ... решта логіки без змін
}
```

Типи самих методів беруться з `TasksService`, тому їх окремо описувати не треба.

#### Крок 7. Публічний контракт: `index.ts`

Файл визначає, що бачить споживач. Усе, чого тут немає, внутрішнє.

```powershell
git mv packages/tasks/src/index.js packages/tasks/src/index.ts
```

```ts
// Публічний контракт бібліотеки: усе, що не експортовано тут, є внутрішнім.
export { createTasksService } from './service.ts';
export { createMemoryTasksRepository } from './repository.memory.ts';
export type { MemoryRepositoryOptions } from './repository.memory.ts';
export { TasksValidationError, TaskNotFoundError } from './errors.ts';
export type {
  NewTask,
  Task,
  TaskChanges,
  TaskFilter,
  TaskPriority,
  TaskStatus,
  TasksDependencies,
  TasksRepository,
  TasksService,
} from './types.ts';
```

Експорт типів іде через `export type`, і за правилом `verbatimModuleSyntax` вони зникають під час компіляції.

#### Крок 8. `tsconfig.build.json`: збірка

Застосунок на CommonJS не вміє читати `.ts`, тож бібліотеку треба скомпілювати в `.js`. Окремий файл потрібен, бо перший вимикає вивід. Створи `packages/tasks/tsconfig.build.json`:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "rewriteRelativeImportExtensions": true,
    "verbatimModuleSyntax": false,
    "allowImportingTsExtensions": false,
    "noEmit": false,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

Що змінено щодо базового:

- `module: nodenext` робить CommonJS, бо в бібліотеки немає `"type": "module"`;
- `rewriteRelativeImportExtensions` перетворює `./x.ts` на `./x.js` у виході;
- `declaration` створює файли `.d.ts`;
- `include: ["src"]` не включає тести у збірку.

#### Крок 9. Виправлення `.d.ts`

Компілятор залишає в `.d.ts` імпорти з `.ts`, які споживач без спеціальної опції не прочитає. Тому маленький скрипт замінює їх на `.js`. Створи `scripts/rewrite-dts-imports.js`:

```js
// tsc залишає у файлах .d.ts відносні імпорти з розширенням .ts (./types.ts).
// Споживач без allowImportingTsExtensions їх не прочитає, тому замінюємо на .js.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.argv[2] ?? 'dist');

function walk(current) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith('.d.ts')) {
      const source = fs.readFileSync(full, 'utf8');
      const fixed = source.replace(/(from\s+['"]\.{1,2}\/[^'"]*?)\.ts(['"])/g, '$1.js$2');
      if (fixed !== source) {
        fs.writeFileSync(full, fixed);
      }
    }
  }
}

walk(dir);
```

#### Крок 10. `package.json` бібліотеки

Це «паспорт» пакета: він каже Node, що вважати точкою входу.

```json
{
  "name": "@task-manager/tasks",
  "version": "1.0.0",
  "private": true,
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"],
  "scripts": {
    "build": "tsc -p tsconfig.build.json && node ../../scripts/rewrite-dts-imports.js dist",
    "typecheck": "tsc -p tsconfig.json"
  },
  "engines": { "node": ">=24" }
}
```

- `main` вказує, що завантажує `require('@task-manager/tasks')`;
- `types` підказує редактору, де лежать типи;
- `exports` дозволяє імпортувати лише корінь, не внутрішні файли;
- поля `"type"` свідомо немає, тому Node вважає пакет CommonJS.

#### Крок 11. Кореневий `package.json`: збірка перед запуском

Застосунок підключає `dist`, а він з'являється лише після збірки. Додаємо скрипти та хуки `pre…`, які npm виконує автоматично:

```json
"typecheck": "npm run typecheck -w @task-manager/tasks",
"build:lib": "npm run build -w @task-manager/tasks",
"pretest": "npm run build:lib",
"prestart": "npm run build:lib",
"lint": "eslint . && npm run typecheck",
"build": "npm run build:lib && node -e \"require('./src/index')\""
```

Також додай `packages/*/dist` у `.gitignore`, а команду `test` розшир, щоб вона запускала і `.ts`-тести бібліотеки: `"tests/**/*.test.js" "packages/*/test/**/*.test.ts"`.

#### Крок 12. Збірка і перевірка в застосунку

```powershell
npm run build:lib
Get-ChildItem packages\tasks\dist
node -e "console.log(Object.keys(require('@task-manager/tasks')))"
```

Очікуваний результат: у `dist` пари `.js` і `.d.ts` для кожного модуля, а `require` виводить `createTasksService`, `createMemoryTasksRepository`, `TasksValidationError`, `TaskNotFoundError`.

Потім усе разом:

```powershell
make check
```

#### Як читати результат компіляції

| Файл          | Хто його використовує | Навіщо                                           |
| ------------- | --------------------- | ------------------------------------------------ |
| `src/*.ts`    | розробник, `tsc`      | вихідний код із типами                           |
| `dist/*.js`   | Node, застосунок      | те, що реально виконується (CommonJS, без типів) |
| `dist/*.d.ts` | редактор, TypeScript  | опис типів для споживачів, без реалізації        |

#### Що я перевірила

### My Feedback

- Корисне: таблиця «що це за файл і хто його використовує» (`src/*.ts`, `dist/*.js`, `dist/*.d.ts`) і окреме пояснення двох `tsconfig`: один лише перевіряє типи, інший створює `dist`.
- Погоджуюся: що в бібліотеці немає поля `"type"`, тому Node вважає її CommonJS і застосунок підключає її через `require` без змін.
- Взяла до уваги: скрипт `rewrite-dts-imports.js` потрібен, бо в `.d.ts` залишаються імпорти `./x.ts`; перед запуском `node src/server.js` напряму треба виконати `npm run build:lib`. Перевірено на Node 22, а не 24.
