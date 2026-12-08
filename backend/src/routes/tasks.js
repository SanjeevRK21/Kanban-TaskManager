const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');
const { sendAssignmentEmail } = require('../services/email');

router.use(auth);

async function isMember(projectId, userId) {
  const r = await pool.query(
    'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2',
    [projectId, userId]
  );
  return r.rows.length > 0;
}

async function getMemberRole(projectId, userId) {
  const r = await pool.query(
    'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
    [projectId, userId]
  );
  return r.rows.length ? r.rows[0].role : null;
}

async function logActivity(projectId, userId, action, entityId) {
  try {
    await pool.query(
      'INSERT INTO activity_log (project_id, user_id, action, entity_type, entity_id) VALUES ($1, $2, $3, $4, $5)',
      [projectId, userId, action, 'task', entityId]
    );
  } catch { /* non-fatal */ }
}

async function logStatusChange(taskId, projectId, userId, fromStatus, toStatus) {
  try {
    await pool.query(
      'INSERT INTO status_changes (task_id, project_id, user_id, from_status, to_status) VALUES ($1, $2, $3, $4, $5)',
      [taskId, projectId, userId, fromStatus, toStatus]
    );
  } catch { /* non-fatal */ }
}

async function runAutomationRules(projectId, triggerEvent, triggerValue, task) {
  try {
    const rules = await pool.query(
      'SELECT * FROM automation_rules WHERE project_id = $1 AND trigger_event = $2 AND enabled = true',
      [projectId, triggerEvent]
    );
    for (const rule of rules.rows) {
      if (rule.trigger_value && rule.trigger_value !== triggerValue) continue;
      if (rule.action_type === 'set_assignee' && rule.action_value) {
        await pool.query('UPDATE tasks SET assignee_id = $1, updated_at = NOW() WHERE id = $2', [rule.action_value, task.id]);
      }
      if (rule.action_type === 'set_done_date' && task.status === 'done') {
        await pool.query('UPDATE tasks SET updated_at = NOW() WHERE id = $1', [task.id]);
      }
    }
  } catch { /* non-fatal */ }
}

