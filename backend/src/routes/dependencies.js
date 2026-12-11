const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/task/:taskId', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT td.depends_on_id as id, t.title, t.status, t.priority
       FROM task_dependencies td JOIN tasks t ON t.id = td.depends_on_id
       WHERE td.task_id = $1`,
      [req.params.taskId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/task/:taskId', async (req, res) => {
  try {
    const { depends_on_id } = req.body;
    if (!depends_on_id) return res.status(400).json({ error: 'depends_on_id required' });
    if (depends_on_id === req.params.taskId) return res.status(400).json({ error: 'Task cannot depend on itself' });
    const circular = await pool.query(
      'SELECT 1 FROM task_dependencies WHERE task_id = $1 AND depends_on_id = $2',
      [depends_on_id, req.params.taskId]
    );
    if (circular.rows.length) return res.status(400).json({ error: 'Circular dependency detected' });
    await pool.query(
      'INSERT INTO task_dependencies (task_id, depends_on_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.taskId, depends_on_id]
    );
    const dep = await pool.query('SELECT id, title, status, priority FROM tasks WHERE id = $1', [depends_on_id]);
    res.status(201).json(dep.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/task/:taskId/:depId', async (req, res) => {
  try {
    await pool.query('DELETE FROM task_dependencies WHERE task_id = $1 AND depends_on_id = $2', [req.params.taskId, req.params.depId]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
