const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/task/:taskId', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT tl.*, u.name as user_name
       FROM time_logs tl LEFT JOIN users u ON u.id = tl.user_id
       WHERE tl.task_id = $1 ORDER BY tl.logged_at DESC`,
      [req.params.taskId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/task/:taskId', async (req, res) => {
  try {
    const { minutes, note } = req.body;
    if (!minutes || minutes <= 0) return res.status(400).json({ error: 'Minutes must be positive' });
    const result = await pool.query(
      `INSERT INTO time_logs (task_id, user_id, minutes, note) VALUES ($1, $2, $3, $4)
       RETURNING *, (SELECT name FROM users WHERE id = $2) as user_name`,
      [req.params.taskId, req.user.id, parseInt(minutes), note?.trim() || null]
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM time_logs WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
