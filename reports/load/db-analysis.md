# Аналіз бази даних

База taskmanager_load, PostgreSQL 17.12 on x86_64-pc-linux-musl.

## Кількість рядків

| Таблиця | Рядків |
| --- | --- |
| users | 1000 |
| tasks | 103299 |
| sessions | 1331 |

Завдань на користувача: мінімум 50, у середньому 103, максимум 5038.

## Розмір відповіді GET /tasks (JSON)

| Користувач | Завдань | Розмір JSON, КБ |
| --- | --- | --- |
| звичайний (id 500), перша сторінка | 50 | 11.8 |
| «важкий» (id 1), перша сторінка (limit 50) | 50 | 11.6 |
| «важкий» (id 1), усі завдання (як було до виправлення) | 5038 | 1196.2 |

## Розміри таблиць

| Таблиця | Разом з індексами | Лише дані |
| --- | --- | --- |
| pgmigrations | 24 kB | 8192 bytes |
| pgmigrations_data | 8192 bytes | 0 bytes |
| pgmigrations_indexes | 24 kB | 8192 bytes |
| sessions | 336 kB | 144 kB |
| tasks | 28 MB | 11 MB |
| users | 312 kB | 176 kB |

## Індекси

Лічильник сканувань накопичується від початку роботи цієї бази й показує, які індекси реально використовуються.

| Таблиця | Індекс | Розмір | Сканувань |
| --- | --- | --- | --- |
| pgmigrations | pgmigrations_pkey | 16 kB | 0 |
| pgmigrations_data | pgmigrations_data_pkey | 8192 bytes | 0 |
| pgmigrations_indexes | pgmigrations_indexes_pkey | 16 kB | 0 |
| sessions | sessions_expires_at_idx | 48 kB | 83753 |
| sessions | sessions_pkey | 72 kB | 60488 |
| sessions | sessions_user_id_idx | 40 kB | 0 |
| tasks | tasks_pkey | 2288 kB | 8105 |
| tasks | tasks_user_created_idx | 5096 kB | 2254 |
| tasks | tasks_user_deadline_idx | 3392 kB | 0 |
| tasks | tasks_user_priority_idx | 928 kB | 42690 |
| tasks | tasks_user_status_deadline_idx | 4296 kB | 11034 |
| tasks | tasks_user_status_idx | 1016 kB | 588 |
| users | users_email_lower_uq | 64 kB | 4811 |
| users | users_pkey | 40 kB | 2007688 |

## Підсумок запитів

| Запит | Рядків | Тип сканування | Планування, мс | Виконання, мс |
| --- | --- | --- | --- | --- |
| S1 список, звичайний користувач (перша сторінка, LIMIT 50) | 50 | Bitmap Heap Scan | 0.077 | 0.137 |
| S1 список, «важкий» користувач (перша сторінка, LIMIT 50) | 50 | Index Scan | 0.063 | 0.071 |
| S1 список, «важкий» користувач, без LIMIT (як було до виправлення) | 5038 | Bitmap Heap Scan | 0.053 | 2.724 |
| S2 фільтр status + due_before, «важкий» користувач | 50 | Index Scan | 0.102 | 0.111 |
| S3 пошук ILIKE, звичайний користувач | 2 | Bitmap Heap Scan | 0.135 | 0.112 |
| S3 пошук ILIKE, «важкий» користувач | 50 | Index Scan | 0.13 | 0.41 |
| S6 пошук користувача за email (вхід) | 1 | Index Scan | 0.084 | 0.043 |
| Перевірка сесії (виконується в кожному запиті) | 0 | Index Scan | 0.068 | 0.034 |

## Плани EXPLAIN (ANALYZE, BUFFERS)

### S1 список, звичайний користувач (перша сторінка, LIMIT 50)

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50
```

```text
Limit  (cost=184.64..184.77 rows=50 width=83) (actual time=0.094..0.099 rows=50 loops=1)
  Buffers: shared hit=52
  ->  Sort  (cost=184.64..184.77 rows=52 width=83) (actual time=0.093..0.095 rows=50 loops=1)
        Sort Key: created_at DESC, id DESC
        Sort Method: quicksort  Memory: 31kB
        Buffers: shared hit=52
        ->  Bitmap Heap Scan on tasks  (cost=4.70..183.16 rows=52 width=83) (actual time=0.024..0.075 rows=50 loops=1)
              Recheck Cond: (user_id = 500)
              Heap Blocks: exact=50
              Buffers: shared hit=52
              ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..4.68 rows=52 width=0) (actual time=0.017..0.017 rows=50 loops=1)
                    Index Cond: (user_id = 500)
                    Buffers: shared hit=2
Planning Time: 0.077 ms
Execution Time: 0.137 ms
```

### S1 список, «важкий» користувач (перша сторінка, LIMIT 50)

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50
```

```text
Limit  (cost=1.54..59.19 rows=50 width=83) (actual time=0.041..0.053 rows=50 loops=1)
  Buffers: shared hit=17
  ->  Incremental Sort  (cost=1.54..6006.90 rows=5208 width=83) (actual time=0.040..0.050 rows=50 loops=1)
        Sort Key: created_at DESC, id DESC
        Presorted Key: created_at
        Full-sort Groups: 2  Sort Method: quicksort  Average Memory: 29kB  Peak Memory: 29kB
        Buffers: shared hit=17
        ->  Index Scan using tasks_user_created_idx on tasks  (cost=0.42..5772.54 rows=5208 width=83) (actual time=0.017..0.033 rows=51 loops=1)
              Index Cond: (user_id = 1)
              Buffers: shared hit=17
Planning Time: 0.063 ms
Execution Time: 0.071 ms
```

