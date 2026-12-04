const express = require('express');

function toResponse(task) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    deadline: task.deadline,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function createTasksRouter({ tasks, authenticate }) {
  const router = express.Router();
  router.use(authenticate);

  router.post('/', async (req, res) => {
    res.status(201).json(toResponse(await tasks.create(req.body)));
  });

  router.get('/', async (req, res) => {
    const list = await tasks.list(req.query);
    res.json(list.map(toResponse));
  });

  router.get('/:id', async (req, res) => {
    res.json(toResponse(await tasks.get(req.params.id)));
  });

  router.patch('/:id/status', async (req, res) => {
    const task = await tasks.setStatus(req.params.id, req.body?.status);
    res.json(toResponse(task));
  });

  router.patch('/:id', async (req, res) => {
    res.json(toResponse(await tasks.update(req.params.id, req.body)));
  });

  router.delete('/:id', async (req, res) => {
    await tasks.remove(req.params.id);
    res.status(204).end();
  });

  return router;
}

module.exports = { createTasksRouter };
