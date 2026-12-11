// Requires: npm install groq-sdk  (in backend/)
const router = require('express').Router();
const Groq = require('groq-sdk');
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

// Models that are NOT suitable for text generation
const SKIP_KEYWORDS = ['whisper', 'guard', 'vision', 'tts', 'embed', 'orpheus', 'safeguard', 'distil'];

let _groq = null;
let _model = null;

function getClient() {
  if (!_groq) _groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return _groq;
}

async function getModel(groq) {
  if (_model) return _model;
  try {
    const all = (await groq.models.list()).data.map(m => m.id);
    console.log(`[agent] available models: ${all.join(', ')}`);
    // Filter to chat-capable models
    const chat = all.filter(m => !SKIP_KEYWORDS.some(k => m.toLowerCase().includes(k)));
    if (chat.length) {
      // Prefer larger/more capable ones if name hints at size
      const sorted = chat.sort((a, b) => {
        const score = m => m.includes('70b') ? 3 : m.includes('8b') || m.includes('9b') ? 2 : 1;
        return score(b) - score(a);
      });
      _model = sorted[0];
    }
  } catch (err) {
    console.error('[agent] models.list() failed:', err.message);
  }
  if (!_model) return null; // will surface as error to user
  console.log(`[agent] selected model: ${_model}`);
  return _model;
}

// ─── Context Fetching ─────────────────────────────────────────────────────────

async function getProjectContext(projectId) {
  const [membersRes, tasksRes, sprintsRes, labelsRes] = await Promise.all([
    pool.query(
      `SELECT u.id, u.name, u.username, pm.role
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1`, [projectId]
    ),
    pool.query(
      `SELECT t.id, t.title, t.status, t.priority, t.assignee_id, t.due_date,
              u.username as assignee_username
       FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.project_id = $1 ORDER BY t.created_at DESC LIMIT 50`, [projectId]
    ),
    pool.query(
      `SELECT id, name, status FROM sprints WHERE project_id = $1 ORDER BY created_at DESC LIMIT 10`, [projectId]
    ),
    pool.query(
      `SELECT id, name, color FROM labels WHERE project_id = $1 ORDER BY name`, [projectId]
    ),
  ]);
  return {
    members: membersRes.rows,
    tasks: tasksRes.rows,
    sprints: sprintsRes.rows,
    labels: labelsRes.rows,
  };
}

// ─── Tool Execution ───────────────────────────────────────────────────────────