router.get('/project/:projectId', async (req, res) => {
  try {
    if (!await isMember(req.params.projectId, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      `SELECT t.*, u.name as assignee_name, u.avatar_url as assignee_avatar,
              (SELECT COUNT(*) FROM subtasks WHERE task_id = t.id) as subtask_count,
              (SELECT COUNT(*) FROM subtasks WHERE task_id = t.id AND completed = true) as subtask_done,
              COALESCE(
                (SELECT json_agg(json_build_object('id', l.id, 'name', l.name, 'color', l.color))
                 FROM task_labels tl JOIN labels l ON l.id = tl.label_id WHERE tl.task_id = t.id),
                '[]'
              ) as labels
       FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.project_id = $1 ORDER BY t.status, t.position`,
      [req.params.projectId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { project_id, title, description, status, priority, assignee_id, due_date } = req.body;
    if (!await isMember(project_id, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, created_by, due_date, last_moved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING *`,
      [project_id, title, description || null, status || 'todo', priority || 'medium',
       assignee_id || null, req.user.id, due_date || null]
    );
    const task = result.rows[0];
    task.subtask_count = 0;
    task.subtask_done = 0;
    task.labels = [];
    req.io.to(`project:${project_id}`).emit('task-created', task);
    logActivity(project_id, req.user.id, 'task_created', task.id);
    logStatusChange(task.id, project_id, req.user.id, null, task.status);
    runAutomationRules(project_id, 'task_created', null, task);
    if (assignee_id && assignee_id !== req.user.id) {
      pool.query(
        `SELECT u.email, u.name as assignee_name,
                (SELECT name FROM users WHERE id = $2) as assigner_name,
                (SELECT name FROM projects WHERE id = $3) as project_name
         FROM users u WHERE u.id = $1`,
        [assignee_id, req.user.id, project_id]
      ).then(r => {
        if (!r.rows.length) return;
        const { email, assignee_name, assigner_name, project_name } = r.rows[0];
        sendAssignmentEmail({ to: email, assigneeName: assignee_name, assignerName: assigner_name, taskTitle: title, taskDescription: description || '', projectName: project_name, projectId: project_id });
      }).catch(() => {});
    }
    res.status(201).json(task);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const taskRes = await pool.query('SELECT project_id, assignee_id, title, status FROM tasks WHERE id = $1', [req.params.id]);
    if (!taskRes.rows.length) return res.status(404).json({ error: 'Task not found' });
    const projectId = taskRes.rows[0].project_id;
    const prevAssigneeId = taskRes.rows[0].assignee_id;
    const prevStatus = taskRes.rows[0].status;
    const taskTitle = taskRes.rows[0].title;

    const role = await getMemberRole(projectId, req.user.id);
    if (!role) return res.status(403).json({ error: 'Access denied' });

    // Role-based move restriction: non-privileged users can only move their own tasks
    if (req.body.status && req.body.status !== prevStatus) {
      const privileged = ['owner', 'admin'].includes(role);
      if (!privileged && prevAssigneeId !== req.user.id) {
        return res.status(403).json({ error: 'You can only move tasks assigned to you' });
      }
    }

    const allowed = ['title', 'description', 'status', 'priority', 'assignee_id', 'due_date', 'position', 'blocked', 'blocked_reason'];
    const setClauses = [];
    const values = [];
    for (const field of allowed) {
      if (field in req.body) {
        setClauses.push(`${field} = $${values.length + 1}`);
        values.push(req.body[field] ?? null);
      }
    }
    if (!setClauses.length) return res.status(400).json({ error: 'No fields to update' });
    setClauses.push('updated_at = NOW()');

    // Track when card moves columns
    if (req.body.status && req.body.status !== prevStatus) {
      setClauses.push('last_moved_at = NOW()');
    }

    // Clear blocked when moving to done
    if (req.body.status === 'done') {
      setClauses.push('blocked = false');
      setClauses.push('blocked_reason = NULL');
    }

    values.push(req.params.id);

    const result = await pool.query(
      `UPDATE tasks SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    const task = result.rows[0];

    // Fetch subtask counts + labels for the emitted event
    const extra = await pool.query(
      `SELECT
        (SELECT COUNT(*) FROM subtasks WHERE task_id = $1) as subtask_count,
        (SELECT COUNT(*) FROM subtasks WHERE task_id = $1 AND completed = true) as subtask_done,
        COALESCE(
          (SELECT json_agg(json_build_object('id', l.id, 'name', l.name, 'color', l.color))
           FROM task_labels tl JOIN labels l ON l.id = tl.label_id WHERE tl.task_id = $1),
          '[]'
        ) as labels`,
      [req.params.id]
    );
    task.subtask_count = parseInt(extra.rows[0].subtask_count);
    task.subtask_done = parseInt(extra.rows[0].subtask_done);
    task.labels = extra.rows[0].labels;

    // Fetch assignee name
    if (task.assignee_id) {
      const assigneeRes = await pool.query('SELECT name, avatar_url FROM users WHERE id = $1', [task.assignee_id]);
      if (assigneeRes.rows.length) {
        task.assignee_name = assigneeRes.rows[0].name;
        task.assignee_avatar = assigneeRes.rows[0].avatar_url;
      }
    }

    req.io.to(`project:${projectId}`).emit('task-updated', task);

    if (req.body.status && req.body.status !== prevStatus) {
      logActivity(projectId, req.user.id, `task_moved_${req.body.status}`, task.id);
      logStatusChange(task.id, projectId, req.user.id, prevStatus, req.body.status);
      runAutomationRules(projectId, 'status_changed', req.body.status, task);
    } else {
      logActivity(projectId, req.user.id, 'task_updated', task.id);
    }

    // Email new assignee if assignee_id changed
    const newAssigneeId = task.assignee_id;
    if (newAssigneeId && newAssigneeId !== prevAssigneeId && newAssigneeId !== req.user.id) {
      pool.query(
        `SELECT u.email, u.name as assignee_name,
                (SELECT name FROM users WHERE id = $2) as assigner_name,
                (SELECT name FROM projects WHERE id = $3) as project_name
         FROM users u WHERE u.id = $1`,
        [newAssigneeId, req.user.id, projectId]
      ).then(r => {
        if (!r.rows.length) return;
        const { email, assignee_name, assigner_name, project_name } = r.rows[0];
        sendAssignmentEmail({ to: email, assigneeName: assignee_name, assignerName: assigner_name, taskTitle: task.title || taskTitle, taskDescription: task.description || '', projectName: project_name, projectId });
      }).catch(() => {});
    }
    res.json(task);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const taskRes = await pool.query('SELECT project_id FROM tasks WHERE id = $1', [req.params.id]);
    if (!taskRes.rows.length) return res.status(404).json({ error: 'Task not found' });
    const projectId = taskRes.rows[0].project_id;
    if (!await isMember(projectId, req.user.id))
      return res.status(403).json({ error: 'Access denied' });
    await pool.query('DELETE FROM tasks WHERE id = $1', [req.params.id]);
    req.io.to(`project:${projectId}`).emit('task-deleted', req.params.id);
    logActivity(projectId, req.user.id, 'task_deleted', req.params.id);
    res.json({ message: 'Deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
