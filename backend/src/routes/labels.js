const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/project/:projectId', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM labels WHERE project_id = $1 ORDER BY name',
      [req.params.projectId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/project/:projectId', async (req, res) => {
  try {
    const { name, color } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
    const result = await pool.query(
      'INSERT INTO labels (project_id, name, color) VALUES ($1, $2, $3) RETURNING *',
      [req.params.projectId, name.trim(), color || '#6366f1']
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM labels WHERE id = $1', [req.params.id]);
    res.json({ message: 'Deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/task/:taskId/:labelId', async (req, res) => {
  try {
    await pool.query(
      'INSERT INTO task_labels (task_id, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.taskId, req.params.labelId]
    );
    res.json({ message: 'Label added' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/task/:taskId/:labelId', async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM task_labels WHERE task_id = $1 AND label_id = $2',
      [req.params.taskId, req.params.labelId]
    );
    res.json({ message: 'Label removed' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/task/:taskId', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT l.* FROM labels l
       JOIN task_labels tl ON tl.label_id = l.id
       WHERE tl.task_id = $1 ORDER BY l.name`,
      [req.params.taskId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