async function executeTool(toolName, args, context, projectId, userId, io) {
  const { members, tasks, sprints, labels, createdTasks } = context;

  function resolveUserId(username) {
    if (!username) return null;
    const m = members.find(m =>
      m.username.toLowerCase() === username.toLowerCase() ||
      m.name.toLowerCase().includes(username.toLowerCase())
    );
    return m ? m.id : null;
  }

  function resolveTaskId(title) {
    const needle = title.toLowerCase();
    const created = createdTasks.find(t =>
      t.title.toLowerCase().includes(needle) || needle.includes(t.title.toLowerCase())
    );
    if (created) return created.id;
    const existing = tasks.find(t =>
      t.title.toLowerCase().includes(needle) || needle.includes(t.title.toLowerCase())
    );
    return existing ? existing.id : null;
  }

  function resolveSprintId(name) {
    const needle = name.toLowerCase();
    const s = sprints.find(s =>
      s.name.toLowerCase().includes(needle) || needle.includes(s.name.toLowerCase())
    );
    return s ? s.id : null;
  }

  function resolveLabelId(name) {
    const needle = name.toLowerCase();
    const l = labels.find(l =>
      l.name.toLowerCase().includes(needle) || needle.includes(l.name.toLowerCase())
    );
    return l ? l.id : null;
  }

  try {
    if (toolName === 'create_project') {
      const r = await pool.query(
        'INSERT INTO projects (name, description, owner_id) VALUES ($1, $2, $3) RETURNING *',
        [args.name, args.description || null, userId]
      );
      await pool.query(
        'INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3)',
        [r.rows[0].id, userId, 'owner']
      );
      return { ok: true, project_id: r.rows[0].id, message: `Created project "${args.name}"` };
    }

    if (toolName === 'invite_member') {
      if (!projectId) return { ok: false, message: 'No project selected' };
      const userRes = await pool.query('SELECT id FROM users WHERE username = $1', [args.username]);
      if (!userRes.rows.length) return { ok: false, message: `User @${args.username} not found` };
      await pool.query(
        'INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [projectId, userRes.rows[0].id, args.role || 'member']
      );
      members.push({ id: userRes.rows[0].id, username: args.username, name: args.username, role: args.role || 'member' });
      return { ok: true, message: `Invited @${args.username} as ${args.role || 'member'}` };
    }

    if (toolName === 'create_task') {
      if (!projectId) return { ok: false, message: 'No project selected' };
      const assigneeId = resolveUserId(args.assignee_username);
      const r = await pool.query(
        `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, created_by, due_date, estimate_minutes, last_moved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW()) RETURNING *`,
        [
          projectId, args.title, args.description || null,
          args.status || 'todo', args.priority || 'medium',
          assigneeId, userId, args.due_date || null,
          args.estimate_minutes || null,
        ]
      );
      const task = r.rows[0];
      task.subtask_count = 0; task.subtask_done = 0; task.labels = [];
      if (io) io.to(`project:${projectId}`).emit('task-created', task);
      createdTasks.push({ id: task.id, title: task.title });
      return { ok: true, task_id: task.id, message: `Created task "${args.title}"` };
    }

    if (toolName === 'create_subtasks') {
      const taskId = resolveTaskId(args.task_title);
      if (!taskId) return { ok: false, message: `Task "${args.task_title}" not found` };
      const created = [];
      for (const sub of args.subtasks) {
        const maxPos = await pool.query(
          'SELECT COALESCE(MAX(position), -1) + 1 as next_pos FROM subtasks WHERE task_id = $1', [taskId]
        );
        await pool.query(
          'INSERT INTO subtasks (task_id, title, description, position) VALUES ($1, $2, $3, $4)',
          [taskId, sub.title, sub.description || null, maxPos.rows[0].next_pos]
        );
        created.push(sub.title);
      }
      return { ok: true, message: `Added ${created.length} subtasks to "${args.task_title}": ${created.join(', ')}` };
    }

    if (toolName === 'update_task') {
      const taskId = resolveTaskId(args.task_title);
      if (!taskId) return { ok: false, message: `Task "${args.task_title}" not found` };
      const setClauses = ['updated_at = NOW()'];
      const values = [];
      const add = (col, val) => { setClauses.push(`${col} = $${values.length + 1}`); values.push(val); };
      if (args.title) add('title', args.title);
      if (args.description !== undefined) add('description', args.description);
      if (args.priority) add('priority', args.priority);
      if (args.status) { add('status', args.status); add('last_moved_at', new Date()); }
      if (args.due_date !== undefined) add('due_date', args.due_date || null);
      if (args.blocked !== undefined) add('blocked', args.blocked);
      if (args.blocked_reason !== undefined) add('blocked_reason', args.blocked_reason);
      if (args.assignee_username) {
        const aid = resolveUserId(args.assignee_username);
        if (aid) add('assignee_id', aid);
      }
      if (setClauses.length === 1) return { ok: false, message: 'Nothing to update' };
      values.push(taskId);
      const r = await pool.query(
        `UPDATE tasks SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`, values
      );
      if (io) io.to(`project:${projectId}`).emit('task-updated', r.rows[0]);
      return { ok: true, message: `Updated task "${args.task_title}"` };
    }

    if (toolName === 'move_tasks') {
      const moved = [];
      for (const title of args.task_titles) {
        const taskId = resolveTaskId(title);
        if (!taskId) { moved.push(`"${title}" not found`); continue; }
        await pool.query(
          'UPDATE tasks SET status = $1, last_moved_at = NOW(), updated_at = NOW() WHERE id = $2',
          [args.status, taskId]
        );
        const r = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
        if (io) io.to(`project:${projectId}`).emit('task-updated', r.rows[0]);
        moved.push(`"${title}"`);
      }
      return { ok: true, message: `Moved ${moved.join(', ')} to ${args.status}` };
    }

    if (toolName === 'create_sprint') {
      if (!projectId) return { ok: false, message: 'No project selected' };
      const r = await pool.query(
        'INSERT INTO sprints (project_id, name, goal, start_date, end_date) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [projectId, args.name, args.goal || null, args.start_date || null, args.end_date || null]
      );
      sprints.push({ id: r.rows[0].id, name: r.rows[0].name, status: r.rows[0].status });
      return { ok: true, sprint_id: r.rows[0].id, message: `Created sprint "${args.name}"` };
    }

    if (toolName === 'add_tasks_to_sprint') {
      const sprintId = resolveSprintId(args.sprint_name);
      if (!sprintId) return { ok: false, message: `Sprint "${args.sprint_name}" not found` };
      const added = [];
      for (const title of args.task_titles) {
        const taskId = resolveTaskId(title);
        if (!taskId) { added.push(`"${title}" not found`); continue; }
        await pool.query(
          'INSERT INTO sprint_tasks (sprint_id, task_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [sprintId, taskId]
        );
        added.push(`"${title}"`);
      }
      return { ok: true, message: `Added ${added.join(', ')} to sprint "${args.sprint_name}"` };
    }

    if (toolName === 'create_label') {
      if (!projectId) return { ok: false, message: 'No project selected' };
      const r = await pool.query(
        'INSERT INTO labels (project_id, name, color) VALUES ($1, $2, $3) RETURNING *',
        [projectId, args.name, args.color || '#6366f1']
      );
      labels.push({ id: r.rows[0].id, name: r.rows[0].name, color: r.rows[0].color });
      return { ok: true, label_id: r.rows[0].id, message: `Created label "${args.name}"` };
    }

    if (toolName === 'assign_label') {
      const taskId = resolveTaskId(args.task_title);
      if (!taskId) return { ok: false, message: `Task "${args.task_title}" not found` };
      let labelId = resolveLabelId(args.label_name);
      if (!labelId) {
        const r = await pool.query(
          'INSERT INTO labels (project_id, name, color) VALUES ($1, $2, $3) RETURNING *',
          [projectId, args.label_name, '#6366f1']
        );
        labelId = r.rows[0].id;
        labels.push({ id: labelId, name: args.label_name, color: '#6366f1' });
      }
      await pool.query(
        'INSERT INTO task_labels (task_id, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [taskId, labelId]
      );
      return { ok: true, message: `Assigned label "${args.label_name}" to "${args.task_title}"` };
    }

    if (toolName === 'add_comment') {
      const taskId = resolveTaskId(args.task_title);
      if (!taskId) return { ok: false, message: `Task "${args.task_title}" not found` };
      const r = await pool.query(
        `INSERT INTO comments (task_id, user_id, content) VALUES ($1, $2, $3)
         RETURNING *, (SELECT name FROM users WHERE id = $2) as author_name`,
        [taskId, userId, args.content]
      );
      if (io) io.to(`project:${projectId}`).emit('comment-created', r.rows[0]);
      return { ok: true, message: `Added comment to "${args.task_title}"` };
    }

    if (toolName === 'delete_task') {
      const taskId = resolveTaskId(args.task_title);
      if (!taskId) return { ok: false, message: `Task "${args.task_title}" not found` };
      await pool.query('DELETE FROM tasks WHERE id = $1', [taskId]);
      if (io) io.to(`project:${projectId}`).emit('task-deleted', taskId);
      return { ok: true, message: `Deleted task "${args.task_title}"` };
    }

    return { ok: false, message: `Unknown tool: ${toolName}` };
  } catch (err) {
    console.error(`[agent tool ${toolName}]`, err.message);
    return { ok: false, message: `Tool error: ${err.message}` };
  }
}

