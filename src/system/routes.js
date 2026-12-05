const express = require('express');
const { ServiceUnavailable } = require('../shared/errors');

function createSystemRouter({ checkDatabase, gitSha }) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/ready', async (req, res) => {
    try {
      await checkDatabase();
    } catch (error) {
      const unavailable = new ServiceUnavailable();
      unavailable.cause = error;
      throw unavailable;
    }
    res.json({ status: 'ready' });
  });

  router.get('/version', (req, res) => {
    res.json({ sha: gitSha });
  });

  return router;
}

module.exports = { createSystemRouter };
