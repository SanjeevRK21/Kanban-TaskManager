const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT n.*, p.name as project_name, t.title as task_title
       FROM notifications n
       LEFT JOIN projects p ON p.id = n.project_id
       LEFT JOIN tasks t ON t.id = n.task_id
       WHERE n.user_id = $1
       ORDER BY n.created_at DESC LIMIT 50`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark all as read — must come before /:id/read
router.patch('/read-all', async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET read = true WHERE user_id = $1', [req.user.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/:id/read', async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

async function createNotification(pool, io, { userId, projectId, taskId, type, message }) {
  try {
    const r = await pool.query(
      'INSERT INTO notifications (user_id, project_id, task_id, type, message) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [userId, projectId, taskId || null, type, message]
    );
    if (io) io.to(`user:${userId}`).emit('notification', r.rows[0]);
    return r.rows[0];
  } catch { return null; }
}

module.exports = router;
module.exports.createNotification = createNotification;
