const COLUMNS =
  'id, user_id, title, description, status, priority, deadline, created_at, updated_at';

function toTask(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    deadline: row.deadline,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function escapeLike(text) {
  return text.replace(/[\\%_]/g, '\\$&');
}

function createPgTasksRepository({ db }) {
  return {
    async insert(userId, { title, description, priority, deadline }) {
      const { rows } = await db.query(
        `INSERT INTO tasks (user_id, title, description, priority, deadline)
         VALUES ($1, $2, $3, COALESCE($4, 'medium'), $5)
         RETURNING ${COLUMNS}`,
        [userId, title, description ?? null, priority ?? null, deadline ?? null],
      );
      return toTask(rows[0]);
    },

    async list(userId, { q, status, priority, dueBefore, limit, offset } = {}) {
      const conditions = ['user_id = $1'];
      const params = [userId];
      const add = (condition, value) => {
        params.push(value);
        conditions.push(condition.replace('?', `$${params.length}`));
      };

      if (q !== undefined) add('title ILIKE ?', `%${escapeLike(q)}%`);
      if (status !== undefined) add('status = ?', status);
      if (priority !== undefined) add('priority = ?', priority);
      if (dueBefore !== undefined) add('deadline <= ?', dueBefore);

      let paging = '';
      if (limit !== undefined) {
        params.push(limit);
        paging += ` LIMIT $${params.length}`;
      }
      if (offset) {
        params.push(offset);
        paging += ` OFFSET $${params.length}`;
      }

      const { rows } = await db.query(
        `SELECT ${COLUMNS}
         FROM tasks
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC${paging}`,
        params,
        { retry: true },
      );
      return rows.map(toTask);
    },

    async findById(userId, id) {
      const { rows } = await db.query(
        `SELECT ${COLUMNS} FROM tasks WHERE id = $1 AND user_id = $2`,
        [id, userId],
        { retry: true },
      );
      return rows[0] ? toTask(rows[0]) : null;
    },

    async update(userId, id, changes) {
      const { rows } = await db.query(
        `UPDATE tasks
         SET title = COALESCE($3, title),
             description = COALESCE($4, description),
             priority = COALESCE($5, priority),
             deadline = COALESCE($6, deadline),
             updated_at = now()
         WHERE id = $1 AND user_id = $2
         RETURNING ${COLUMNS}`,
        [
          id,
          userId,
          changes.title ?? null,
          changes.description ?? null,
          changes.priority ?? null,
          changes.deadline ?? null,
        ],
      );
      return rows[0] ? toTask(rows[0]) : null;
    },

    async updateStatus(userId, id, status) {
      const { rows } = await db.query(
        `UPDATE tasks SET status = $3, updated_at = now()
         WHERE id = $1 AND user_id = $2
         RETURNING ${COLUMNS}`,
        [id, userId, status],
      );
      return rows[0] ? toTask(rows[0]) : null;
    },

    async remove(userId, id) {
      const { rowCount } = await db.query('DELETE FROM tasks WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);
      return rowCount > 0;
    },
  };
}

module.exports = { createPgTasksRepository };
