# @task-manager/tasks

Бібліотека з бізнес-логікою завдань: перевірка вхідних даних, правила (дедлайн не в минулому, фільтри списку) та сервіс `createTasksService`.

Бібліотека нічого не знає про базу даних, Express чи контекст запиту. Усе зовнішнє вона отримує через залежності (Dependency Injection).

## Залежності, які треба передати

| Залежність      | Тип               | Навіщо                                                  |
| --------------- | ----------------- | ------------------------------------------------------- |
| `tasksRepo`     | `TasksRepository` | де зберігаються завдання (PostgreSQL, пам'ять, ...)     |
| `currentUserId` | `() => number`    | хто зараз працює; кидає помилку, якщо користувача немає |
| `now`           | `() => Date`      | годинник (необов'язково, за замовчуванням системний)    |

## Приклад

```js
const { createTasksService, createMemoryTasksRepository } = require('@task-manager/tasks');

const tasks = createTasksService({
  tasksRepo: createMemoryTasksRepository(),
  currentUserId: () => 1,
});

const task = await tasks.create({ title: 'Написати звіт' });
```

## Помилки

- `TasksValidationError` (`code: 'VALIDATION_ERROR'`) - некоректні дані;
- `TaskNotFoundError` (`code: 'NOT_FOUND'`) - завдання немає або воно чуже.

Статус HTTP визначає застосунок (див. `src/tasks/service.js`), бібліотека про HTTP не знає.

## Команди

```bash
npm run build -w @task-manager/tasks
npm run typecheck -w @task-manager/tasks
npm test -w @task-manager/tasks
```
