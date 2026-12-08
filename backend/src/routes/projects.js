const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

const ALLOWED_ROLES = ['owner', 'admin', 'developer', 'tester', 'member'];

async function getCallerRole(projectId, userId) {
  const r = await pool.query(
    'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
    [projectId, userId]
  );
  return r.rows.length ? r.rows[0].role : null;
}

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, pm.role, u.name as owner_name
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
       JOIN users u ON u.id = p.owner_id
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Project name required' });
    const result = await pool.query(
      'INSERT INTO projects (name, description, owner_id) VALUES ($1, $2, $3) RETURNING *',
      [name, description || null, req.user.id]
    );
    await pool.query(
      'INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3)',
      [result.rows[0].id, req.user.id, 'owner']
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Update project settings (WIP limits, auto-archive)
router.patch('/:id/settings', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Only project owners and admins can change settings' });

    const allowed = ['wip_limit_todo', 'wip_limit_in_progress', 'wip_limit_done', 'auto_archive_days'];
    const setClauses = [];
    const values = [];
    for (const field of allowed) {
      if (field in req.body) {
        setClauses.push(`${field} = $${values.length + 1}`);
        values.push(req.body[field] === '' || req.body[field] === null ? null : parseInt(req.body[field]) || null);
      }
    }
    if (!setClauses.length) return res.status(400).json({ error: 'No fields to update' });
    values.push(req.params.id);
    const result = await pool.query(
      `UPDATE projects SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get project settings
router.get('/:id/settings', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole) return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      'SELECT wip_limit_todo, wip_limit_in_progress, wip_limit_done, auto_archive_days FROM projects WHERE id = $1',
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Project not found' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:id/members', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole) return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      `SELECT pm.role, pm.joined_at, u.id, u.name, u.username, u.avatar_url
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1
       ORDER BY pm.joined_at ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/invite', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Only project owners and admins can invite members' });

    const { username, role = 'member' } = req.body;
    if (!ALLOWED_ROLES.includes(role))
      return res.status(400).json({ error: 'Invalid role' });

    const user = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (!user.rows.length) return res.status(404).json({ error: 'User not found' });

    await pool.query(
      'INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (project_id, user_id) DO NOTHING',
      [req.params.id, user.rows[0].id, role]
    );
    res.json({ message: 'Member added' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/:id/members/:userId/role', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Access denied' });
    const { role } = req.body;
    if (!ALLOWED_ROLES.includes(role))
      return res.status(400).json({ error: 'Invalid role' });
    await pool.query(
      'UPDATE project_members SET role = $1 WHERE project_id = $2 AND user_id = $3',
      [role, req.params.id, req.params.userId]
    );
    res.json({ message: 'Role updated' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id/members/:userId', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Access denied' });
    const targetRole = await getCallerRole(req.params.id, req.params.userId);
    if (targetRole === 'owner')
      return res.status(400).json({ error: 'Cannot remove the project owner' });
    await pool.query(
      'DELETE FROM project_members WHERE project_id = $1 AND user_id = $2',
      [req.params.id, req.params.userId]
    );
    res.json({ message: 'Member removed' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (callerRole !== 'owner')
      return res.status(403).json({ error: 'Only the project owner can delete this project' });
    await pool.query('DELETE FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    res.json({ message: 'Project deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:id/activity', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole) return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      `SELECT al.*, u.name as user_name, u.username
       FROM activity_log al LEFT JOIN users u ON u.id = al.user_id
       WHERE al.project_id = $1
       ORDER BY al.created_at DESC LIMIT 50`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Automation rules CRUD
router.get('/:id/rules', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole) return res.status(403).json({ error: 'Access denied' });
    const result = await pool.query(
      'SELECT * FROM automation_rules WHERE project_id = $1 ORDER BY created_at',
      [req.params.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/rules', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Only owners and admins can create rules' });
    const { trigger_event, trigger_value, action_type, action_value } = req.body;
    if (!trigger_event || !action_type) return res.status(400).json({ error: 'Trigger and action required' });
    const result = await pool.query(
      'INSERT INTO automation_rules (project_id, trigger_event, trigger_value, action_type, action_value) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.params.id, trigger_event, trigger_value || null, action_type, action_value || null]
    );
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id/rules/:ruleId', async (req, res) => {
  try {
    const callerRole = await getCallerRole(req.params.id, req.user.id);
    if (!callerRole || !['owner', 'admin'].includes(callerRole))
      return res.status(403).json({ error: 'Access denied' });
    await pool.query('DELETE FROM automation_rules WHERE id = $1 AND project_id = $2', [req.params.ruleId, req.params.id]);
    res.json({ message: 'Deleted' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
