require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const { pool } = require('./models/db');
const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const commentRoutes = require('./routes/comments');
const subtaskRoutes = require('./routes/subtasks');
const labelRoutes = require('./routes/labels');
const analyticsRoutes = require('./routes/analytics');
const notificationsRoutes = require('./routes/notifications');
const timelogsRoutes = require('./routes/timelogs');
const sprintsRoutes = require('./routes/sprints');
const dependenciesRoutes = require('./routes/dependencies');
const agentRoutes = require('./routes/agent');
const { registerSocketHandlers } = require('./sockets/taskSocket');
const { sendDueDateReminderEmail } = require('./services/email');

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === (process.env.CLIENT_URL || 'http://localhost:5173')) return true;
  if (origin === 'http://localhost:5173') return true;
  if (origin.endsWith('.vercel.app')) return true;
  return false;
}

const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) callback(null, true);
    else callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
};

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: (origin, callback) => { if (isAllowedOrigin(origin)) callback(null, true); else callback(new Error('CORS')); }, methods: ['GET', 'POST'] }
});

const PORT = process.env.PORT || 5000;

app.use(cors(corsOptions));
app.use(express.json());
app.use((req, _res, next) => { req.io = io; next(); });

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/subtasks', subtaskRoutes);
app.use('/api/labels', labelRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/time-logs', timelogsRoutes);
app.use('/api/sprints', sprintsRoutes);
app.use('/api/dependencies', dependenciesRoutes);
app.use('/api/agent', agentRoutes);

registerSocketHandlers(io);

async function checkDueDateReminders() {
  try {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr = tomorrow.toISOString().split('T')[0];
    const tasks = await pool.query(
      `SELECT t.id, t.title, t.due_date, u.email, u.name as assignee_name, p.name as project_name, t.project_id
       FROM tasks t
       JOIN users u ON u.id = t.assignee_id
       JOIN projects p ON p.id = t.project_id
       WHERE t.due_date = $1 AND t.status != 'done' AND t.assignee_id IS NOT NULL`,
      [dateStr]
    );
    for (const task of tasks.rows) {
      sendDueDateReminderEmail({
        to: task.email,
        assigneeName: task.assignee_name,
        taskTitle: task.title,
        projectName: task.project_name,
        projectId: task.project_id,
        dueDate: dateStr,
      });
    }
    if (tasks.rows.length) console.log(`[reminders] Sent ${tasks.rows.length} due-date reminders`);
  } catch (err) {
    console.error('[reminders] error:', err.message);
  }
}
setInterval(checkDueDateReminders, 3600 * 1000);
setTimeout(checkDueDateReminders, 5000);

server.listen(PORT, () => console.log(`Task Manager backend running on port ${PORT}`));
