# Аналіз бази даних

База taskmanager_load, PostgreSQL 17.12 on x86_64-pc-linux-musl.

## Кількість рядків

| Таблиця | Рядків |
| --- | --- |
| users | 1000 |
| tasks | 99500 |
| sessions | 0 |

Завдань на користувача: мінімум 50, у середньому 100, максимум 5000.

## Розмір відповіді GET /tasks (JSON)

| Користувач | Завдань | Розмір JSON, КБ |
| --- | --- | --- |
| звичайний (id 500) | 50 | 11.8 |
| «важкий» (id 1) | 5000 | 1186.4 |

## Розміри таблиць

| Таблиця | Разом з індексами | Лише дані |
| --- | --- | --- |
| pgmigrations | 24 kB | 8192 bytes |
| pgmigrations_data | 8192 bytes | 0 bytes |
| pgmigrations_indexes | 24 kB | 8192 bytes |
| sessions | 24 kB | 0 bytes |
| tasks | 26 MB | 10 MB |
| users | 312 kB | 176 kB |

## Індекси

Лічильник сканувань накопичується від початку роботи цієї бази й показує, які індекси реально використовуються.

| Таблиця | Індекс | Розмір | Сканувань |
| --- | --- | --- | --- |
| pgmigrations | pgmigrations_pkey | 16 kB | 0 |
| pgmigrations_data | pgmigrations_data_pkey | 8192 bytes | 0 |
| pgmigrations_indexes | pgmigrations_indexes_pkey | 16 kB | 0 |
| sessions | sessions_expires_at_idx | 8192 bytes | 50117 |
| sessions | sessions_pkey | 8192 bytes | 37607 |
| sessions | sessions_user_id_idx | 8192 bytes | 0 |
| tasks | tasks_pkey | 2192 kB | 4896 |
| tasks | tasks_user_created_idx | 4960 kB | 0 |
| tasks | tasks_user_deadline_idx | 3232 kB | 0 |
| tasks | tasks_user_priority_idx | 856 kB | 26834 |
| tasks | tasks_user_status_deadline_idx | 4024 kB | 6717 |
| tasks | tasks_user_status_idx | 952 kB | 586 |
| users | users_email_lower_uq | 64 kB | 3008 |
| users | users_pkey | 40 kB | 1403878 |

## Підсумок запитів

| Запит | Рядків | Тип сканування | Планування, мс | Виконання, мс |
| --- | --- | --- | --- | --- |
| S1 список, звичайний користувач | 50 | Bitmap Heap Scan | 0.104 | 0.157 |
| S1 список, «важкий» користувач | 5000 | Bitmap Heap Scan | 0.055 | 2.709 |
| S2 фільтр status + due_before, «важкий» користувач | 1269 | Bitmap Heap Scan | 0.095 | 1.456 |
| S3 пошук ILIKE, звичайний користувач | 2 | Bitmap Heap Scan | 0.165 | 0.109 |
| S3 пошук ILIKE, «важкий» користувач | 522 | Bitmap Heap Scan | 0.12 | 3.001 |
| S6 пошук користувача за email (вхід) | 1 | Index Scan | 0.078 | 0.045 |
| Перевірка сесії (виконується в кожному запиті) | 0 | Seq Scan | 0.125 | 0.007 |

## Плани EXPLAIN (ANALYZE, BUFFERS)

### S1 список, звичайний користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=177.56..177.68 rows=50 width=83) (actual time=0.121..0.123 rows=50 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 29kB
  Buffers: shared hit=58
  ->  Bitmap Heap Scan on tasks  (cost=4.68..176.14 rows=50 width=83) (actual time=0.018..0.062 rows=50 loops=1)
        Recheck Cond: (user_id = 500)
        Heap Blocks: exact=50
        Buffers: shared hit=52
        ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..4.67 rows=50 width=0) (actual time=0.011..0.011 rows=50 loops=1)
              Index Cond: (user_id = 500)
              Buffers: shared hit=2
Planning:
  Buffers: shared hit=9
Planning Time: 0.104 ms
Execution Time: 0.157 ms
```

### S1 список, «важкий» користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=1754.40..1766.86 rows=4985 width=83) (actual time=2.352..2.512 rows=5000 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 667kB
  Buffers: shared hit=1302
  ->  Bitmap Heap Scan on tasks  (cost=62.93..1448.24 rows=4985 width=83) (actual time=0.310..1.558 rows=5000 loops=1)
        Recheck Cond: (user_id = 1)
        Heap Blocks: exact=1297
        Buffers: shared hit=1302
        ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..61.68 rows=4985 width=0) (actual time=0.208..0.208 rows=5000 loops=1)
              Index Cond: (user_id = 1)
              Buffers: shared hit=5
Planning Time: 0.055 ms
Execution Time: 2.709 ms
```

