const jwt = require('jsonwebtoken');
const { pool } = require('../models/db');

// Track online users per project: { projectId: Map<socketId, { id, name, avatar_url }> }
const projectPresence = {};

function getPresenceList(projectId) {
  const map = projectPresence[projectId];
  if (!map) return [];
  const seen = new Set();
  const result = [];
  for (const user of map.values()) {
    if (!seen.has(user.id)) {
      seen.add(user.id);
      result.push(user);
    }
  }
  return result;
}

function registerSocketHandlers(io) {
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Authentication required'));
    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    // Fetch full user info for presence
    let userInfo = { id: socket.user.id, name: 'User' };
    try {
      const r = await pool.query('SELECT id, name, avatar_url FROM users WHERE id = $1', [socket.user.id]);
      if (r.rows.length) userInfo = r.rows[0];
    } catch { /* use fallback */ }

    socket.userData = userInfo;
    socket.join(`user:${userInfo.id}`);
    console.log(`User ${userInfo.name} (${userInfo.id}) connected`);

    socket.on('join-project', (projectId) => {
      socket.join(`project:${projectId}`);
      socket.currentProject = projectId;

      if (!projectPresence[projectId]) projectPresence[projectId] = new Map();
      projectPresence[projectId].set(socket.id, userInfo);

      io.to(`project:${projectId}`).emit('presence-update', getPresenceList(projectId));
    });

    socket.on('leave-project', (projectId) => {
      socket.leave(`project:${projectId}`);
      if (projectPresence[projectId]) {
        projectPresence[projectId].delete(socket.id);
        if (projectPresence[projectId].size === 0) delete projectPresence[projectId];
        else io.to(`project:${projectId}`).emit('presence-update', getPresenceList(projectId));
      }
    });

    socket.on('disconnect', () => {
      console.log(`User ${userInfo.name} (${userInfo.id}) disconnected`);
      const pid = socket.currentProject;
      if (pid && projectPresence[pid]) {
        projectPresence[pid].delete(socket.id);
        if (projectPresence[pid].size === 0) delete projectPresence[pid];
        else io.to(`project:${pid}`).emit('presence-update', getPresenceList(pid));
      }
    });
  });
}

module.exports = { registerSocketHandlers };
