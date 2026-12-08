const router = require('express').Router();
const { pool } = require('../models/db');
const auth = require('../middleware/auth');

router.use(auth);

async function isMember(projectId, userId) {
  const r = await pool.query(
    'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2',
    [projectId, userId]
  );
  return r.rows.length > 0;
}

router.get('/project/:projectId', async (req, res) => {
  try {
    const pid = req.params.projectId;
    if (!await isMember(pid, req.user.id))
      return res.status(403).json({ error: 'Access denied' });

    // Run all queries in parallel
    const [
      overviewRes,
      memberStatsRes,
      throughputRes,
      cycleTimeRes,
      leadTimeRes,
      cumulativeFlowRes,
      blockerStatsRes,
      labelDistRes,
      activityHeatmapRes,
      burndownRes,
      blockerHistoryRes,
      overdueRes,
    ] = await Promise.all([

      // 1. Project overview: tasks by status, priority, overdue, blocked counts
      pool.query(`
        SELECT
          COUNT(*) as total_tasks,
          COUNT(*) FILTER (WHERE status = 'todo') as todo_count,
          COUNT(*) FILTER (WHERE status = 'in_progress') as in_progress_count,
          COUNT(*) FILTER (WHERE status = 'done') as done_count,
          COUNT(*) FILTER (WHERE priority = 'high') as high_priority,
          COUNT(*) FILTER (WHERE priority = 'medium') as medium_priority,
          COUNT(*) FILTER (WHERE priority = 'low') as low_priority,
          COUNT(*) FILTER (WHERE blocked = true) as blocked_count,
          COUNT(*) FILTER (WHERE due_date < CURRENT_DATE AND status != 'done') as overdue_count,
          COUNT(*) FILTER (WHERE status = 'done' AND updated_at >= NOW() - INTERVAL '7 days') as completed_this_week,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days') as created_this_week
        FROM tasks WHERE project_id = $1
      `, [pid]),

      // 2. Per-member contribution stats
      pool.query(`
        SELECT
          u.id, u.name, u.username, u.avatar_url, pm.role,
          (SELECT COUNT(*) FROM tasks t WHERE t.created_by = u.id AND t.project_id = $1) as tasks_created,
          (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.project_id = $1 AND t.status = 'done') as tasks_completed,
          (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.project_id = $1 AND t.status = 'in_progress') as tasks_in_progress,
          (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.project_id = $1 AND t.status = 'todo') as tasks_todo,
          (SELECT COUNT(*) FROM comments c JOIN tasks t ON t.id = c.task_id WHERE c.user_id = u.id AND t.project_id = $1) as comments_posted,
          (SELECT COUNT(*) FROM subtasks s JOIN tasks t ON t.id = s.task_id WHERE t.assignee_id = u.id AND t.project_id = $1 AND s.completed = true) as subtasks_completed,
          (SELECT ROUND(EXTRACT(EPOCH FROM AVG(
            CASE WHEN sc2.created_at IS NOT NULL THEN sc2.created_at - sc1.created_at END
          ))/3600, 1)
          FROM status_changes sc1
          JOIN status_changes sc2 ON sc2.task_id = sc1.task_id AND sc2.to_status = 'done'
          JOIN tasks t ON t.id = sc1.task_id
          WHERE sc1.to_status = 'in_progress' AND sc1.project_id = $1 AND t.assignee_id = u.id
          ) as avg_cycle_time_hours
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1
        ORDER BY tasks_completed DESC, tasks_created DESC
      `, [pid]),

      // 3. Throughput: tasks completed per week (last 12 weeks)
      pool.query(`
        SELECT
          DATE_TRUNC('week', sc.created_at)::date as week_start,
          COUNT(DISTINCT sc.task_id) as completed
        FROM status_changes sc
        WHERE sc.project_id = $1
          AND sc.to_status = 'done'
          AND sc.created_at >= NOW() - INTERVAL '12 weeks'
        GROUP BY DATE_TRUNC('week', sc.created_at)
        ORDER BY week_start
      `, [pid]),

      // 4. Average cycle time (in_progress → done) in hours
      pool.query(`
        SELECT
          ROUND(EXTRACT(EPOCH FROM AVG(sc_done.created_at - sc_ip.created_at))/3600, 1) as avg_hours,
          ROUND(EXTRACT(EPOCH FROM PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY sc_done.created_at - sc_ip.created_at))/3600, 1) as median_hours,
          COUNT(*) as sample_size
        FROM status_changes sc_ip
        JOIN status_changes sc_done ON sc_done.task_id = sc_ip.task_id AND sc_done.to_status = 'done'
        WHERE sc_ip.to_status = 'in_progress' AND sc_ip.project_id = $1
      `, [pid]),

      // 5. Average lead time (creation → done) in hours
      pool.query(`
        SELECT
          ROUND(EXTRACT(EPOCH FROM AVG(sc.created_at - t.created_at))/3600, 1) as avg_hours,
          ROUND(EXTRACT(EPOCH FROM PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY sc.created_at - t.created_at))/3600, 1) as median_hours,
          COUNT(*) as sample_size
        FROM status_changes sc
        JOIN tasks t ON t.id = sc.task_id
        WHERE sc.to_status = 'done' AND sc.project_id = $1
      `, [pid]),

      // 6. Cumulative flow: daily task counts per status (last 30 days)
      pool.query(`
        WITH days AS (
          SELECT generate_series(
            CURRENT_DATE - INTERVAL '30 days',
            CURRENT_DATE,
            '1 day'::interval
          )::date as day
        ),
        daily_counts AS (
          SELECT
            d.day,
            (SELECT COUNT(*) FROM tasks t WHERE t.project_id = $1 AND t.created_at::date <= d.day
              AND (t.status != 'done' OR t.updated_at::date >= d.day)
              AND t.status = 'todo') as todo,
            (SELECT COUNT(*) FROM tasks t WHERE t.project_id = $1 AND t.created_at::date <= d.day
              AND t.status = 'in_progress'
              AND t.last_moved_at::date <= d.day) as in_progress,
            (SELECT COUNT(*) FROM status_changes sc WHERE sc.project_id = $1
              AND sc.to_status = 'done' AND sc.created_at::date <= d.day) as done
          FROM days d
        )
        SELECT * FROM daily_counts ORDER BY day
      `, [pid]),

      // 7. Blocker stats
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE blocked = true) as currently_blocked,
          COUNT(*) FILTER (WHERE blocked_reason IS NOT NULL AND blocked_reason != '') as with_reasons
        FROM tasks WHERE project_id = $1
      `, [pid]),

      // 8. Label distribution
      pool.query(`
        SELECT l.id, l.name, l.color, COUNT(tl.task_id) as task_count
        FROM labels l
        LEFT JOIN task_labels tl ON tl.label_id = l.id
        LEFT JOIN tasks t ON t.id = tl.task_id AND t.project_id = $1
        WHERE l.project_id = $1
        GROUP BY l.id, l.name, l.color
        ORDER BY task_count DESC
      `, [pid]),

      // 9. Activity heatmap: day of week × hour (last 30 days)
      pool.query(`
        SELECT
          EXTRACT(DOW FROM al.created_at) as day_of_week,
          EXTRACT(HOUR FROM al.created_at) as hour,
          COUNT(*) as count
        FROM activity_log al
        WHERE al.project_id = $1 AND al.created_at >= NOW() - INTERVAL '30 days'
        GROUP BY EXTRACT(DOW FROM al.created_at), EXTRACT(HOUR FROM al.created_at)
        ORDER BY day_of_week, hour
      `, [pid]),

      // 10. Burndown: tasks remaining (not done) each day for last 30 days
      pool.query(`
        WITH days AS (
          SELECT generate_series(
            CURRENT_DATE - INTERVAL '30 days',
            CURRENT_DATE,
            '1 day'::interval
          )::date as day
        )
        SELECT
          d.day,
          (SELECT COUNT(*) FROM tasks t
           WHERE t.project_id = $1
             AND t.created_at::date <= d.day
             AND (t.status != 'done' OR NOT EXISTS (
               SELECT 1 FROM status_changes sc
               WHERE sc.task_id = t.id AND sc.to_status = 'done' AND sc.created_at::date <= d.day
             ))
          ) as remaining
        FROM days d
        ORDER BY d.day
      `, [pid]),

      // 11. Blocker history: tasks that were blocked most
      pool.query(`
        SELECT t.id, t.title, t.blocked, t.blocked_reason,
               u.name as assignee_name
        FROM tasks t
        LEFT JOIN users u ON u.id = t.assignee_id
        WHERE t.project_id = $1 AND t.blocked = true
        ORDER BY t.updated_at DESC
        LIMIT 10
      `, [pid]),

      // 12. Overdue tasks list
      pool.query(`
        SELECT t.id, t.title, t.due_date, t.status, t.priority,
               u.name as assignee_name,
               CURRENT_DATE - t.due_date as days_overdue
        FROM tasks t
        LEFT JOIN users u ON u.id = t.assignee_id
        WHERE t.project_id = $1 AND t.due_date < CURRENT_DATE AND t.status != 'done'
        ORDER BY t.due_date ASC
        LIMIT 20
      `, [pid]),

    ]);

    res.json({
      overview: overviewRes.rows[0],
      memberStats: memberStatsRes.rows,
      throughput: throughputRes.rows,
      cycleTime: cycleTimeRes.rows[0],
      leadTime: leadTimeRes.rows[0],
      cumulativeFlow: cumulativeFlowRes.rows,
      blockerStats: blockerStatsRes.rows[0],
      labelDistribution: labelDistRes.rows,
      activityHeatmap: activityHeatmapRes.rows,
      burndown: burndownRes.rows,
      blockedTasks: blockerHistoryRes.rows,
      overdueTasks: overdueRes.rows,
    });

  } catch (err) {
    console.error('[analytics]', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