// ─── Main Route ───────────────────────────────────────────────────────────────

router.post('/', async (req, res) => {
  try {
    if (!process.env.GROQ_API_KEY) return res.status(500).json({ error: 'GROQ_API_KEY not configured on server.' });
    const { message, projectId } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required' });

    if (projectId) {
      const memberCheck = await pool.query(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
        [projectId, req.user.id]
      );
      if (!memberCheck.rows.length) return res.status(403).json({ error: 'Access denied' });
    }

    let ctx = { members: [], tasks: [], sprints: [], labels: [], createdTasks: [] };
    if (projectId) {
      const fetched = await getProjectContext(projectId);
      ctx = { ...fetched, createdTasks: [] };
    }

    const userRes = await pool.query('SELECT name, username FROM users WHERE id = $1', [req.user.id]);
    const userName = userRes.rows[0]?.name || 'User';
    const today = new Date().toISOString().split('T')[0];

    const systemPrompt = `You are an AI assistant for TaskFlow, a project management app. Today's date is ${today}.
The user is "${userName}".

${projectId ? `Current project context:
Members: ${ctx.members.map(m => `@${m.username} (${m.name}, ${m.role})`).join(', ') || 'none'}
Tasks (latest 50): ${ctx.tasks.map(t => `"${t.title}" [${t.status}, ${t.priority}${t.assignee_username ? ', @' + t.assignee_username : ''}]`).join(' | ') || 'none'}
Sprints: ${ctx.sprints.map(s => `"${s.name}" [${s.status}]`).join(', ') || 'none'}
Labels: ${ctx.labels.map(l => `"${l.name}"`).join(', ') || 'none'}` : 'No project context — you can create a new project.'}

IMPORTANT: You MUST respond with ONLY a valid JSON object in this exact format, no other text:
{
  "actions": [
    { "tool": "<tool_name>", "args": { ... } },
    ...
  ],
  "reply": "Brief friendly summary of what was done"
}

Available tools and their args:
- create_project: { name, description? }
- invite_member: { username, role? } (role: admin/developer/tester/member)
- create_task: { title, description?, priority?, status?, assignee_username?, due_date?, estimate_minutes? }
- create_subtasks: { task_title, subtasks: [{title, description?}] }
- update_task: { task_title, title?, description?, priority?, status?, assignee_username?, due_date?, blocked?, blocked_reason? }
- move_tasks: { task_titles: [], status }
- create_sprint: { name, goal?, start_date?, end_date? }
- add_tasks_to_sprint: { sprint_name, task_titles: [] }
- create_label: { name, color? }
- assign_label: { task_title, label_name }
- add_comment: { task_title, content }
- delete_task: { task_title }

Rules:
- List ALL actions needed in the "actions" array — execute everything in one response.
- For due dates like "next Friday", calculate from today (${today}) and use YYYY-MM-DD format.
- Use exact usernames from the Members list when assigning.
- If the user asks to create a project AND tasks, include both create_project and create_task actions.
- If something can't be done (user not found etc), skip it and mention in the reply.
- The "reply" field should be a friendly 1-2 sentence summary of what was done.
- Output ONLY the JSON object. No markdown, no code blocks, no extra text.`;

    const groq = getClient();
    const model = await getModel(groq);
    if (!model) return res.status(500).json({ error: 'No chat models available on this Groq account. Check console.groq.com/docs/models.' });

    const response = await groq.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message.trim() },
      ],
      temperature: 0.2,
      max_tokens: 2048,
    });

    const rawContent = response.choices[0].message.content || '';
    console.log(`[agent] raw response: ${rawContent.substring(0, 300)}`);

    // Parse JSON — handle cases where model wraps in markdown code blocks
    let parsed;
    try {
      const cleaned = rawContent.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      const match = rawContent.match(/\{[\s\S]*\}/);
      if (match) {
        try { parsed = JSON.parse(match[0]); } catch { /* fall through */ }
      }
    }

    if (!parsed || !Array.isArray(parsed.actions)) {
      // Model didn't follow JSON format — return its text as-is
      return res.json({ reply: rawContent || 'Done.', actions: [] });
    }

    // Execute all actions
    const actions = [];
    for (const action of parsed.actions) {
      if (!action.tool || !action.args) continue;
      const result = await executeTool(action.tool, action.args, ctx, projectId, req.user.id, req.io);
      actions.push({ tool: action.tool, result });
    }

    return res.json({ reply: parsed.reply || 'Done.', actions });
  } catch (err) {
    console.error('[agent]', err.message);
    res.status(500).json({ error: err.message || 'Agent error' });
  }
});

module.exports = router;
