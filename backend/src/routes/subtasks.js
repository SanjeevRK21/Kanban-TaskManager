const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/task/:taskId', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM subtasks WHERE task_id = $1 ORDER BY position, created_at',
      [req.params.taskId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/task/:taskId', async (req, res) => {
  try {
    const { title, description, due_date } = req.body;
    if (!title?.trim()) return res.status(400).json({ error: 'Title required' });
    const maxPos = await pool.query(
      'SELECT COALESCE(MAX(position), -1) + 1 as next_pos FROM subtasks WHERE task_id = $1',
      [req.params.taskId]
    );
    const result = await pool.query(
      'INSERT INTO subtasks (task_id, title, description, due_date, position) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.params.taskId, title.trim(), description || null, due_date || null, maxPos.rows[0].next_pos]
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const allowed = ['title', 'completed', 'position', 'description', 'due_date'];
    const setClauses = [];
    const values = [];
    for (const field of allowed) {
      if (field in req.body) {
        setClauses.push(`${field} = $${values.length + 1}`);
        values.push(req.body[field]);
      }
    }
    if (!setClauses.length) return res.status(400).json({ error: 'No fields to update' });
    values.push(req.params.id);
    const result = await pool.query(
      `UPDATE subtasks SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Subtask not found' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM subtasks WHERE id = $1', [req.params.id]);
    res.json({ message: 'Deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
