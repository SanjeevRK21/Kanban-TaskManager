const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');
const { sendCommentEmail } = require('../services/email');

router.use(auth);

router.get('/task/:taskId', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.*, u.name as author_name
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.task_id = $1 ORDER BY c.created_at ASC`,
      [req.params.taskId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/task/:taskId', async (req, res) => {
  try {
    const { content } = req.body;
    if (!content?.trim()) return res.status(400).json({ error: 'Content required' });
    const result = await pool.query(
      `INSERT INTO comments (task_id, user_id, content) VALUES ($1, $2, $3)
       RETURNING *, (SELECT name FROM users WHERE id = $2) as author_name`,
      [req.params.taskId, req.user.id, content.trim()]
    );
    const comment = result.rows[0];
    const taskRes = await pool.query(
      `SELECT t.project_id, t.title, t.assignee_id,
              u.email as assignee_email, u.name as assignee_name,
              p.name as project_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.id = $1`,
      [req.params.taskId]
    );
    if (taskRes.rows.length) {
      const { project_id, assignee_id, assignee_email, assignee_name, project_name, title } = taskRes.rows[0];
      req.io.to(`project:${project_id}`).emit('comment-created', comment);
      // Email assignee if they're not the one commenting
      if (assignee_id && assignee_id !== req.user.id && assignee_email) {
        sendCommentEmail({
          to: assignee_email,
          assigneeName: assignee_name,
          commenterName: comment.author_name,
          taskTitle: title,
          commentContent: content.trim(),
          projectName: project_name,
          projectId: project_id,
        });
      }
    }
    res.status(201).json(comment);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM comments WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ message: 'Deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