### S2 фільтр status + due_before, «важкий» користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND status = $2 AND deadline <= $3 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=1490.21..1493.50 rows=1316 width=83) (actual time=1.343..1.380 rows=1269 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 169kB
  Buffers: shared hit=1147
  ->  Bitmap Heap Scan on tasks  (cost=37.58..1422.03 rows=1316 width=83) (actual time=0.299..1.169 rows=1269 loops=1)
        Recheck Cond: ((user_id = 1) AND ((status)::text = 'todo'::text))
        Filter: (deadline <= '2026-06-30 00:00:00+00'::timestamp with time zone)
        Rows Removed by Filter: 1199
        Heap Blocks: exact=1144
        Buffers: shared hit=1147
        ->  Bitmap Index Scan on tasks_user_status_idx  (cost=0.00..37.25 rows=2496 width=0) (actual time=0.201..0.201 rows=2468 loops=1)
              Index Cond: ((user_id = 1) AND ((status)::text = 'todo'::text))
              Buffers: shared hit=3
Planning:
  Buffers: shared hit=8
Planning Time: 0.095 ms
Execution Time: 1.456 ms
```

### S3 пошук ILIKE, звичайний користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=176.32..176.33 rows=5 width=83) (actual time=0.081..0.081 rows=2 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 25kB
  Buffers: shared hit=52
  ->  Bitmap Heap Scan on tasks  (cost=4.67..176.26 rows=5 width=83) (actual time=0.044..0.074 rows=2 loops=1)
        Recheck Cond: (user_id = 500)
        Filter: ((title)::text ~~* '%report%'::text)
        Rows Removed by Filter: 48
        Heap Blocks: exact=50
        Buffers: shared hit=52
        ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..4.67 rows=50 width=0) (actual time=0.010..0.010 rows=50 loops=1)
              Index Cond: (user_id = 500)
              Buffers: shared hit=2
Planning Time: 0.165 ms
Execution Time: 0.109 ms
```

### S3 пошук ILIKE, «важкий» користувач

```sql
SELECT id, user_id, title, description, status, priority, deadline, created_at, updated_at FROM tasks WHERE user_id = $1 AND title ILIKE $2 ORDER BY created_at DESC, id DESC
```

```text
Sort  (cost=1479.60..1480.74 rows=454 width=83) (actual time=2.929..2.946 rows=522 loops=1)
  Sort Key: created_at DESC, id DESC
  Sort Method: quicksort  Memory: 74kB
  Buffers: shared hit=1302
  ->  Bitmap Heap Scan on tasks  (cost=61.79..1459.57 rows=454 width=83) (actual time=0.326..2.858 rows=522 loops=1)
        Recheck Cond: (user_id = 1)
        Filter: ((title)::text ~~* '%report%'::text)
        Rows Removed by Filter: 4478
        Heap Blocks: exact=1297
        Buffers: shared hit=1302
        ->  Bitmap Index Scan on tasks_user_priority_idx  (cost=0.00..61.68 rows=4985 width=0) (actual time=0.221..0.221 rows=5000 loops=1)
              Index Cond: (user_id = 1)
              Buffers: shared hit=5
Planning Time: 0.120 ms
Execution Time: 3.001 ms
```

### S6 пошук користувача за email (вхід)

```sql
SELECT id, email, password_hash, created_at FROM users WHERE lower(email) = lower($1)
```

```text
Index Scan using users_email_lower_uq on users  (cost=0.28..8.29 rows=1 width=138) (actual time=0.034..0.034 rows=1 loops=1)
  Index Cond: (lower((email)::text) = 'load-user-0500@example.test'::text)
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=9
Planning Time: 0.078 ms
Execution Time: 0.045 ms
```

### Перевірка сесії (виконується в кожному запиті)

```sql
SELECT id, user_id, created_at, expires_at FROM sessions WHERE id = $1
```

```text
Seq Scan on sessions  (cost=0.00..0.00 rows=1 width=36) (actual time=0.002..0.002 rows=0 loops=1)
  Filter: (id = '00000000-0000-0000-0000-000000000000'::uuid)
Planning:
  Buffers: shared hit=11
Planning Time: 0.125 ms
Execution Time: 0.007 ms
```