### S1 список, «важкий» користувач, без LIMIT (як було до виправлення)

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=1840.26..1853.28 rows=5208 width=83) (actual time=2.357..2.508 rows=5038 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 671kB
  Buffers: shared hit=1334
  ->  Bitmap Heap Scan on tasks  (cost=64.65..1518.75 rows=5208 width=83) (actual time=0.335..1.635 rows=5038 loops=1)
        Recheck Cond: (user_id = 1)
        Heap Blocks: exact=1328
        Buffers: shared hit=1334
        ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..63.35 rows=5208 width=0) (actual time=0.222..0.222 rows=5047 loops=1)
              Index Cond: (user_id = 1)
              Buffers: shared hit=6
Planning Time: 0.053 ms
Execution Time: 2.724 ms
```

### S2 фільтр status + due_before, «важкий» користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND status = $2 AND deadline <= $3 ORDER BY created_at DESC, id DESC LIMIT 50
```

```text
Limit  (cost=4.66..218.21 rows=50 width=83) (actual time=0.056..0.090 rows=50 loops=1)
  Buffers: shared hit=58
  ->  Incremental Sort  (cost=4.66..5860.27 rows=1371 width=83) (actual time=0.056..0.086 rows=50 loops=1)
        Sort Key: created_at DESC, id DESC
        Presorted Key: created_at
        Full-sort Groups: 2  Sort Method: quicksort  Average Memory: 29kB  Peak Memory: 29kB
        Buffers: shared hit=58
        ->  Index Scan using tasks_user_created_idx on tasks  (cost=0.42..5798.58 rows=1371 width=83) (actual time=0.017..0.072 rows=51 loops=1)
              Index Cond: (user_id = 1)
              Filter: ((deadline <= '2026-06-30 00:00:00+00'::timestamp with time zone) AND ((status)::text = 'todo'::text))
              Rows Removed by Filter: 158
              Buffers: shared hit=58
Planning:
  Buffers: shared hit=8
Planning Time: 0.102 ms
Execution Time: 0.111 ms
```

### S3 пошук ILIKE, звичайний користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC LIMIT 50
```

```text
Limit  (cost=183.34..183.35 rows=5 width=83) (actual time=0.083..0.084 rows=2 loops=1)
  Buffers: shared hit=52
  ->  Sort  (cost=183.34..183.35 rows=5 width=83) (actual time=0.082..0.083 rows=2 loops=1)
        Sort Key: created_at DESC, id DESC
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=52
        ->  Bitmap Heap Scan on tasks  (cost=4.68..183.28 rows=5 width=83) (actual time=0.046..0.076 rows=2 loops=1)
              Recheck Cond: (user_id = 500)
              Filter: ((title)::text ~~* '%report%'::text)
              Rows Removed by Filter: 48
              Heap Blocks: exact=50
              Buffers: shared hit=52
              ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..4.68 rows=52 width=0) (actual time=0.011..0.011 rows=50 loops=1)
                    Index Cond: (user_id = 500)
                    Buffers: shared hit=2
Planning Time: 0.135 ms
Execution Time: 0.112 ms
```

### S3 пошук ILIKE, «важкий» користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC LIMIT 50
```

```text
Limit  (cost=11.45..563.61 rows=50 width=83) (actual time=0.268..0.384 rows=50 loops=1)
  Buffers: shared hit=166
  ->  Incremental Sort  (cost=11.45..5809.18 rows=525 width=83) (actual time=0.267..0.380 rows=50 loops=1)
        Sort Key: created_at DESC, id DESC
        Presorted Key: created_at
        Full-sort Groups: 2  Sort Method: quicksort  Average Memory: 29kB  Peak Memory: 29kB
        Buffers: shared hit=166
        ->  Index Scan using tasks_user_created_idx on tasks  (cost=0.42..5785.56 rows=525 width=83) (actual time=0.016..0.362 rows=51 loops=1)
              Index Cond: (user_id = 1)
              Filter: ((title)::text ~~* '%report%'::text)
              Rows Removed by Filter: 484
              Buffers: shared hit=166
Planning Time: 0.130 ms
Execution Time: 0.410 ms
```

### S6 пошук користувача за email (вхід)

```sql
SELECT id, email, password_hash, created_at FROM users WHERE lower(email) = lower($1)
```

```text
Index Scan using users_email_lower_uq on users  (cost=0.28..8.29 rows=1 width=138) (actual time=0.033..0.033 rows=1 loops=1)
  Index Cond: (lower((email)::text) = 'load-user-0500@example.test'::text)
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=9
Planning Time: 0.084 ms
Execution Time: 0.043 ms
```

### Перевірка сесії (виконується в кожному запиті)

```sql
SELECT id, user_id, created_at, expires_at FROM sessions WHERE id = $1
```

```text
Index Scan using sessions_pkey on sessions  (cost=0.28..8.29 rows=1 width=36) (actual time=0.024..0.024 rows=0 loops=1)
  Index Cond: (id = '00000000-0000-0000-0000-000000000000'::uuid)
  Buffers: shared hit=2
Planning:
  Buffers: shared hit=8
Planning Time: 0.068 ms
Execution Time: 0.034 ms
```
