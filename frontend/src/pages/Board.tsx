import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import { DndContext, DragEndEvent, DragStartEvent, DragOverlay, useDraggable, useDroppable } from '@dnd-kit/core';

// ─── Light theme (used for typing) ───────────────────────────
const LIGHT_THEME = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', danger: '#ef4444', dangerLight: '#fee2e2',
  success: '#22c55e', successLight: '#dcfce7',
  warning: '#f59e0b', warningLight: '#fef3c7',
  blocked: '#ef4444', blockedLight: '#fef2f2', blockedBorder: '#fca5a5',
  radius: '10px',
  shadow: '0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)',
  shadowMd: '0 4px 12px rgba(0,0,0,0.08)',
  shadowLg: '0 20px 50px rgba(0,0,0,0.14)',
};

type ThemeColors = typeof LIGHT_THEME;

const DARK_THEME: ThemeColors = {
  primary: '#818cf8', primaryDark: '#6366f1', primaryLight: '#312e81',
  bg: '#0f172a', surface: '#1e293b', border: '#334155',
  text: '#f1f5f9', muted: '#94a3b8', danger: '#f87171', dangerLight: '#450a0a',
  success: '#4ade80', successLight: '#052e16',
  warning: '#fbbf24', warningLight: '#451a03',
  blocked: '#f87171', blockedLight: '#450a0a', blockedBorder: '#dc2626',
  radius: '10px',
  shadow: '0 1px 3px rgba(0,0,0,0.3)',
  shadowMd: '0 4px 12px rgba(0,0,0,0.4)',
  shadowLg: '0 20px 50px rgba(0,0,0,0.5)',
};

const api = axios.create({ baseURL: `${(import.meta.env.VITE_API_URL as string) || ''}/api` });
api.interceptors.request.use(c => { c.headers.Authorization = `Bearer ${localStorage.getItem('token')}`; return c; });

// ─── Interfaces ───────────────────────────────────────────────
interface Label { id: string; name: string; color: string; }
interface Task {
  id: string; title: string; description?: string;
  status: 'todo' | 'in_progress' | 'done';
  priority: 'low' | 'medium' | 'high';
  assignee_name?: string; assignee_id?: string; due_date?: string;
  blocked?: boolean; blocked_reason?: string;
  last_moved_at?: string;
  subtask_count?: number; subtask_done?: number;
  labels?: Label[];
  created_at?: string;
  estimate_minutes?: number;
}
interface Subtask { id: string; task_id: string; title: string; completed: boolean; position: number; description?: string; due_date?: string; }
interface Comment { id: string; task_id: string; content: string; author_name: string; created_at: string; }
interface Member { id: string; name: string; username: string; role: string; }
interface PresenceUser { id: string; name: string; avatar_url?: string; }
interface ProjectSettings {
  wip_limit_todo: number | null;
  wip_limit_in_progress: number | null;
  wip_limit_done: number | null;
  auto_archive_days: number | null;
}
interface Sprint { id: string; name: string; goal?: string; start_date?: string; end_date?: string; status: string; task_count: number; done_count: number; }
interface AppNotification { id: string; type: string; message: string; read: boolean; created_at: string; project_name?: string; task_title?: string; }
interface TimeLog { id: string; minutes: number; note?: string; user_name: string; logged_at: string; }
interface Dependency { id: string; title: string; status: string; priority: string; }
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  actions?: { tool: string; result: { ok: boolean; message: string } }[];
}

// ─── Constants ────────────────────────────────────────────────
const COLUMNS: { key: Task['status']; label: string; dot: string; accent: string; border: string; wipKey: keyof ProjectSettings }[] = [
  { key: 'todo',        label: 'To Do',       dot: '#94a3b8', accent: '#f8fafc', border: '#e2e8f0', wipKey: 'wip_limit_todo' },
  { key: 'in_progress', label: 'In Progress',  dot: '#f59e0b', accent: '#fffbeb', border: '#fde68a', wipKey: 'wip_limit_in_progress' },
  { key: 'done',        label: 'Done',         dot: '#22c55e', accent: '#f0fdf4', border: '#bbf7d0', wipKey: 'wip_limit_done' },
];

const PRIORITY_STYLE: Record<string, { background: string; color: string }> = {
  high:   { background: '#fee2e2', color: '#dc2626' },
  medium: { background: '#fef3c7', color: '#d97706' },
  low:    { background: '#dcfce7', color: '#16a34a' },
};

const ACTION_LABELS: Record<string, string> = {
  task_created: 'created a task', task_updated: 'updated a task', task_deleted: 'deleted a task',
  task_moved_todo: 'moved a task to To Do', task_moved_in_progress: 'moved a task to In Progress', task_moved_done: 'moved a task to Done',
};

const AVATAR_COLORS = ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#06b6d4','#f97316'];

const DUE_STYLES: Record<string, { color: string; fontWeight: number; bg?: string }> = {
  overdue:  { color: '#dc2626', fontWeight: 700, bg: '#fee2e2' },
  today:    { color: '#dc2626', fontWeight: 700 },
  tomorrow: { color: '#d97706', fontWeight: 600 },
  soon:     { color: '#d97706', fontWeight: 500 },
  normal:   { color: '#64748b', fontWeight: 400 },
};

// ─── Utilities ────────────────────────────────────────────────
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[Math.abs(h)];
}

function isOverdue(task: Task): boolean {
  if (!task.due_date || task.status === 'done') return false;
  return new Date(task.due_date) < new Date();
}

function relativeDue(task: Task): { text: string; urgent: 'overdue' | 'today' | 'tomorrow' | 'soon' | 'normal' } | null {
  if (!task.due_date) return null;
  if (task.status === 'done') return { text: new Date(task.due_date).toLocaleDateString(), urgent: 'normal' };
  const now = new Date(); now.setHours(0,0,0,0);
  const due = new Date(task.due_date); due.setHours(0,0,0,0);
  const diff = Math.floor((due.getTime() - now.getTime()) / 86400000);
  if (diff < 0) return { text: `${Math.abs(diff)}d overdue`, urgent: 'overdue' };
  if (diff === 0) return { text: 'Due today', urgent: 'today' };
  if (diff === 1) return { text: 'Due tomorrow', urgent: 'tomorrow' };
  if (diff <= 3) return { text: `Due in ${diff}d`, urgent: 'soon' };
  return { text: new Date(task.due_date).toLocaleDateString(), urgent: 'normal' };
}

function cardAge(task: Task): number {
  if (!task.last_moved_at) return 0;
  return Math.floor((Date.now() - new Date(task.last_moved_at).getTime()) / 86400000);
}

