const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

async function isMember(projectId, userId) {
  const r = await pool.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, userId]);
  return r.rows.length > 0;
}

async function isPrivileged(projectId, userId) {
  const r = await pool.query('SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, userId]);
  return r.rows.length && ['owner', 'admin'].includes(r.rows[0].role);
}

router.get('/project/:projectId', async (req, res) => {
  try {
    if (!await isMember(req.params.projectId, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM sprint_tasks st WHERE st.sprint_id = s.id) as task_count,
        (SELECT COUNT(*) FROM sprint_tasks st JOIN tasks t ON t.id = st.task_id WHERE st.sprint_id = s.id AND t.status = 'done') as done_count
       FROM sprints s WHERE s.project_id = $1 ORDER BY s.created_at DESC`,
      [req.params.projectId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/project/:projectId', async (req, res) => {
  try {
    if (!await isPrivileged(req.params.projectId, req.user.id))
      return res.status(403).json({ error: 'Only owners and admins can create sprints' });
    const { name, goal, start_date, end_date } = req.body;
    if (!name) return res.status(400).json({ error: 'Sprint name required' });
    const result = await pool.query(
      'INSERT INTO sprints (project_id, name, goal, start_date, end_date) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.params.projectId, name, goal || null, start_date || null, end_date || null]
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const sprint = await pool.query('SELECT project_id FROM sprints WHERE id = $1', [req.params.id]);
    if (!sprint.rows.length) return res.status(404).json({ error: 'Sprint not found' });
    if (!await isPrivileged(sprint.rows[0].project_id, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    const allowed = ['name', 'goal', 'start_date', 'end_date', 'status'];
    const setClauses = [];
    const values = [];
    for (const f of allowed) {
      if (f in req.body) { setClauses.push(`${f} = $${values.length + 1}`); values.push(req.body[f] ?? null); }
    }
    if (!setClauses.length) return res.status(400).json({ error: 'Nothing to update' });
    values.push(req.params.id);
    const result = await pool.query(`UPDATE sprints SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`, values);
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const sprint = await pool.query('SELECT project_id FROM sprints WHERE id = $1', [req.params.id]);
    if (!sprint.rows.length) return res.status(404).json({ error: 'Sprint not found' });
    if (!await isPrivileged(sprint.rows[0].project_id, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    await pool.query('DELETE FROM sprints WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:id/tasks', async (req, res) => {
  try {
    const sprint = await pool.query('SELECT project_id FROM sprints WHERE id = $1', [req.params.id]);
    if (!sprint.rows.length) return res.status(404).json({ error: 'Sprint not found' });
    if (!await isMember(sprint.rows[0].project_id, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query('SELECT task_id FROM sprint_tasks WHERE sprint_id = $1', [req.params.id]);
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/tasks/:taskId', async (req, res) => {
  try {
    const sprint = await pool.query('SELECT project_id FROM sprints WHERE id = $1', [req.params.id]);
    if (!sprint.rows.length) return res.status(404).json({ error: 'Sprint not found' });
    if (!await isMember(sprint.rows[0].project_id, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    await pool.query(
      'INSERT INTO sprint_tasks (sprint_id, task_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.id, req.params.taskId]
    );
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id/tasks/:taskId', async (req, res) => {
  try {
    await pool.query('DELETE FROM sprint_tasks WHERE sprint_id = $1 AND task_id = $2', [req.params.id, req.params.taskId]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