function formatMinutes(m: number): string {
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

function renderMentions(content: string, theme: ThemeColors): React.ReactNode {
  const parts = content.split(/(@\w+)/g);
  return parts.map((part, i) =>
    /^@\w+$/.test(part)
      ? <span key={i} style={{ background: theme.primaryLight, color: theme.primaryDark, borderRadius: 3, padding: '0 3px', fontWeight: 600, fontSize: 12 }}>{part}</span>
      : part
  );
}

// ─── TaskCard ─────────────────────────────────────────────────
function TaskCard({ task, onClick, focused, selected, onSelect, theme }: {
  task: Task; onClick: () => void; focused?: boolean;
  selected?: boolean; onSelect?: (id: string, checked: boolean) => void;
  theme: ThemeColors;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const [hovered, setHovered] = useState(false);
  const draggedRef = useRef(false);
  const p = PRIORITY_STYLE[task.priority] ?? PRIORITY_STYLE.medium;
  const overdue = isOverdue(task);
  const due = relativeDue(task);
  const dueStyle = due ? DUE_STYLES[due.urgent] : null;
  const age = cardAge(task);
  const aged = task.status !== 'done' && age >= 5;
  const subtaskTotal = task.subtask_count ?? 0;
  const subtaskDone = task.subtask_done ?? 0;
  const labels = task.labels ?? [];

  function handleDoubleClick() {
    if (draggedRef.current) { draggedRef.current = false; return; }
    onClick();
  }

  return (
    <div ref={setNodeRef} {...listeners} {...attributes}
      onDoubleClick={handleDoubleClick}
      onPointerDown={() => { draggedRef.current = false; }}
      onPointerMove={() => { draggedRef.current = true; }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="task-card"
      data-dragging={isDragging ? 'true' : 'false'}
      style={{
        background: isDragging ? 'transparent' : task.blocked ? theme.blockedLight : theme.surface,
        padding: '13px 14px', borderRadius: theme.radius, marginBottom: 8,
        boxShadow: isDragging ? 'none' : theme.shadow,
        opacity: isDragging ? 0 : aged ? 0.6 : 1,
        transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined,
        userSelect: 'none', position: 'relative',
        border: isDragging ? `2px dashed ${theme.border}` : task.blocked ? `1.5px solid ${theme.blockedBorder}` : `1px solid ${overdue ? '#fca5a5' : theme.border}`,
        borderLeft: isDragging ? `2px dashed ${theme.border}` : `3px solid ${task.blocked ? theme.blocked : overdue ? theme.danger : (PRIORITY_STYLE[task.priority]?.color || theme.border)}`,
        transition: isDragging ? 'none' : 'opacity 0.3s ease',
        outline: focused ? `2px solid ${theme.primary}` : selected ? `2px solid ${theme.primary}` : 'none',
        outlineOffset: 2,
      }}>

      {/* Checkbox for bulk select */}
      <div
        style={{
          position: 'absolute', top: 10, left: 10,
          opacity: selected || hovered ? 1 : 0,
          transition: 'opacity 0.15s',
          zIndex: 2,
        }}
        onClick={e => { e.stopPropagation(); onSelect?.(task.id, !selected); }}
      >
        <input type="checkbox" checked={!!selected} onChange={() => {}}
          style={{ width: 15, height: 15, accentColor: theme.primary, cursor: 'pointer' }} />
      </div>

      {/* expand hint */}
      <div style={{
        position: 'absolute', top: 8, right: 8,
        opacity: hovered && !isDragging ? 1 : 0,
        transition: 'opacity 0.15s ease',
        fontSize: 11, color: theme.muted, background: theme.bg,
        border: `1px solid ${theme.border}`, borderRadius: 4,
        padding: '1px 5px', pointerEvents: 'none', lineHeight: 1.6,
      }}>
        dbl-click
      </div>

      {/* Blocked badge */}
      {task.blocked && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 7 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: theme.danger, padding: '1px 7px', borderRadius: 4 }}>BLOCKED</span>
          {task.blocked_reason && <span style={{ fontSize: 10, color: theme.danger, fontStyle: 'italic' }}>{task.blocked_reason}</span>}
        </div>
      )}

      {/* Card aging indicator */}
      {aged && (
        <div style={{ position: 'absolute', top: 8, left: -1, background: '#94a3b8', color: '#fff', fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: '0 3px 3px 0' }}>
          {age}d stale
        </div>
      )}

      <p style={{ margin: '0 0 7px', fontWeight: 600, fontSize: 13, color: theme.text, lineHeight: 1.4, paddingRight: hovered ? 60 : 0, paddingLeft: selected || hovered ? 20 : 0, paddingTop: aged ? 12 : 0 }}>{task.title}</p>

      {/* Labels */}
      {labels.length > 0 && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
          {labels.map(l => (
            <span key={l.id} style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 3, background: l.color + '22', color: l.color, border: `1px solid ${l.color}44` }}>{l.name}</span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ padding: '2px 7px', borderRadius: 5, fontSize: 11, fontWeight: 700, ...p }}>{task.priority}</span>
        {task.assignee_name && (
          <span style={{ fontSize: 11, color: theme.muted, background: theme.bg, padding: '2px 7px', borderRadius: 5, border: `1px solid ${theme.border}` }}>
            @{task.assignee_name}
          </span>
        )}
        {due && (
          <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, ...dueStyle, background: dueStyle?.bg || 'transparent' }}>
            {due.urgent === 'overdue' ? '⚠ ' : ''}{due.text}
          </span>
        )}
        {subtaskTotal > 0 && (
          <span style={{ fontSize: 11, color: subtaskDone === subtaskTotal ? theme.success : theme.muted, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
            <span style={{ display: 'inline-block', width: 28, height: 4, background: theme.border, borderRadius: 2, overflow: 'hidden', verticalAlign: 'middle' }}>
              <span style={{ display: 'block', height: '100%', width: `${(subtaskDone / subtaskTotal) * 100}%`, background: subtaskDone === subtaskTotal ? theme.success : theme.primary, borderRadius: 2, transition: 'width 0.3s ease' }} />
            </span>
            {subtaskDone}/{subtaskTotal}
          </span>
        )}
        {task.estimate_minutes ? (
          <span style={{ fontSize: 10, color: theme.muted, padding: '1px 5px', background: theme.bg, borderRadius: 4, border: `1px solid ${theme.border}` }}>
            ~{formatMinutes(task.estimate_minutes)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

// ─── Column ───────────────────────────────────────────────────
function Column({ col, tasks, onTaskClick, index, wipLimit, focusedTaskId, selectedTaskIds, onSelect, theme }: {
  col: typeof COLUMNS[0]; tasks: Task[]; onTaskClick: (t: Task) => void; index: number;
  wipLimit: number | null; focusedTaskId: string | null;
  selectedTaskIds: Set<string>; onSelect: (id: string, checked: boolean) => void;
  theme: ThemeColors;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: col.key });
  const delayClass = `d${index + 1}`;
  const overWip = wipLimit !== null && wipLimit > 0 && tasks.length > wipLimit;
  const atWip = wipLimit !== null && wipLimit > 0 && tasks.length === wipLimit;

  return (
    <div ref={setNodeRef} className={`kanban-col anim-slide-up ${delayClass}`}
      style={{
        background: overWip ? theme.dangerLight : isOver ? col.accent : theme.bg,
        borderRadius: theme.radius, padding: 14, minHeight: 420,
        border: `1.5px solid ${overWip ? theme.blockedBorder : isOver ? col.border : theme.border}`,
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <div className={isOver ? 'dot-pulse' : ''} style={{ width: 10, height: 10, borderRadius: '50%', background: col.dot, flexShrink: 0 }} />
        <h3 style={{ margin: 0, fontWeight: 800, fontSize: 11, color: theme.text, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          {col.label}
        </h3>
        <span style={{
          marginLeft: 'auto', fontSize: 11, fontWeight: 700,
          color: overWip ? theme.danger : theme.muted,
          background: overWip ? theme.dangerLight : theme.surface,
          border: `1px solid ${overWip ? theme.blockedBorder : theme.border}`,
          borderRadius: 20, padding: '1px 8px',
        }}>
          {tasks.length}{wipLimit ? ` / ${wipLimit}` : ''}
        </span>
      </div>

      {overWip && (
        <div className="wip-warning" style={{
          padding: '6px 10px', marginBottom: 10, borderRadius: 6,
          background: theme.dangerLight, border: `1px solid ${theme.blockedBorder}`,
          fontSize: 11, fontWeight: 600, color: theme.danger, textAlign: 'center',
        }}>
          ⚠ WIP limit exceeded ({tasks.length}/{wipLimit})
        </div>
      )}
      {atWip && !overWip && (
        <div style={{
          padding: '6px 10px', marginBottom: 10, borderRadius: 6,
          background: theme.warningLight, border: `1px solid #fde68a`,
          fontSize: 11, fontWeight: 600, color: '#92400e', textAlign: 'center',
        }}>
          WIP limit reached ({tasks.length}/{wipLimit})
        </div>
      )}

      {tasks.map(task => (
        <TaskCard
          key={task.id}
          task={task}
          onClick={() => onTaskClick(task)}
          focused={task.id === focusedTaskId}
          selected={selectedTaskIds.has(task.id)}
          onSelect={onSelect}
          theme={theme}
        />
      ))}
    </div>
  );
}

// ─── TaskModal ────────────────────────────────────────────────
function TaskModal({ task, members, extraComments, projectLabels, allTasks, sprints, onClose, onDelete, onUpdate, theme }: {
  task: Task; members: Member[]; extraComments: Comment[]; projectLabels: Label[];
  allTasks: Task[]; sprints: Sprint[];
  onClose: () => void; onDelete: (id: string) => void; onUpdate: (updated: Task) => void;
  theme: ThemeColors;
}) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [timeLogs, setTimeLogs] = useState<TimeLog[]>([]);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [taskSprints, setTaskSprints] = useState<Sprint[]>([]);

  const [text, setText] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [newSubtaskDesc, setNewSubtaskDesc] = useState('');
  const [newSubtaskDue, setNewSubtaskDue] = useState('');
  const [logMinutes, setLogMinutes] = useState('');
  const [logNote, setLogNote] = useState('');

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    title: task.title, description: task.description || '',
    priority: task.priority, status: task.status,
    assignee_id: task.assignee_id || '',
    due_date: task.due_date ? task.due_date.split('T')[0] : '',
    blocked: task.blocked || false,
    blocked_reason: task.blocked_reason || '',
    estimate_minutes: task.estimate_minutes || ('' as any),
  });

  const p = PRIORITY_STYLE[task.priority] ?? PRIORITY_STYLE.medium;
  const overdue = isOverdue(task);
  const due = relativeDue(task);
  const dueStyle = due ? DUE_STYLES[due.urgent] : null;
  const taskLabels = task.labels ?? [];
  const subtaskTotal = subtasks.length;
  const subtaskDone = subtasks.filter(s => s.completed).length;
  const totalLogged = timeLogs.reduce((s, l) => s + l.minutes, 0);

  useEffect(() => {
    api.get(`/comments/task/${task.id}`).then(r => setComments(r.data));
    api.get(`/subtasks/task/${task.id}`).then(r => setSubtasks(r.data));
    api.get(`/time-logs/task/${task.id}`).then(r => setTimeLogs(r.data)).catch(() => {});
    api.get(`/dependencies/task/${task.id}`).then(r => setDependencies(r.data)).catch(() => {});
    // Load which sprints this task is in
    if (sprints.length > 0) {
      Promise.all(sprints.map(s =>
        api.get(`/sprints/${s.id}/tasks`).then(r => ({ sprint: s, taskIds: r.data.map((x: any) => x.task_id) })).catch(() => ({ sprint: s, taskIds: [] }))
      )).then(results => {
        setTaskSprints(results.filter(r => r.taskIds.includes(task.id)).map(r => r.sprint));
      });
    }
  }, [task.id]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  useEffect(() => {
    if (!extraComments.length) return;
    setComments(prev => {
      const ids = new Set(prev.map(c => c.id));
      const fresh = extraComments.filter(c => !ids.has(c.id));
      return fresh.length ? [...prev, ...fresh] : prev;
    });
  }, [extraComments]);

  const STATUS_CYCLE: Task['status'][] = ['todo', 'in_progress', 'done'];
  const STATUS_LABEL: Record<string, string> = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };
  const STATUS_STYLE: Record<string, { background: string; color: string }> = {
    todo:        { background: '#f1f5f9', color: '#475569' },
    in_progress: { background: theme.warningLight, color: '#92400e' },
    done:        { background: theme.successLight, color: '#166534' },
  };

  async function cycleStatus() {
    const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(task.status) + 1) % STATUS_CYCLE.length];
    try {
      const { data } = await api.patch(`/tasks/${task.id}`, { status: next });
      onUpdate(data);
    } catch (err: any) {
      alert(err.response?.data?.error || 'Cannot move task');
    }
  }

  async function toggleBlocked() {
    const newBlocked = !task.blocked;
    if (newBlocked) {
      const reason = prompt('Why is this blocked? (optional)');
      const { data } = await api.patch(`/tasks/${task.id}`, { blocked: true, blocked_reason: reason || '' });
      onUpdate(data);
    } else {
      const { data } = await api.patch(`/tasks/${task.id}`, { blocked: false, blocked_reason: '' });
      onUpdate(data);
    }
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const { data } = await api.post(`/comments/task/${task.id}`, { content: text });
    setComments(prev => prev.some(c => c.id === data.id) ? prev : [...prev, data]);
    setText('');
  }

  function handleCommentKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (text.trim()) addComment(e as any);
    }
  }

  async function deleteComment(id: string) {
    await api.delete(`/comments/${id}`);
    setComments(prev => prev.filter(c => c.id !== id));
  }

  async function addSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubtask.trim()) return;
    const { data } = await api.post(`/subtasks/task/${task.id}`, {
      title: newSubtask,
      description: newSubtaskDesc || undefined,
      due_date: newSubtaskDue || undefined,
    });
    setSubtasks(prev => [...prev, data]);
    setNewSubtask(''); setNewSubtaskDesc(''); setNewSubtaskDue('');
    onUpdate({ ...task, subtask_count: (task.subtask_count ?? 0) + 1 });
  }

  async function toggleSubtask(sub: Subtask) {
    const { data } = await api.patch(`/subtasks/${sub.id}`, { completed: !sub.completed });
    setSubtasks(prev => prev.map(s => s.id === sub.id ? data : s));
    const newDone = subtasks.filter(s => s.id === sub.id ? !sub.completed : s.completed).length;
    onUpdate({ ...task, subtask_done: newDone });
  }

  async function deleteSubtask(id: string) {
    await api.delete(`/subtasks/${id}`);
    const removed = subtasks.find(s => s.id === id);
    setSubtasks(prev => prev.filter(s => s.id !== id));
    onUpdate({
      ...task,
      subtask_count: (task.subtask_count ?? 1) - 1,
      subtask_done: removed?.completed ? (task.subtask_done ?? 1) - 1 : (task.subtask_done ?? 0),
    });
  }

  async function toggleLabel(label: Label) {
    const has = taskLabels.some(l => l.id === label.id);
    if (has) {
      await api.delete(`/labels/task/${task.id}/${label.id}`);
      onUpdate({ ...task, labels: taskLabels.filter(l => l.id !== label.id) });
    } else {
      await api.post(`/labels/task/${task.id}/${label.id}`);
      onUpdate({ ...task, labels: [...taskLabels, label] });
    }
  }

  async function saveEdit() {
    setSaving(true);
    try {
      const payload: any = { ...editForm };
      if (!payload.assignee_id) payload.assignee_id = null;
      if (!payload.due_date) payload.due_date = null;
      if (!payload.estimate_minutes) payload.estimate_minutes = null;
      else payload.estimate_minutes = parseInt(payload.estimate_minutes);
      const { data } = await api.patch(`/tasks/${task.id}`, payload);
      onUpdate(data); setEditing(false);
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to save');
    } finally { setSaving(false); }
  }

  async function addTimeLog(e: React.FormEvent) {
    e.preventDefault();
    if (!logMinutes || parseInt(logMinutes) < 1) return;
    const { data } = await api.post(`/time-logs/task/${task.id}`, { minutes: parseInt(logMinutes), note: logNote || undefined });
    setTimeLogs(prev => [...prev, data]);
    setLogMinutes(''); setLogNote('');
  }

  async function deleteTimeLog(id: string) {
    await api.delete(`/time-logs/${id}`);
    setTimeLogs(prev => prev.filter(l => l.id !== id));
  }

  async function addDependency(dependsOnId: string) {
    try {
      const { data } = await api.post(`/dependencies/task/${task.id}`, { depends_on_id: dependsOnId });
      setDependencies(prev => [...prev, data]);
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to add dependency');
    }
  }

  async function removeDependency(depId: string) {
    await api.delete(`/dependencies/task/${task.id}/${depId}`);
    setDependencies(prev => prev.filter(d => d.id !== depId));
  }

  async function addToSprint(sprintId: string) {
    await api.post(`/sprints/${sprintId}/tasks/${task.id}`);
    const sprint = sprints.find(s => s.id === sprintId);
    if (sprint) setTaskSprints(prev => [...prev, sprint]);
  }

  async function removeFromSprint(sprintId: string) {
    await api.delete(`/sprints/${sprintId}/tasks/${task.id}`);
    setTaskSprints(prev => prev.filter(s => s.id !== sprintId));
  }

  const selectStyle: React.CSSProperties = {
    padding: '9px 11px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius,
    fontSize: 13, background: theme.bg, color: theme.text, width: '100%', fontFamily: 'inherit',
  };

  const fieldBase: React.CSSProperties = {
    padding: '7px 11px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius,
    fontSize: 13, background: theme.bg, color: theme.text, fontFamily: 'inherit',
  };

  return (
    <div className="modal-backdrop" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div className="modal-content" onClick={e => e.stopPropagation()}
        style={{ background: theme.surface, borderRadius: 14, padding: 26, width: '100%', maxWidth: 600, maxHeight: '90vh', overflowY: 'auto', boxShadow: theme.shadowLg }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18, gap: 10 }}>
          {editing ? (
            <input value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })}
              className="field"
              style={{ flex: 1, fontSize: 18, fontWeight: 800, color: theme.text, border: `1.5px solid ${theme.border}`, borderRadius: theme.radius, padding: '8px 11px', fontFamily: 'inherit', background: theme.bg }} />
          ) : (
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: theme.text, flex: 1, lineHeight: 1.3 }}>{task.title}</h2>
          )}
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button className="btn" onClick={toggleBlocked} title={task.blocked ? 'Unblock' : 'Mark as Blocked'}
              style={{ padding: '6px 12px', background: task.blocked ? theme.dangerLight : theme.bg, color: task.blocked ? theme.danger : theme.muted, border: `1px solid ${task.blocked ? theme.blockedBorder : theme.border}`, borderRadius: theme.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              {task.blocked ? '🔓 Unblock' : '🚫 Block'}
            </button>
            <button className="btn" onClick={() => setEditing(v => !v)}
              style={{ padding: '6px 12px', background: editing ? theme.primaryLight : theme.bg, color: editing ? theme.primaryDark : theme.muted, border: `1px solid ${theme.border}`, borderRadius: theme.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              {editing ? 'Cancel' : '✏ Edit'}
            </button>
            <button className="btn" onClick={onClose}
              style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: theme.muted, lineHeight: 1, padding: '0 4px' }}>×</button>
          </div>
        </div>

        {/* Blocked banner */}
        {task.blocked && (
          <div style={{ padding: '10px 14px', marginBottom: 14, borderRadius: theme.radius, background: theme.dangerLight, border: `1px solid ${theme.blockedBorder}`, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 16 }}>🚫</span>
            <div>
              <span style={{ fontSize: 13, fontWeight: 700, color: theme.danger }}>This task is blocked</span>
              {task.blocked_reason && <p style={{ margin: '2px 0 0', fontSize: 12, color: theme.danger }}>{task.blocked_reason}</p>}
            </div>
          </div>
        )}

        {editing ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 13, marginBottom: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { label: 'Status', key: 'status', opts: [['todo','To Do'],['in_progress','In Progress'],['done','Done']] },
                { label: 'Priority', key: 'priority', opts: [['low','Low'],['medium','Medium'],['high','High']] },
              ].map(({ label, key, opts }) => (
                <div key={key}>
                  <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: theme.muted }}>{label}</label>
                  <select value={(editForm as any)[key]} onChange={e => setEditForm({ ...editForm, [key]: e.target.value })} className="field" style={selectStyle}>
                    {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              ))}
              <div>
                <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: theme.muted }}>Assignee</label>
                <select value={editForm.assignee_id} onChange={e => setEditForm({ ...editForm, assignee_id: e.target.value })} className="field" style={selectStyle}>
                  <option value="">Unassigned</option>
                  {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: theme.muted }}>Due Date</label>
                <input type="date" value={editForm.due_date} onChange={e => setEditForm({ ...editForm, due_date: e.target.value })}
                  className="field" style={{ ...selectStyle, fontFamily: 'inherit' }} />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: theme.muted }}>Estimate (minutes)</label>
                <input type="number" min="0" placeholder="e.g. 90"
                  value={editForm.estimate_minutes || ''}
                  onChange={e => setEditForm({ ...editForm, estimate_minutes: e.target.value as any })}
                  className="field" style={selectStyle} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: theme.text, cursor: 'pointer' }}>
                <input type="checkbox" checked={editForm.blocked} onChange={e => setEditForm({ ...editForm, blocked: e.target.checked })} />
                Blocked
              </label>
              {editForm.blocked && (
                <input value={editForm.blocked_reason} onChange={e => setEditForm({ ...editForm, blocked_reason: e.target.value })}
                  placeholder="Reason…" className="field"
                  style={{ flex: 1, ...fieldBase, fontSize: 12 }} />
              )}
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: theme.muted }}>Description (supports markdown)</label>
              <textarea value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} rows={3}
                className="field"
                style={{ width: '100%', padding: '9px 11px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius, fontSize: 13, background: theme.bg, color: theme.text, resize: 'vertical', boxSizing: 'border-box', fontFamily: "'Fira Code', 'Consolas', monospace" }} />
            </div>
            <button className="btn btn-primary" onClick={saveEdit} disabled={saving}
              style={{ padding: '10px 0', borderRadius: theme.radius, fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              {saving ? <><span className="spinner" /> Saving…</> : 'Save Changes'}
            </button>
          </div>
        ) : (
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', gap: 7, marginBottom: 11, flexWrap: 'wrap' }}>
              <span style={{ padding: '3px 9px', borderRadius: 5, fontSize: 12, fontWeight: 700, ...p }}>{task.priority}</span>
              <span onClick={cycleStatus} title="Click to advance status"
                style={{ padding: '3px 9px', borderRadius: 5, fontSize: 12, fontWeight: 700, cursor: 'pointer', transition: 'opacity 0.15s ease', ...STATUS_STYLE[task.status] }}
                onMouseEnter={e => e.currentTarget.style.opacity = '0.75'}
                onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
                {STATUS_LABEL[task.status]} ↻
              </span>
              {task.assignee_name && (
                <span style={{ fontSize: 12, color: theme.muted, padding: '3px 9px', background: theme.bg, borderRadius: 5, border: `1px solid ${theme.border}` }}>
                  @{task.assignee_name}
                </span>
              )}
              {due && (
                <span style={{ fontSize: 12, padding: '3px 9px', borderRadius: 5, ...dueStyle, background: dueStyle?.bg || theme.bg }}>
                  {due.urgent === 'overdue' ? '⚠ ' : ''}{due.text}
                </span>
              )}
              {task.estimate_minutes ? (
                <span style={{ fontSize: 12, color: theme.muted, padding: '3px 9px', background: theme.bg, borderRadius: 5, border: `1px solid ${theme.border}` }}>
                  ~{formatMinutes(task.estimate_minutes)}
                </span>
              ) : null}
            </div>

            {taskLabels.length > 0 && (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 10 }}>
                {taskLabels.map(l => (
                  <span key={l.id} style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4, background: l.color + '22', color: l.color, border: `1px solid ${l.color}44` }}>{l.name}</span>
                ))}
              </div>
            )}

            {task.description && (
              <div style={{ color: theme.muted, fontSize: 13, margin: '0 0 8px', lineHeight: 1.65, whiteSpace: 'pre-wrap', fontFamily: "'Fira Code', 'Consolas', monospace", background: theme.bg, padding: '10px 12px', borderRadius: theme.radius, border: `1px solid ${theme.border}` }}>
                {task.description}
              </div>
            )}
          </div>
        )}

        {/* Labels picker */}
        {projectLabels.length > 0 && (
          <>
            <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />
            <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: theme.text }}>Labels</h4>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {projectLabels.map(l => {
                const active = taskLabels.some(tl => tl.id === l.id);
                return (
                  <button key={l.id} className="btn" onClick={() => toggleLabel(l)}
                    style={{ padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, cursor: 'pointer',
                      background: active ? l.color + '22' : theme.bg, color: active ? l.color : theme.muted,
                      border: `1.5px solid ${active ? l.color : theme.border}`,
                    }}>
                    {active ? '✓ ' : ''}{l.name}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Sprint assignment */}
        {sprints.length > 0 && (
          <>
            <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />
            <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: theme.text }}>Sprints</h4>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
              {taskSprints.map(s => (
                <span key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', background: theme.primaryLight, color: theme.primaryDark, borderRadius: 20, fontSize: 11, fontWeight: 600, border: `1px solid ${theme.primary}44` }}>
                  {s.name}
                  <button onClick={() => removeFromSprint(s.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 13, lineHeight: 1, padding: 0 }}>×</button>
                </span>
              ))}
              {taskSprints.length === 0 && <span style={{ fontSize: 12, color: theme.muted }}>Not in any sprint</span>}
            </div>
            {sprints.filter(s => !taskSprints.some(ts => ts.id === s.id)).length > 0 && (
              <select value="" onChange={e => { if (e.target.value) addToSprint(e.target.value); }}
                style={{ ...fieldBase, width: 'auto', fontSize: 12 }}>
                <option value="">+ Add to sprint…</option>
                {sprints.filter(s => !taskSprints.some(ts => ts.id === s.id)).map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}
          </>
        )}

        {/* Dependencies */}
        <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />
        <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: theme.text }}>Dependencies (blocked by)</h4>
        {dependencies.length === 0 && <p style={{ color: theme.muted, fontSize: 13, margin: '0 0 8px' }}>No dependencies</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
          {dependencies.map(dep => (
            <div key={dep.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: theme.bg, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              <span style={{ flex: 1, fontSize: 13, color: dep.status === 'done' ? theme.muted : theme.text, textDecoration: dep.status === 'done' ? 'line-through' : 'none' }}>{dep.title}</span>
              <span style={{ fontSize: 11, ...PRIORITY_STYLE[dep.priority], padding: '1px 6px', borderRadius: 4 }}>{dep.priority}</span>
              <span style={{ fontSize: 11, color: dep.status === 'done' ? theme.success : theme.muted }}>{dep.status.replace('_', ' ')}</span>
              <button onClick={() => removeDependency(dep.id)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1 }}
                onMouseEnter={e => e.currentTarget.style.color = theme.danger}
                onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
            </div>
          ))}
        </div>
        {allTasks.filter(t => t.id !== task.id && !dependencies.some(d => d.id === t.id)).length > 0 && (
          <select value="" onChange={e => { if (e.target.value) addDependency(e.target.value); }}
            style={{ ...fieldBase, width: 'auto', fontSize: 12, marginBottom: 4 }}>
            <option value="">+ Add dependency…</option>
            {allTasks.filter(t => t.id !== task.id && !dependencies.some(d => d.id === t.id)).map(t => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        )}

        <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />

        {/* Subtasks */}
        <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: theme.text }}>
          Subtasks {subtaskTotal > 0 && (
            <span style={{ fontWeight: 400, color: theme.muted }}>({subtaskDone}/{subtaskTotal})</span>
          )}
        </h4>
        {subtaskTotal > 0 && (
          <div style={{ height: 6, background: theme.border, borderRadius: 3, marginBottom: 10, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(subtaskDone / subtaskTotal) * 100}%`, background: subtaskDone === subtaskTotal ? theme.success : theme.primary, borderRadius: 3, transition: 'width 0.3s ease' }} />
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 }}>
          {subtasks.map(sub => (
            <div key={sub.id} className="subtask-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 10px', background: theme.bg, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              <input type="checkbox" checked={sub.completed} onChange={() => toggleSubtask(sub)}
                style={{ accentColor: theme.primary, cursor: 'pointer', width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: 13, color: sub.completed ? theme.muted : theme.text, textDecoration: sub.completed ? 'line-through' : 'none' }}>{sub.title}</span>
                {sub.description && <p style={{ margin: '2px 0 0', fontSize: 11, color: theme.muted }}>{sub.description}</p>}
                {sub.due_date && <p style={{ margin: '2px 0 0', fontSize: 11, color: theme.muted }}>📅 {new Date(sub.due_date).toLocaleDateString()}</p>}
              </div>
              <button className="btn" onClick={() => deleteSubtask(sub.id)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1, flexShrink: 0 }}
                onMouseEnter={e => e.currentTarget.style.color = theme.danger}
                onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
            </div>
          ))}
        </div>
        <form onSubmit={addSubtask} style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={newSubtask} onChange={e => setNewSubtask(e.target.value)} placeholder="Add a subtask…"
              className="field"
              style={{ flex: 1, ...fieldBase }} />
            <button className="btn btn-primary" style={{ padding: '7px 14px', borderRadius: theme.radius, fontSize: 12, fontWeight: 700 }}>+</button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={newSubtaskDesc} onChange={e => setNewSubtaskDesc(e.target.value)} placeholder="Description (optional)"
              style={{ flex: 1, ...fieldBase, fontSize: 12 }} />
            <input type="date" value={newSubtaskDue} onChange={e => setNewSubtaskDue(e.target.value)}
              style={{ ...fieldBase, fontSize: 12 }} />
          </div>
        </form>

        {/* Time tracking */}
        <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />
        <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: theme.text }}>Time Tracking</h4>
        {totalLogged > 0 && (
          <p style={{ fontSize: 12, color: theme.muted, marginBottom: 8, margin: '0 0 8px' }}>
            Total logged: <strong style={{ color: theme.text }}>{formatMinutes(totalLogged)}</strong>
            {task.estimate_minutes ? ` / ${formatMinutes(task.estimate_minutes)} estimated` : ''}
          </p>
        )}
        {totalLogged > 0 && task.estimate_minutes && (
          <div style={{ height: 6, background: theme.border, borderRadius: 3, marginBottom: 10, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.min((totalLogged / task.estimate_minutes) * 100, 100)}%`, background: totalLogged > task.estimate_minutes ? theme.danger : theme.primary, borderRadius: 3, transition: 'width 0.3s ease' }} />
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
          {timeLogs.map(log => (
            <div key={log.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: theme.bg, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              <span style={{ fontWeight: 700, fontSize: 12, color: theme.text }}>{formatMinutes(log.minutes)}</span>
              {log.note && <span style={{ fontSize: 12, color: theme.muted }}>— {log.note}</span>}
              <span style={{ fontSize: 11, color: theme.muted, marginLeft: 'auto', flexShrink: 0 }}>{log.user_name} · {new Date(log.logged_at).toLocaleString()}</span>
              <button onClick={() => deleteTimeLog(log.id)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1, flexShrink: 0 }}
                onMouseEnter={e => e.currentTarget.style.color = theme.danger}
                onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
            </div>
          ))}
          {timeLogs.length === 0 && <p style={{ color: theme.muted, fontSize: 13, margin: 0 }}>No time logged yet.</p>}
        </div>
        <form onSubmit={addTimeLog} style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
          <input type="number" value={logMinutes} onChange={e => setLogMinutes(e.target.value)}
            placeholder="Minutes" min="1" required
            style={{ width: 90, ...fieldBase }} />
          <input value={logNote} onChange={e => setLogNote(e.target.value)}
            placeholder="Note (optional)"
            style={{ flex: 1, ...fieldBase }} />
          <button className="btn btn-primary" style={{ padding: '7px 14px', borderRadius: theme.radius, fontSize: 12, fontWeight: 700 }}>Log</button>
        </form>

        <hr style={{ border: 'none', borderTop: `1px solid ${theme.border}`, margin: '12px 0' }} />

        {/* Comments */}
        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: theme.text }}>Comments ({comments.length})</h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 13 }}>
          {comments.map(c => (
            <div key={c.id} className="comment-item"
              style={{ padding: '10px 13px', background: theme.bg, borderRadius: theme.radius, border: `1px solid ${theme.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5, alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12, color: theme.text }}>{c.author_name}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: theme.muted }}>{new Date(c.created_at).toLocaleString()}</span>
                  <button className="btn" onClick={() => deleteComment(c.id)}
                    style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1 }}
                    onMouseEnter={e => e.currentTarget.style.color = theme.danger}
                    onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: theme.text, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                {renderMentions(c.content, theme)}
              </p>
            </div>
          ))}
          {!comments.length && <p style={{ color: theme.muted, fontSize: 13, margin: 0 }}>No comments yet.</p>}
        </div>

        <form onSubmit={addComment} style={{ display: 'flex', gap: 8 }}>
          <input value={text} onChange={e => setText(e.target.value)} onKeyDown={handleCommentKey}
            placeholder="Add a comment… (Ctrl+Enter to post)"
            className="field"
            style={{ flex: 1, padding: '9px 13px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius, fontSize: 13, background: theme.bg, color: theme.text, fontFamily: 'inherit' }} />
          <button className="btn btn-primary" style={{ padding: '9px 18px', borderRadius: theme.radius, fontSize: 13, fontWeight: 700 }}>Post</button>
        </form>

        <button className="btn btn-danger" onClick={() => { onDelete(task.id); onClose(); }}
          style={{ marginTop: 16, width: '100%', padding: '9px 0', background: theme.dangerLight, color: theme.danger, border: 'none', borderRadius: theme.radius, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
          Delete Task
        </button>
      </div>
    </div>
  );
}

// ─── SettingsModal ────────────────────────────────────────────
function SettingsModal({ projectId, settings, onClose, onSave, theme }: {
  projectId: string; settings: ProjectSettings; onClose: () => void; onSave: (s: ProjectSettings) => void;
  theme: ThemeColors;
}) {
  const [form, setForm] = useState({ ...settings });

  async function handleSave() {
    const { data } = await api.patch(`/projects/${projectId}/settings`, form);
    onSave(data);
    onClose();
  }

  const fieldStyle: React.CSSProperties = {
    width: '100%', padding: '9px 11px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius,
    fontSize: 13, background: theme.bg, color: theme.text, fontFamily: 'inherit',
  };

  return (
    <div className="modal-backdrop" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div className="modal-content" onClick={e => e.stopPropagation()}
        style={{ background: theme.surface, borderRadius: 14, padding: 26, width: '100%', maxWidth: 420, boxShadow: theme.shadowLg }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: theme.text }}>Board Settings</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: theme.muted, lineHeight: 1 }}>×</button>
        </div>

        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: theme.text }}>WIP Limits</h4>
        <p style={{ margin: '0 0 14px', fontSize: 12, color: theme.muted }}>Set maximum cards per column. Leave empty for no limit.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
          {[
            { key: 'wip_limit_todo' as const, label: 'To Do' },
            { key: 'wip_limit_in_progress' as const, label: 'In Progress' },
            { key: 'wip_limit_done' as const, label: 'Done' },
          ].map(({ key, label }) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label style={{ width: 100, fontSize: 13, fontWeight: 600, color: theme.text }}>{label}</label>
              <input type="number" min="0" placeholder="No limit" className="field"
                value={form[key] ?? ''} onChange={e => setForm({ ...form, [key]: e.target.value === '' ? null : parseInt(e.target.value) })}
                style={fieldStyle} />
            </div>
          ))}
        </div>

        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: theme.text }}>Auto-Archive</h4>
        <p style={{ margin: '0 0 14px', fontSize: 12, color: theme.muted }}>Hide "Done" tasks after N days. Leave empty to disable.</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <label style={{ fontSize: 13, fontWeight: 600, color: theme.text }}>Days</label>
          <input type="number" min="1" placeholder="Disabled" className="field"
            value={form.auto_archive_days ?? ''} onChange={e => setForm({ ...form, auto_archive_days: e.target.value === '' ? null : parseInt(e.target.value) })}
            style={{ ...fieldStyle, width: 120 }} />
        </div>

        <button className="btn btn-primary" onClick={handleSave}
          style={{ width: '100%', padding: '10px 0', borderRadius: theme.radius, fontSize: 13, fontWeight: 700 }}>
          Save Settings
        </button>
      </div>
    </div>
  );
}

// ─── SprintsModal ─────────────────────────────────────────────
function SprintsModal({ projectId, sprints, isPrivileged, onClose, onSprintsChange, theme }: {
  projectId: string; sprints: Sprint[]; isPrivileged: boolean;
  onClose: () => void; onSprintsChange: (s: Sprint[]) => void;
  theme: ThemeColors;
}) {
  const [form, setForm] = useState({ name: '', goal: '', start_date: '', end_date: '' });

  async function createSprint(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name) return;
    const { data } = await api.post(`/sprints/project/${projectId}`, form);
    onSprintsChange([data, ...sprints]);
    setForm({ name: '', goal: '', start_date: '', end_date: '' });
  }

  async function deleteSprint(id: string) {
    if (!confirm('Delete this sprint?')) return;
    await api.delete(`/sprints/${id}`);
    onSprintsChange(sprints.filter(s => s.id !== id));
  }

  async function updateStatus(id: string, status: string) {
    const { data } = await api.patch(`/sprints/${id}`, { status });
    onSprintsChange(sprints.map(s => s.id === id ? data : s));
  }

  const inputStyle: React.CSSProperties = {
    padding: '8px 11px', border: `1.5px solid ${theme.border}`, borderRadius: theme.radius,
    fontSize: 13, background: theme.surface, color: theme.text, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
  };

  return (
    <div className="modal-backdrop" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: theme.surface, borderRadius: 14, padding: 26, width: '100%', maxWidth: 520, maxHeight: '85vh', overflowY: 'auto', boxShadow: theme.shadowLg }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: theme.text }}>Sprints</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: theme.muted, lineHeight: 1 }}>×</button>
        </div>

        {isPrivileged && (
          <form onSubmit={createSprint} style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: 10, padding: 14, marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h4 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: theme.text }}>New Sprint</h4>
            <input value={form.name} onChange={e => setForm({...form, name: e.target.value})} placeholder="Sprint name *" required style={inputStyle} />
            <input value={form.goal} onChange={e => setForm({...form, goal: e.target.value})} placeholder="Goal (optional)" style={inputStyle} />
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="date" value={form.start_date} onChange={e => setForm({...form, start_date: e.target.value})} style={{ ...inputStyle, flex: 1 }} />
              <input type="date" value={form.end_date} onChange={e => setForm({...form, end_date: e.target.value})} style={{ ...inputStyle, flex: 1 }} />
            </div>
            <button type="submit" className="btn btn-primary" style={{ padding: '9px 0', borderRadius: theme.radius, fontSize: 13, fontWeight: 700 }}>+ Create Sprint</button>
          </form>
        )}

        {sprints.length === 0 && <p style={{ color: theme.muted, fontSize: 13 }}>No sprints yet.</p>}
        {sprints.map(s => (
          <div key={s.id} style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: 10, padding: 14, marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: theme.text }}>{s.name}</p>
                {s.goal && <p style={{ margin: '3px 0 0', fontSize: 12, color: theme.muted }}>{s.goal}</p>}
                {(s.start_date || s.end_date) && (
                  <p style={{ margin: '5px 0 0', fontSize: 11, color: theme.muted }}>
                    {s.start_date && new Date(s.start_date).toLocaleDateString()} {s.start_date && s.end_date && '→'} {s.end_date && new Date(s.end_date).toLocaleDateString()}
                  </p>
                )}
                <p style={{ margin: '5px 0 0', fontSize: 12, color: theme.muted }}>{s.done_count}/{s.task_count} tasks done</p>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                <select value={s.status} onChange={e => updateStatus(s.id, e.target.value)}
                  style={{ padding: '4px 8px', fontSize: 11, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.surface, color: theme.text, fontFamily: 'inherit' }}>
                  <option value="planning">Planning</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                </select>
                {isPrivileged && (
                  <button onClick={() => deleteSprint(s.id)}
                    style={{ background: 'none', border: 'none', color: theme.muted, cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 0 }}
                    onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = theme.danger}
                    onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = theme.muted}>×</button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Board ────────────────────────────────────────────────────
export default function Board() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();

  // Theme
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('darkMode') === 'true');
  const C = useMemo(() => darkMode ? DARK_THEME : LIGHT_THEME, [darkMode]);

  // Core state
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [projectLabels, setProjectLabels] = useState<Label[]>([]);
  const [newTask, setNewTask] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [taskCommentsCache, setTaskCommentsCache] = useState<Record<string, Comment[]>>({});
  const [activity, setActivity] = useState<any[]>([]);
  const [activityOpen, setActivityOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [settings, setSettings] = useState<ProjectSettings>({ wip_limit_todo: null, wip_limit_in_progress: null, wip_limit_done: null, auto_archive_days: null });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<PresenceUser[]>([]);
  const [myRole, setMyRole] = useState<string>('member');

  // New state
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [filterSprint, setFilterSprint] = useState('');
  const [sprintTaskIds, setSprintTaskIds] = useState<Set<string>>(new Set());
  const [sprintsOpen, setSprintsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // AI chat
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Filtering state
  const [filterSearch, setFilterSearch] = useState('');
  const [filterAssignee, setFilterAssignee] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterLabel, setFilterLabel] = useState('');
  const [filterBlocked, setFilterBlocked] = useState(false);
  const filtersActive = filterSearch || filterAssignee || filterPriority || filterLabel || filterBlocked || filterSprint;

  // Keyboard navigation
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);

  const selectedTaskRef = useRef<Task | null>(null);
  selectedTaskRef.current = selectedTask;
  const newTaskInputRef = useRef<HTMLInputElement>(null);

  const user = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);

  // Show toast helper
  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  // Load sprint task IDs when sprint filter changes
  useEffect(() => {
    if (!filterSprint) { setSprintTaskIds(new Set()); return; }
    api.get(`/sprints/${filterSprint}/tasks`)
      .then(r => setSprintTaskIds(new Set(r.data.map((x: any) => x.task_id))))
      .catch(() => setSprintTaskIds(new Set()));
  }, [filterSprint]);

  useEffect(() => {
    Promise.all([
      api.get(`/tasks/project/${projectId}`),
      api.get(`/projects/${projectId}/members`),
      api.get(`/projects/${projectId}/activity`),
      api.get(`/projects/${projectId}/settings`),
      api.get(`/labels/project/${projectId}`),
      api.get(`/sprints/project/${projectId}`).catch(() => ({ data: [] })),
      api.get('/notifications').catch(() => ({ data: [] })),
    ]).then(([tasksRes, membersRes, activityRes, settingsRes, labelsRes, sprintsRes, notifRes]) => {
      setTasks(tasksRes.data);
      setMembers(membersRes.data);
      setActivity(activityRes.data);
      setSettings(settingsRes.data);
      setProjectLabels(labelsRes.data);
      setSprints(sprintsRes.data);
      setNotifications(notifRes.data);
      const me = membersRes.data.find((m: Member) => m.id === user.id);
      if (me) setMyRole(me.role);
      setLoading(false);
    }).catch(() => setLoading(false));

    const socketUrl = (import.meta.env as any).VITE_SOCKET_URL ?? 'http://localhost:5000';
    const s: Socket = io(socketUrl, { auth: { token: localStorage.getItem('token') } });
    s.emit('join-project', projectId);

    s.on('task-created', (task: Task) =>
      setTasks(prev => prev.some(t => t.id === task.id) ? prev : [...prev, task])
    );
    s.on('task-updated', (task: Task) => {
      setTasks(prev => prev.map(t => t.id === task.id ? task : t));
      if (selectedTaskRef.current?.id === task.id) setSelectedTask(task);
    });
    s.on('task-deleted', (taskId: string) => {
      setTasks(prev => prev.filter(t => t.id !== taskId));
      if (selectedTaskRef.current?.id === taskId) setSelectedTask(null);
    });
    s.on('comment-created', (comment: Comment) => {
      setTaskCommentsCache(prev => {
        const existing = prev[comment.task_id] || [];
        if (existing.some(c => c.id === comment.id)) return prev;
        return { ...prev, [comment.task_id]: [...existing, comment] };
      });
    });
    s.on('presence-update', (users: PresenceUser[]) => {
      setOnlineUsers(users);
    });
    s.on('notification', (notif: AppNotification) => {
      setNotifications(prev => [notif, ...prev]);
      showToast(notif.message);
    });

    return () => { s.emit('leave-project', projectId); s.disconnect(); };
  }, [projectId]);

  // Filter tasks
  const filteredTasks = useMemo(() => {
    let result = tasks;

    if (settings.auto_archive_days) {
      const cutoff = Date.now() - settings.auto_archive_days * 86400000;
      result = result.filter(t => {
        if (t.status !== 'done') return true;
        const movedAt = t.last_moved_at ? new Date(t.last_moved_at).getTime() : 0;
        return movedAt > cutoff;
      });
    }

    if (filterSearch) {
      const q = filterSearch.toLowerCase();
      result = result.filter(t => t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q));
    }
    if (filterAssignee === '__unassigned') {
      result = result.filter(t => !t.assignee_id);
    } else if (filterAssignee) {
      result = result.filter(t => t.assignee_id === filterAssignee);
    }
    if (filterPriority) {
      result = result.filter(t => t.priority === filterPriority);
    }
    if (filterLabel) {
      result = result.filter(t => t.labels?.some(l => l.id === filterLabel));
    }
    if (filterBlocked) {
      result = result.filter(t => t.blocked);
    }
    if (filterSprint && sprintTaskIds.size > 0) {
      result = result.filter(t => sprintTaskIds.has(t.id));
    }
    return result;
  }, [tasks, filterSearch, filterAssignee, filterPriority, filterLabel, filterBlocked, filterSprint, sprintTaskIds, settings.auto_archive_days]);

  const flatTaskIds = useMemo(() => {
    const ids: string[] = [];
    for (const col of COLUMNS) {
      for (const t of filteredTasks.filter(t => t.status === col.key)) ids.push(t.id);
    }
    return ids;
  }, [filteredTasks]);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (selectedTask) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;

      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newTaskInputRef.current?.focus(); return; }
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); document.getElementById('filter-search')?.focus(); return; }
      if (e.key === '?' && e.shiftKey) {
        e.preventDefault();
        alert('Keyboard Shortcuts:\n\nN — New task\nF — Focus search\n↑↓ — Navigate cards\n←→ — Move card between columns\nEnter — Open focused card\nE — Edit focused card\nB — Toggle blocked on focused card\nEsc — Close modal / Clear focus');
        return;
      }
      if (e.key === 'Escape') { setFocusedTaskId(null); setSelectedTaskIds(new Set()); return; }

      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        if (!focusedTaskId) { if (flatTaskIds.length) setFocusedTaskId(flatTaskIds[0]); return; }
        const idx = flatTaskIds.indexOf(focusedTaskId);
        if (e.key === 'ArrowDown' && idx < flatTaskIds.length - 1) setFocusedTaskId(flatTaskIds[idx + 1]);
        if (e.key === 'ArrowUp' && idx > 0) setFocusedTaskId(flatTaskIds[idx - 1]);
        return;
      }

      if (['ArrowLeft', 'ArrowRight'].includes(e.key) && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (!task) return;
        const colIdx = COLUMNS.findIndex(c => c.key === task.status);
        const newColIdx = e.key === 'ArrowRight' ? colIdx + 1 : colIdx - 1;
        if (newColIdx < 0 || newColIdx >= COLUMNS.length) return;
        moveTask(focusedTaskId, COLUMNS[newColIdx].key);
        return;
      }

      if (e.key === 'Enter' && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (task) setSelectedTask(task);
        return;
      }

      if ((e.key === 'e' || e.key === 'E') && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (task) setSelectedTask(task);
        return;
      }

      if ((e.key === 'b' || e.key === 'B') && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (task) {
          const newBlocked = !task.blocked;
          if (newBlocked) {
            const reason = prompt('Why is this blocked? (optional)');
            api.patch(`/tasks/${task.id}`, { blocked: true, blocked_reason: reason || '' })
              .then(r => setTasks(prev => prev.map(t => t.id === task.id ? r.data : t)));
          } else {
            api.patch(`/tasks/${task.id}`, { blocked: false, blocked_reason: '' })
              .then(r => setTasks(prev => prev.map(t => t.id === task.id ? r.data : t)));
          }
        }
        return;
      }
    }

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedTask, focusedTaskId, flatTaskIds, filteredTasks]);

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    const payload: any = { project_id: projectId, title: newTask };
    if (newTaskAssignee) payload.assignee_id = newTaskAssignee;
    const { data } = await api.post('/tasks', payload);
    setTasks(prev => prev.some(t => t.id === data.id) ? prev : [...prev, data]);
    setNewTask(''); setNewTaskAssignee('');
    api.get(`/projects/${projectId}/activity`).then(r => setActivity(r.data));
  }

  const moveTask = useCallback(async (taskId: string, newStatus: Task['status']) => {
    try {
      const { data } = await api.patch(`/tasks/${taskId}`, { status: newStatus });
      setTasks(prev => prev.map(t => t.id === taskId ? data : t));
    } catch (err: any) {
      alert(err.response?.data?.error || 'Cannot move task');
    }
  }, []);

  async function deleteTask(taskId: string) {
    await api.delete(`/tasks/${taskId}`);
    setTasks(prev => prev.filter(t => t.id !== taskId));
    api.get(`/projects/${projectId}/activity`).then(r => setActivity(r.data));
  }

  // Bulk actions
  function handleSelectTask(id: string, checked: boolean) {
    setSelectedTaskIds(prev => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function bulkMove(status: Task['status']) {
    const ids = [...selectedTaskIds];
    try {
      await api.patch('/tasks/bulk', { ids, status });
      setTasks(prev => prev.map(t => ids.includes(t.id) ? { ...t, status } : t));
      setSelectedTaskIds(new Set());
    } catch { alert('Bulk move failed'); }
  }

  async function bulkPriority(priority: string) {
    const ids = [...selectedTaskIds];
    try {
      await api.patch('/tasks/bulk', { ids, priority });
      setTasks(prev => prev.map(t => ids.includes(t.id) ? { ...t, priority: priority as any } : t));
      setSelectedTaskIds(new Set());
    } catch { alert('Bulk priority change failed'); }
  }

  async function bulkDelete() {
    if (!confirm(`Delete ${selectedTaskIds.size} task(s)?`)) return;
    const ids = [...selectedTaskIds];
    await Promise.all(ids.map(id => api.delete(`/tasks/${id}`)));
    setTasks(prev => prev.filter(t => !ids.includes(t.id)));
    setSelectedTaskIds(new Set());
  }

  async function sendAgentMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim() || chatLoading) return;
    const userMsg = chatInput.trim();
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setChatLoading(true);
    try {
      const { data } = await api.post('/agent', { message: userMsg, projectId });
      setChatMessages(prev => [...prev, { role: 'assistant', content: data.reply, actions: data.actions }]);
      api.get(`/tasks/project/${projectId}`).then(r => setTasks(r.data));
      api.get(`/projects/${projectId}/activity`).then(r => setActivity(r.data));
    } catch (err: any) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: err.response?.data?.error || 'Something went wrong. Try again.' }]);
    } finally {
      setChatLoading(false);
    }
  }

  async function exportCSV() {
    try {
      const res = await api.get(`/tasks/project/${projectId}/export`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = 'tasks.csv'; a.click();
      URL.revokeObjectURL(url);
    } catch { alert('Export failed'); }
  }

  // Notifications
  async function markRead(id: string) {
    await api.patch(`/notifications/${id}/read`).catch(() => {});
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }

  async function markAllRead() {
    await api.patch('/notifications/read-all').catch(() => {});
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  }

  function handleDragStart({ active }: DragStartEvent) {
    setActiveTask(tasks.find(t => t.id === active.id) || null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setActiveTask(null);
    if (!over) return;
    const task = tasks.find(t => t.id === active.id);
    if (task && task.status !== over.id) moveTask(String(active.id), over.id as Task['status']);
  }

  function clearFilters() {
    setFilterSearch(''); setFilterAssignee(''); setFilterPriority(''); setFilterLabel(''); setFilterBlocked(false);
    setFilterSprint(''); setSprintTaskIds(new Set());
  }

  const isPrivileged = ['owner', 'admin'].includes(myRole);
  const unreadCount = notifications.filter(n => !n.read).length;

  const selectStyle: React.CSSProperties = {
    padding: '8px 12px', border: `1.5px solid ${C.border}`, borderRadius: C.radius,
    fontSize: 12, background: C.surface, color: C.muted, fontFamily: 'inherit',
  };

  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif", color: C.text }}>
      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', top: 70, right: 20, zIndex: 1000,
          background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10,
          padding: '10px 16px', boxShadow: C.shadowMd,
          fontSize: 13, color: C.text, maxWidth: 300,
          animation: 'slideInRight 0.3s ease',
        }}>
          🔔 {toast}
        </div>
      )}

      {/* Navbar */}
      <nav style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: '0 24px', height: 58, display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: `0 1px 0 ${C.border}, 0 2px 8px rgba(0,0,0,0.04)`, position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20, filter: 'drop-shadow(0 2px 4px rgba(99,102,241,0.3))' }}>⚡</span>
          <a href="/app" className="nav-back" style={{ color: C.muted, fontSize: 13, textDecoration: 'none', fontWeight: 500 }}>← Projects</a>
          <span style={{ color: C.border, fontSize: 18 }}>|</span>
          <span style={{ fontWeight: 800, fontSize: 15, color: C.text }}>Kanban Board</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Online presence */}
          {onlineUsers.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: -4, marginRight: 6 }}>
              {onlineUsers.slice(0, 5).map((u, i) => (
                <div key={u.id} title={u.name} style={{
                  width: 28, height: 28, borderRadius: '50%', border: '2px solid #fff',
                  background: avatarColor(u.name), color: '#fff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 700, marginLeft: i > 0 ? -6 : 0, zIndex: 5 - i,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
                }}>
                  {u.name[0].toUpperCase()}
                </div>
              ))}
              {onlineUsers.length > 5 && (
                <div style={{ width: 28, height: 28, borderRadius: '50%', border: '2px solid #fff', background: '#94a3b8', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, marginLeft: -6 }}>
                  +{onlineUsers.length - 5}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
                <span className="dot-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: '#22c55e', display: 'inline-block' }} />
                <span style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>{onlineUsers.length} online</span>
              </div>
            </div>
          )}

          {/* Notifications bell */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setNotifOpen(o => !o)}
              style={{ padding: '6px 12px', background: notifOpen ? C.primaryLight : C.bg, color: notifOpen ? C.primaryDark : C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 15, cursor: 'pointer', position: 'relative' }}>
              🔔
              {unreadCount > 0 && (
                <span style={{
                  position: 'absolute', top: -4, right: -4,
                  background: C.danger, color: '#fff', borderRadius: '50%',
                  width: 16, height: 16, fontSize: 10, fontWeight: 700,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div style={{
                position: 'absolute', right: 0, top: '110%', width: 320, maxHeight: 400,
                overflowY: 'auto', background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 12, boxShadow: C.shadowLg, zIndex: 400, padding: 12,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: C.text }}>Notifications</span>
                  {unreadCount > 0 && (
                    <button onClick={markAllRead} style={{ fontSize: 11, color: C.primary, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Mark all read</button>
                  )}
                </div>
                {notifications.length === 0 && <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>No notifications</p>}
                {notifications.map(n => (
                  <div key={n.id} onClick={() => markRead(n.id)}
                    style={{
                      padding: '8px 10px', borderRadius: 8, marginBottom: 4,
                      background: n.read ? 'transparent' : C.primaryLight + '44',
                      border: `1px solid ${n.read ? 'transparent' : C.primary + '44'}`,
                      cursor: 'pointer',
                    }}>
                    <p style={{ margin: 0, fontSize: 12, color: C.text, lineHeight: 1.4 }}>{n.message}</p>
                    <p style={{ margin: '3px 0 0', fontSize: 10, color: C.muted }}>{new Date(n.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Export CSV */}
          <button className="btn" onClick={exportCSV}
            style={{ padding: '6px 12px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            ⬇ Export
          </button>

          <button className="btn" onClick={() => navigate(`/project/${projectId}/analytics`)}
            style={{ padding: '6px 15px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            📊 Analytics
          </button>

          <button className="btn" onClick={() => setSprintsOpen(true)}
            style={{ padding: '6px 15px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            🏃 Sprints
          </button>

          {isPrivileged && (
            <button className="btn" onClick={() => setSettingsOpen(true)}
              style={{ padding: '6px 15px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              ⚙ Settings
            </button>
          )}

          <button className="btn" onClick={() => setActivityOpen(o => !o)}
            style={{ padding: '6px 15px', background: activityOpen ? C.primaryLight : C.bg, color: activityOpen ? C.primaryDark : C.muted, border: `1px solid ${activityOpen ? C.primaryLight : C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600, transition: 'all 0.15s ease' }}>
            {activityOpen ? '✕ Activity' : '📋 Activity'}
          </button>

          {/* Dark mode toggle */}
          <button
            onClick={() => { const next = !darkMode; setDarkMode(next); localStorage.setItem('darkMode', String(next)); }}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            style={{ padding: '6px 10px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 15, cursor: 'pointer' }}>
            {darkMode ? '☀️' : '🌙'}
          </button>

          <div title="Keyboard shortcuts: press Shift+?" style={{ fontSize: 11, color: C.muted, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: '3px 7px', cursor: 'default' }}>
            ⌨ Shift+?
          </div>
        </div>
      </nav>

      <div style={{ padding: '20px 20px 26px', maxWidth: 1240, margin: '0 auto' }}>
        {/* Create task form */}
        <form onSubmit={createTask} className="anim-slide-up"
          style={{ display: 'flex', gap: 10, marginBottom: 16, background: C.surface, padding: '14px 18px', borderRadius: C.radius, border: `1px solid ${C.border}`, boxShadow: C.shadow, flexWrap: 'wrap' }}>
          <input ref={newTaskInputRef} value={newTask} onChange={e => setNewTask(e.target.value)} placeholder="New task title… (press N)" required
            className="field"
            style={{ flex: '1 1 240px', padding: '10px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, minWidth: 0, fontFamily: 'inherit' }} />
          <select value={newTaskAssignee} onChange={e => setNewTaskAssignee(e.target.value)} className="field"
            style={{ padding: '10px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.bg, color: newTaskAssignee ? C.text : C.muted, flexShrink: 0, fontFamily: 'inherit' }}>
            <option value="">Assign to… (optional)</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className="btn btn-primary"
            style={{ padding: '10px 24px', borderRadius: C.radius, fontSize: 14, fontWeight: 700, flexShrink: 0 }}>
            + Add Task
          </button>
        </form>

        {/* Filter bar */}
        <div className="anim-slide-up d1" style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          <input id="filter-search" value={filterSearch} onChange={e => setFilterSearch(e.target.value)}
            placeholder="🔍 Search tasks… (press F)"
            className="field"
            style={{ padding: '8px 12px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.surface, color: C.text, minWidth: 180, flex: '1 1 180px', fontFamily: 'inherit' }} />
          <select value={filterAssignee} onChange={e => setFilterAssignee(e.target.value)} className="field" style={selectStyle}>
            <option value="">All assignees</option>
            <option value="__unassigned">Unassigned</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)} className="field" style={selectStyle}>
            <option value="">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          {projectLabels.length > 0 && (
            <select value={filterLabel} onChange={e => setFilterLabel(e.target.value)} className="field" style={selectStyle}>
              <option value="">All labels</option>
              {projectLabels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          {sprints.length > 0 && (
            <select value={filterSprint} onChange={e => setFilterSprint(e.target.value)} className="field" style={selectStyle}>
              <option value="">All sprints</option>
              {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: filterBlocked ? C.danger : C.muted, cursor: 'pointer', padding: '8px 12px', background: filterBlocked ? C.dangerLight : C.surface, border: `1.5px solid ${filterBlocked ? C.blockedBorder : C.border}`, borderRadius: C.radius }}>
            <input type="checkbox" checked={filterBlocked} onChange={e => setFilterBlocked(e.target.checked)} style={{ accentColor: C.danger }} />
            Blocked
          </label>
          {filtersActive && (
            <button className="btn" onClick={clearFilters}
              style={{ padding: '8px 14px', background: C.primaryLight, color: C.primaryDark, border: 'none', borderRadius: C.radius, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              ✕ Clear filters
            </button>
          )}
        </div>

        {/* Skeleton loading */}
        {loading && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
            {COLUMNS.map(col => (
              <div key={col.key} style={{ background: C.bg, borderRadius: C.radius, padding: 14, border: `1px solid ${C.border}`, minHeight: 400 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                  <div className="skeleton" style={{ width: 10, height: 10, borderRadius: '50%' }} />
                  <div className="skeleton" style={{ height: 12, width: 70 }} />
                </div>
                {[1,2,3].map(i => (
                  <div key={i} className="skeleton" style={{ height: 72, marginBottom: 8, borderRadius: C.radius }} />
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Kanban board */}
        {!loading && (
          <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
              {COLUMNS.map((col, i) => {
                const colTasks = filteredTasks.filter(t => t.status === col.key);
                return (
                  <Column key={col.key} col={col} index={i}
                    tasks={colTasks}
                    onTaskClick={setSelectedTask}
                    wipLimit={settings[col.wipKey] as number | null}
                    focusedTaskId={focusedTaskId}
                    selectedTaskIds={selectedTaskIds}
                    onSelect={handleSelectTask}
                    theme={C}
                  />
                );
              })}
            </div>
            <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.18, 0.67, 0.6, 1.22)' }}>
              {activeTask ? (() => {
                const p = PRIORITY_STYLE[activeTask.priority] ?? PRIORITY_STYLE.medium;
                const overdue = isOverdue(activeTask);
                return (
                  <div style={{
                    background: C.surface, padding: '13px 14px', borderRadius: C.radius,
                    boxShadow: '0 20px 40px rgba(0,0,0,0.18), 0 8px 16px rgba(0,0,0,0.1)',
                    border: `1px solid ${overdue ? '#fca5a5' : C.border}`,
                    borderLeft: `3px solid ${activeTask.blocked ? C.danger : overdue ? C.danger : (PRIORITY_STYLE[activeTask.priority]?.color || C.border)}`,
                    transform: 'rotate(2deg) scale(1.03)',
                    cursor: 'grabbing', userSelect: 'none',
                  }}>
                    {activeTask.blocked && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: C.danger, padding: '1px 7px', borderRadius: 4, marginBottom: 6, display: 'inline-block' }}>BLOCKED</span>
                    )}
                    <p style={{ margin: '0 0 9px', fontWeight: 600, fontSize: 13, color: C.text, lineHeight: 1.4 }}>{activeTask.title}</p>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ padding: '2px 7px', borderRadius: 5, fontSize: 11, fontWeight: 700, ...p }}>{activeTask.priority}</span>
                      {activeTask.assignee_name && (
                        <span style={{ fontSize: 11, color: C.muted, background: C.bg, padding: '2px 7px', borderRadius: 5, border: `1px solid ${C.border}` }}>
                          @{activeTask.assignee_name}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })() : null}
            </DragOverlay>
          </DndContext>
        )}

        {/* Activity feed */}
        {activityOpen && (
          <div className="activity-panel" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: C.radius, padding: '20px 22px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 800, color: C.text, letterSpacing: '-0.1px' }}>Recent Activity</h3>
            {activity.length === 0 ? (
              <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>No activity yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activity.map((a: any, i) => (
                  <div key={a.id} className={`anim-slide-up d${Math.min(i + 1, 6)}`}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, padding: '6px 0', borderBottom: i < activity.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                    <span style={{ color: C.muted, fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {new Date(a.created_at).toLocaleString()}
                    </span>
                    <span style={{ width: 28, height: 28, borderRadius: '50%', background: `linear-gradient(135deg, ${C.primary}, #8b5cf6)`, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                      {(a.user_name || '?')[0].toUpperCase()}
                    </span>
                    <span>
                      <span style={{ fontWeight: 700, color: C.text }}>{a.user_name || 'Someone'}</span>
                      {' '}<span style={{ color: C.muted }}>{ACTION_LABELS[a.action] || a.action}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bulk action floating bar */}
      {selectedTaskIds.size > 0 && (
        <div style={{
          position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
          background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12,
          padding: '12px 20px', boxShadow: C.shadowLg, zIndex: 300,
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{selectedTaskIds.size} selected</span>
          <select onChange={e => { if (e.target.value) { bulkMove(e.target.value as Task['status']); (e.target as HTMLSelectElement).value = ''; } }} defaultValue=""
            style={{ padding: '6px 10px', border: `1px solid ${C.border}`, borderRadius: 6, background: C.bg, color: C.text, fontSize: 12, fontFamily: 'inherit' }}>
            <option value="">Move to…</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="done">Done</option>
          </select>
          <select onChange={e => { if (e.target.value) { bulkPriority(e.target.value); (e.target as HTMLSelectElement).value = ''; } }} defaultValue=""
            style={{ padding: '6px 10px', border: `1px solid ${C.border}`, borderRadius: 6, background: C.bg, color: C.text, fontSize: 12, fontFamily: 'inherit' }}>
            <option value="">Priority…</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <button onClick={bulkDelete}
            style={{ padding: '6px 14px', background: C.dangerLight, color: C.danger, border: `1px solid ${C.blockedBorder}`, borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            🗑 Delete
          </button>
          <button onClick={() => setSelectedTaskIds(new Set())}
            style={{ padding: '6px 14px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            ✕ Clear
          </button>
        </div>
      )}

      {selectedTask && (
        <TaskModal
          task={selectedTask}
          members={members}
          projectLabels={projectLabels}
          allTasks={tasks}
          sprints={sprints}
          extraComments={taskCommentsCache[selectedTask.id] || []}
          onClose={() => setSelectedTask(null)}
          onDelete={deleteTask}
          onUpdate={updated => {
            setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
            setSelectedTask(updated);
            api.get(`/projects/${projectId}/activity`).then(r => setActivity(r.data));
          }}
          theme={C}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          projectId={projectId!}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={setSettings}
          theme={C}
        />
      )}

      {sprintsOpen && (
        <SprintsModal
          projectId={projectId!}
          sprints={sprints}
          isPrivileged={isPrivileged}
          onClose={() => setSprintsOpen(false)}
          onSprintsChange={setSprints}
          theme={C}
        />
      )}

      {/* AI Chat Bubble */}
      <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 150 }}>
        {chatOpen && (
          <div style={{
            position: 'absolute', bottom: 68, right: 0, width: 360, maxHeight: 500,
            background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16,
            boxShadow: C.shadowLg, display: 'flex', flexDirection: 'column', overflow: 'hidden',
          }}>
            {/* Header */}
            <div style={{
              padding: '14px 18px', borderBottom: `1px solid ${C.border}`,
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <span style={{ fontSize: 20 }}>⚡</span>
              <div>
                <p style={{ margin: 0, fontWeight: 800, fontSize: 14, color: '#fff' }}>AI Assistant</p>
                <p style={{ margin: 0, fontSize: 11, color: 'rgba(255,255,255,0.75)' }}>Tell me what to do</p>
              </div>
              <button onClick={() => setChatOpen(false)}
                style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#fff', fontSize: 20, cursor: 'pointer', lineHeight: 1, opacity: 0.8 }}>×</button>
            </div>

            {/* Messages */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}
                 ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>
              {chatMessages.length === 0 && (
                <div style={{ textAlign: 'center', padding: '20px 10px' }}>
                  <p style={{ fontSize: 28, margin: '0 0 8px' }}>🤖</p>
                  <p style={{ fontSize: 13, color: C.muted, margin: '0 0 14px', lineHeight: 1.5 }}>
                    Tell me what to do — I can create tasks, assign members, set up sprints, and more.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {[
                      'Create a task "Fix login bug" high priority, assign to me',
                      'Create a sprint called Sprint 1, 2 weeks starting today',
                      'Add subtasks: investigate, fix, test to Fix login bug',
                    ].map(hint => (
                      <button key={hint} onClick={() => setChatInput(hint)}
                        style={{ padding: '7px 12px', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 11, color: C.muted, cursor: 'pointer', textAlign: 'left' }}
                        onMouseEnter={e => (e.currentTarget.style.borderColor = C.primary)}
                        onMouseLeave={e => (e.currentTarget.style.borderColor = C.border)}>
                        {hint}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {chatMessages.map((msg, i) => (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start', gap: 4 }}>
                  <div style={{
                    maxWidth: '85%', padding: '9px 13px',
                    borderRadius: msg.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    background: msg.role === 'user' ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : C.bg,
                    color: msg.role === 'user' ? '#fff' : C.text,
                    fontSize: 13, lineHeight: 1.5,
                    border: msg.role === 'assistant' ? `1px solid ${C.border}` : 'none',
                  }}>
                    {msg.content}
                  </div>
                  {msg.actions && msg.actions.length > 0 && (
                    <div style={{ maxWidth: '85%', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {msg.actions.map((a, j) => (
                        <div key={j} style={{
                          fontSize: 11, padding: '3px 9px', borderRadius: 6,
                          background: a.result.ok ? C.successLight : C.dangerLight,
                          color: a.result.ok ? '#166534' : C.danger,
                          border: `1px solid ${a.result.ok ? '#bbf7d0' : C.blockedBorder}`,
                        }}>
                          {a.result.ok ? '✓' : '✗'} {a.result.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {chatLoading && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: C.bg, borderRadius: '14px 14px 14px 4px', border: `1px solid ${C.border}`, alignSelf: 'flex-start', maxWidth: '75%' }}>
                  <span className="spinner" style={{ width: 14, height: 14 }} />
                  <span style={{ fontSize: 12, color: C.muted }}>Thinking…</span>
                </div>
              )}
            </div>

            {/* Input */}
            <form onSubmit={sendAgentMessage} style={{ padding: '12px 14px', borderTop: `1px solid ${C.border}`, display: 'flex', gap: 8 }}>
              <input value={chatInput} onChange={e => setChatInput(e.target.value)}
                placeholder="Create tasks, assign members, set sprints…"
                disabled={chatLoading} className="field"
                style={{ flex: 1, padding: '9px 12px', border: `1.5px solid ${C.border}`, borderRadius: 10, fontSize: 13, background: C.bg, color: C.text, fontFamily: 'inherit' }}
                onFocus={e => (e.target.style.borderColor = C.primary)}
                onBlur={e => (e.target.style.borderColor = C.border)} />
              <button type="submit" disabled={chatLoading || !chatInput.trim()}
                style={{
                  padding: '9px 14px', borderRadius: 10, fontSize: 14, border: 'none',
                  background: chatInput.trim() && !chatLoading ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : C.border,
                  color: '#fff', cursor: chatInput.trim() && !chatLoading ? 'pointer' : 'default',
                }}>↑</button>
            </form>
          </div>
        )}

        {/* Bubble toggle */}
        <button onClick={() => setChatOpen(o => !o)}
          style={{
            width: 54, height: 54, borderRadius: '50%', border: 'none', cursor: 'pointer',
            background: chatOpen ? C.border : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            boxShadow: chatOpen ? 'none' : '0 4px 20px rgba(99,102,241,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 22, transition: 'all 0.2s ease',
          }}>
          {chatOpen ? <span style={{ color: C.text, fontSize: 20 }}>×</span> : '🤖'}
        </button>
      </div>
    </div>
  );
}
