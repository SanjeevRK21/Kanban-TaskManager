import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import { DndContext, DragEndEvent, DragStartEvent, DragOverlay, useDraggable, useDroppable } from '@dnd-kit/core';

const C = {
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

const api = axios.create({ baseURL: `${(import.meta.env.VITE_API_URL as string) || ''}/api` });
api.interceptors.request.use(c => { c.headers.Authorization = `Bearer ${localStorage.getItem('token')}`; return c; });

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
}
interface Subtask { id: string; task_id: string; title: string; completed: boolean; position: number; }
interface Comment { id: string; task_id: string; content: string; author_name: string; created_at: string; }
interface Member { id: string; name: string; username: string; role: string; }
interface PresenceUser { id: string; name: string; avatar_url?: string; }
interface ProjectSettings {
  wip_limit_todo: number | null;
  wip_limit_in_progress: number | null;
  wip_limit_done: number | null;
  auto_archive_days: number | null;
}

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

const DUE_STYLES: Record<string, { color: string; fontWeight: number; bg?: string }> = {
  overdue:  { color: '#dc2626', fontWeight: 700, bg: '#fee2e2' },
  today:    { color: '#dc2626', fontWeight: 700 },
  tomorrow: { color: '#d97706', fontWeight: 600 },
  soon:     { color: '#d97706', fontWeight: 500 },
  normal:   { color: C.muted, fontWeight: 400 },
};

function cardAge(task: Task): number {
  if (!task.last_moved_at) return 0;
  return Math.floor((Date.now() - new Date(task.last_moved_at).getTime()) / 86400000);
}

function TaskCard({ task, onClick, focused }: { task: Task; onClick: () => void; focused?: boolean }) {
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
        background: isDragging ? 'transparent' : task.blocked ? C.blockedLight : C.surface,
        padding: '13px 14px', borderRadius: C.radius, marginBottom: 8,
        boxShadow: isDragging ? 'none' : C.shadow,
        opacity: isDragging ? 0 : aged ? 0.6 : 1,
        transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined,
        userSelect: 'none', position: 'relative',
        border: isDragging ? `2px dashed ${C.border}` : task.blocked ? `1.5px solid ${C.blockedBorder}` : `1px solid ${overdue ? '#fca5a5' : C.border}`,
        borderLeft: isDragging ? `2px dashed ${C.border}` : `3px solid ${task.blocked ? C.blocked : overdue ? C.danger : (PRIORITY_STYLE[task.priority]?.color || C.border)}`,
        transition: isDragging ? 'none' : 'opacity 0.3s ease',
        outline: focused ? `2px solid ${C.primary}` : 'none',
        outlineOffset: focused ? 2 : 0,
      }}>
      {/* expand hint */}
      <div style={{
        position: 'absolute', top: 8, right: 8,
        opacity: hovered && !isDragging ? 1 : 0,
        transition: 'opacity 0.15s ease',
        fontSize: 11, color: C.muted, background: C.bg,
        border: `1px solid ${C.border}`, borderRadius: 4,
        padding: '1px 5px', pointerEvents: 'none', lineHeight: 1.6,
      }}>
        dbl-click
      </div>

      {/* Blocked badge */}
      {task.blocked && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 7 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: C.danger, padding: '1px 7px', borderRadius: 4 }}>BLOCKED</span>
          {task.blocked_reason && <span style={{ fontSize: 10, color: C.danger, fontStyle: 'italic' }}>{task.blocked_reason}</span>}
        </div>
      )}

      {/* Card aging indicator */}
      {aged && (
        <div style={{ position: 'absolute', top: 8, left: -1, background: '#94a3b8', color: '#fff', fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: '0 3px 3px 0' }}>
          {age}d stale
        </div>
      )}

      <p style={{ margin: '0 0 7px', fontWeight: 600, fontSize: 13, color: C.text, lineHeight: 1.4, paddingRight: hovered ? 60 : 0, paddingTop: aged ? 12 : 0 }}>{task.title}</p>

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
          <span style={{ fontSize: 11, color: C.muted, background: C.bg, padding: '2px 7px', borderRadius: 5, border: `1px solid ${C.border}` }}>
            @{task.assignee_name}
          </span>
        )}
        {due && (
          <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, ...dueStyle, background: dueStyle?.bg || 'transparent' }}>
            {due.urgent === 'overdue' ? '⚠ ' : ''}{due.text}
          </span>
        )}
        {subtaskTotal > 0 && (
          <span style={{ fontSize: 11, color: subtaskDone === subtaskTotal ? C.success : C.muted, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
            <span style={{ display: 'inline-block', width: 28, height: 4, background: C.border, borderRadius: 2, overflow: 'hidden', verticalAlign: 'middle' }}>
              <span style={{ display: 'block', height: '100%', width: `${(subtaskDone / subtaskTotal) * 100}%`, background: subtaskDone === subtaskTotal ? C.success : C.primary, borderRadius: 2, transition: 'width 0.3s ease' }} />
            </span>
            {subtaskDone}/{subtaskTotal}
          </span>
        )}
      </div>
    </div>
  );
}

function Column({ col, tasks, onTaskClick, index, wipLimit, focusedTaskId }: {
  col: typeof COLUMNS[0]; tasks: Task[]; onTaskClick: (t: Task) => void; index: number;
  wipLimit: number | null; focusedTaskId: string | null;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: col.key });
  const delayClass = `d${index + 1}`;
  const overWip = wipLimit !== null && wipLimit > 0 && tasks.length > wipLimit;
  const atWip = wipLimit !== null && wipLimit > 0 && tasks.length === wipLimit;

  return (
    <div ref={setNodeRef} className={`kanban-col anim-slide-up ${delayClass}`}
      style={{
        background: overWip ? '#fef2f2' : isOver ? col.accent : C.bg,
        borderRadius: C.radius, padding: 14, minHeight: 420,
        border: `1.5px solid ${overWip ? '#fca5a5' : isOver ? col.border : C.border}`,
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <div className={isOver ? 'dot-pulse' : ''} style={{ width: 10, height: 10, borderRadius: '50%', background: col.dot, flexShrink: 0 }} />
        <h3 style={{ margin: 0, fontWeight: 800, fontSize: 11, color: C.text, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          {col.label}
        </h3>
        <span style={{
          marginLeft: 'auto', fontSize: 11, fontWeight: 700,
          color: overWip ? C.danger : C.muted,
          background: overWip ? C.dangerLight : C.surface,
          border: `1px solid ${overWip ? C.blockedBorder : C.border}`,
          borderRadius: 20, padding: '1px 8px',
        }}>
          {tasks.length}{wipLimit ? ` / ${wipLimit}` : ''}
        </span>
      </div>

      {/* WIP limit warning */}
      {overWip && (
        <div className="wip-warning" style={{
          padding: '6px 10px', marginBottom: 10, borderRadius: 6,
          background: C.dangerLight, border: `1px solid ${C.blockedBorder}`,
          fontSize: 11, fontWeight: 600, color: C.danger, textAlign: 'center',
        }}>
          ⚠ WIP limit exceeded ({tasks.length}/{wipLimit})
        </div>
      )}
      {atWip && !overWip && (
        <div style={{
          padding: '6px 10px', marginBottom: 10, borderRadius: 6,
          background: C.warningLight, border: `1px solid #fde68a`,
          fontSize: 11, fontWeight: 600, color: '#92400e', textAlign: 'center',
        }}>
          WIP limit reached ({tasks.length}/{wipLimit})
        </div>
      )}

      {tasks.map(task => (
        <TaskCard key={task.id} task={task} onClick={() => onTaskClick(task)} focused={task.id === focusedTaskId} />
      ))}
    </div>
  );
}

function TaskModal({ task, members, extraComments, projectLabels, onClose, onDelete, onUpdate }: {
  task: Task; members: Member[]; extraComments: Comment[]; projectLabels: Label[];
  onClose: () => void; onDelete: (id: string) => void; onUpdate: (updated: Task) => void;
}) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [text, setText] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    title: task.title, description: task.description || '',
    priority: task.priority, status: task.status,
    assignee_id: task.assignee_id || '',
    due_date: task.due_date ? task.due_date.split('T')[0] : '',
    blocked: task.blocked || false,
    blocked_reason: task.blocked_reason || '',
  });
  const p = PRIORITY_STYLE[task.priority] ?? PRIORITY_STYLE.medium;
  const overdue = isOverdue(task);
  const due = relativeDue(task);
  const dueStyle = due ? DUE_STYLES[due.urgent] : null;
  const taskLabels = task.labels ?? [];
  const subtaskTotal = subtasks.length;
  const subtaskDone = subtasks.filter(s => s.completed).length;

  useEffect(() => {
    api.get(`/comments/task/${task.id}`).then(r => setComments(r.data));
    api.get(`/subtasks/task/${task.id}`).then(r => setSubtasks(r.data));
  }, [task.id]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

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
    in_progress: { background: C.warningLight, color: '#92400e' },
    done:        { background: C.successLight, color: '#166534' },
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
    const { data } = await api.post(`/subtasks/task/${task.id}`, { title: newSubtask });
    setSubtasks(prev => [...prev, data]);
    setNewSubtask('');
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
      const { data } = await api.patch(`/tasks/${task.id}`, payload);
      onUpdate(data); setEditing(false);
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to save');
    } finally { setSaving(false); }
  }

  const selectStyle: React.CSSProperties = {
    padding: '9px 11px', border: `1.5px solid ${C.border}`, borderRadius: C.radius,
    fontSize: 13, background: C.bg, color: C.text, width: '100%', fontFamily: 'inherit',
  };

  return (
    <div className="modal-backdrop" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div className="modal-content" onClick={e => e.stopPropagation()}
        style={{ background: C.surface, borderRadius: 14, padding: 26, width: '100%', maxWidth: 580, maxHeight: '90vh', overflowY: 'auto', boxShadow: C.shadowLg }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18, gap: 10 }}>
          {editing ? (
            <input value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })}
              className="field"
              style={{ flex: 1, fontSize: 18, fontWeight: 800, color: C.text, border: `1.5px solid ${C.border}`, borderRadius: C.radius, padding: '8px 11px', fontFamily: 'inherit' }} />
          ) : (
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text, flex: 1, lineHeight: 1.3 }}>{task.title}</h2>
          )}
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button className="btn" onClick={toggleBlocked} title={task.blocked ? 'Unblock' : 'Mark as Blocked'}
              style={{ padding: '6px 12px', background: task.blocked ? C.dangerLight : C.bg, color: task.blocked ? C.danger : C.muted, border: `1px solid ${task.blocked ? C.blockedBorder : C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              {task.blocked ? '🔓 Unblock' : '🚫 Block'}
            </button>
            <button className="btn" onClick={() => setEditing(v => !v)}
              style={{ padding: '6px 12px', background: editing ? C.primaryLight : C.bg, color: editing ? C.primaryDark : C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              {editing ? 'Cancel' : '✏ Edit'}
            </button>
            <button className="btn" onClick={onClose}
              style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: C.muted, lineHeight: 1, padding: '0 4px' }}>×</button>
          </div>
        </div>

        {/* Blocked banner */}
        {task.blocked && (
          <div style={{ padding: '10px 14px', marginBottom: 14, borderRadius: C.radius, background: C.dangerLight, border: `1px solid ${C.blockedBorder}`, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 16 }}>🚫</span>
            <div>
              <span style={{ fontSize: 13, fontWeight: 700, color: C.danger }}>This task is blocked</span>
              {task.blocked_reason && <p style={{ margin: '2px 0 0', fontSize: 12, color: '#991b1b' }}>{task.blocked_reason}</p>}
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
                  <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: C.muted }}>{label}</label>
                  <select value={(editForm as any)[key]} onChange={e => setEditForm({ ...editForm, [key]: e.target.value })} className="field" style={selectStyle}>
                    {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              ))}
              <div>
                <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: C.muted }}>Assignee</label>
                <select value={editForm.assignee_id} onChange={e => setEditForm({ ...editForm, assignee_id: e.target.value })} className="field" style={selectStyle}>
                  <option value="">Unassigned</option>
                  {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: C.muted }}>Due Date</label>
                <input type="date" value={editForm.due_date} onChange={e => setEditForm({ ...editForm, due_date: e.target.value })}
                  className="field" style={{ ...selectStyle, fontFamily: 'inherit' }} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: C.text, cursor: 'pointer' }}>
                <input type="checkbox" checked={editForm.blocked} onChange={e => setEditForm({ ...editForm, blocked: e.target.checked })} />
                Blocked
              </label>
              {editForm.blocked && (
                <input value={editForm.blocked_reason} onChange={e => setEditForm({ ...editForm, blocked_reason: e.target.value })}
                  placeholder="Reason…" className="field"
                  style={{ flex: 1, padding: '6px 10px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, background: C.bg, fontFamily: 'inherit' }} />
              )}
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 5, fontSize: 12, fontWeight: 600, color: C.muted }}>Description (supports markdown)</label>
              <textarea value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} rows={3}
                className="field"
                style={{ width: '100%', padding: '9px 11px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.bg, color: C.text, resize: 'vertical', boxSizing: 'border-box', fontFamily: "'Fira Code', 'Consolas', monospace" }} />
            </div>
            <button className="btn btn-primary" onClick={saveEdit} disabled={saving}
              style={{ padding: '10px 0', borderRadius: C.radius, fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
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
                <span style={{ fontSize: 12, color: C.muted, padding: '3px 9px', background: C.bg, borderRadius: 5, border: `1px solid ${C.border}` }}>
                  @{task.assignee_name}
                </span>
              )}
              {due && (
                <span style={{ fontSize: 12, padding: '3px 9px', borderRadius: 5, ...dueStyle, background: dueStyle?.bg || C.bg }}>
                  {due.urgent === 'overdue' ? '⚠ ' : ''}{due.text}
                </span>
              )}
            </div>

            {/* Labels */}
            {taskLabels.length > 0 && (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 10 }}>
                {taskLabels.map(l => (
                  <span key={l.id} style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4, background: l.color + '22', color: l.color, border: `1px solid ${l.color}44` }}>{l.name}</span>
                ))}
              </div>
            )}

            {task.description && (
              <div style={{ color: '#475569', fontSize: 13, margin: '0 0 8px', lineHeight: 1.65, whiteSpace: 'pre-wrap', fontFamily: "'Fira Code', 'Consolas', monospace", background: C.bg, padding: '10px 12px', borderRadius: C.radius, border: `1px solid ${C.border}` }}>
                {task.description}
              </div>
            )}
          </div>
        )}

        {/* Labels picker */}
        {projectLabels.length > 0 && (
          <>
            <hr style={{ border: 'none', borderTop: `1px solid ${C.border}`, margin: '12px 0' }} />
            <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: C.text }}>Labels</h4>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {projectLabels.map(l => {
                const active = taskLabels.some(tl => tl.id === l.id);
                return (
                  <button key={l.id} className="btn" onClick={() => toggleLabel(l)}
                    style={{ padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, cursor: 'pointer',
                      background: active ? l.color + '22' : C.bg, color: active ? l.color : C.muted,
                      border: `1.5px solid ${active ? l.color : C.border}`,
                    }}>
                    {active ? '✓ ' : ''}{l.name}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <hr style={{ border: 'none', borderTop: `1px solid ${C.border}`, margin: '12px 0' }} />

        {/* Subtasks */}
        <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: C.text }}>
          Subtasks {subtaskTotal > 0 && (
            <span style={{ fontWeight: 400, color: C.muted }}>({subtaskDone}/{subtaskTotal})</span>
          )}
        </h4>
        {subtaskTotal > 0 && (
          <div style={{ height: 6, background: C.border, borderRadius: 3, marginBottom: 10, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(subtaskDone / subtaskTotal) * 100}%`, background: subtaskDone === subtaskTotal ? C.success : C.primary, borderRadius: 3, transition: 'width 0.3s ease' }} />
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 }}>
          {subtasks.map(sub => (
            <div key={sub.id} className="subtask-row" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: C.bg, borderRadius: 6, border: `1px solid ${C.border}` }}>
              <input type="checkbox" checked={sub.completed} onChange={() => toggleSubtask(sub)}
                style={{ accentColor: C.primary, cursor: 'pointer', width: 16, height: 16 }} />
              <span style={{ flex: 1, fontSize: 13, color: sub.completed ? C.muted : C.text, textDecoration: sub.completed ? 'line-through' : 'none' }}>{sub.title}</span>
              <button className="btn" onClick={() => deleteSubtask(sub.id)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1 }}
                onMouseEnter={e => e.currentTarget.style.color = C.danger}
                onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
            </div>
          ))}
        </div>
        <form onSubmit={addSubtask} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input value={newSubtask} onChange={e => setNewSubtask(e.target.value)} placeholder="Add a subtask…"
            className="field"
            style={{ flex: 1, padding: '7px 11px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.bg, fontFamily: 'inherit' }} />
          <button className="btn btn-primary" style={{ padding: '7px 14px', borderRadius: C.radius, fontSize: 12, fontWeight: 700 }}>+</button>
        </form>

        <hr style={{ border: 'none', borderTop: `1px solid ${C.border}`, margin: '12px 0' }} />

        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: C.text }}>Comments ({comments.length})</h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 13 }}>
          {comments.map(c => (
            <div key={c.id} className="comment-item"
              style={{ padding: '10px 13px', background: C.bg, borderRadius: C.radius, border: `1px solid ${C.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5, alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12, color: C.text }}>{c.author_name}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: C.muted }}>{new Date(c.created_at).toLocaleString()}</span>
                  <button className="btn" onClick={() => deleteComment(c.id)}
                    style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1 }}
                    onMouseEnter={e => e.currentTarget.style.color = C.danger}
                    onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: C.text, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{c.content}</p>
            </div>
          ))}
          {!comments.length && <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>No comments yet.</p>}
        </div>

        <form onSubmit={addComment} style={{ display: 'flex', gap: 8 }}>
          <input value={text} onChange={e => setText(e.target.value)} onKeyDown={handleCommentKey}
            placeholder="Add a comment… (Ctrl+Enter to post)"
            className="field"
            style={{ flex: 1, padding: '9px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.bg, fontFamily: 'inherit' }} />
          <button className="btn btn-primary" style={{ padding: '9px 18px', borderRadius: C.radius, fontSize: 13, fontWeight: 700 }}>Post</button>
        </form>

        <button className="btn btn-danger" onClick={() => { onDelete(task.id); onClose(); }}
          style={{ marginTop: 16, width: '100%', padding: '9px 0', background: C.dangerLight, color: C.danger, border: 'none', borderRadius: C.radius, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
          Delete Task
        </button>
      </div>
    </div>
  );
}

function SettingsModal({ projectId, settings, onClose, onSave }: {
  projectId: string; settings: ProjectSettings; onClose: () => void; onSave: (s: ProjectSettings) => void;
}) {
  const [form, setForm] = useState({ ...settings });

  async function handleSave() {
    const { data } = await api.patch(`/projects/${projectId}/settings`, form);
    onSave(data);
    onClose();
  }

  const fieldStyle: React.CSSProperties = {
    width: '100%', padding: '9px 11px', border: `1.5px solid ${C.border}`, borderRadius: C.radius,
    fontSize: 13, background: C.bg, color: C.text, fontFamily: 'inherit',
  };

  return (
    <div className="modal-backdrop" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div className="modal-content" onClick={e => e.stopPropagation()}
        style={{ background: C.surface, borderRadius: 14, padding: 26, width: '100%', maxWidth: 420, boxShadow: C.shadowLg }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text }}>Board Settings</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: C.muted, lineHeight: 1 }}>×</button>
        </div>

        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: C.text }}>WIP Limits</h4>
        <p style={{ margin: '0 0 14px', fontSize: 12, color: C.muted }}>Set maximum cards per column. Leave empty for no limit.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
          {[
            { key: 'wip_limit_todo' as const, label: 'To Do' },
            { key: 'wip_limit_in_progress' as const, label: 'In Progress' },
            { key: 'wip_limit_done' as const, label: 'Done' },
          ].map(({ key, label }) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label style={{ width: 100, fontSize: 13, fontWeight: 600, color: C.text }}>{label}</label>
              <input type="number" min="0" placeholder="No limit" className="field"
                value={form[key] ?? ''} onChange={e => setForm({ ...form, [key]: e.target.value === '' ? null : parseInt(e.target.value) })}
                style={fieldStyle} />
            </div>
          ))}
        </div>

        <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: C.text }}>Auto-Archive</h4>
        <p style={{ margin: '0 0 14px', fontSize: 12, color: C.muted }}>Hide "Done" tasks after N days. Leave empty to disable.</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <label style={{ fontSize: 13, fontWeight: 600, color: C.text }}>Days</label>
          <input type="number" min="1" placeholder="Disabled" className="field"
            value={form.auto_archive_days ?? ''} onChange={e => setForm({ ...form, auto_archive_days: e.target.value === '' ? null : parseInt(e.target.value) })}
            style={{ ...fieldStyle, width: 120 }} />
        </div>

        <button className="btn btn-primary" onClick={handleSave}
          style={{ width: '100%', padding: '10px 0', borderRadius: C.radius, fontSize: 13, fontWeight: 700 }}>
          Save Settings
        </button>
      </div>
    </div>
  );
}

export default function Board() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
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

  // Filtering state
  const [filterSearch, setFilterSearch] = useState('');
  const [filterAssignee, setFilterAssignee] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterLabel, setFilterLabel] = useState('');
  const [filterBlocked, setFilterBlocked] = useState(false);
  const filtersActive = filterSearch || filterAssignee || filterPriority || filterLabel || filterBlocked;

  // Keyboard navigation
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);

  const selectedTaskRef = useRef<Task | null>(null);
  selectedTaskRef.current = selectedTask;
  const newTaskInputRef = useRef<HTMLInputElement>(null);

  const user = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);

  useEffect(() => {
    Promise.all([
      api.get(`/tasks/project/${projectId}`),
      api.get(`/projects/${projectId}/members`),
      api.get(`/projects/${projectId}/activity`),
      api.get(`/projects/${projectId}/settings`),
      api.get(`/labels/project/${projectId}`),
    ]).then(([tasksRes, membersRes, activityRes, settingsRes, labelsRes]) => {
      setTasks(tasksRes.data);
      setMembers(membersRes.data);
      setActivity(activityRes.data);
      setSettings(settingsRes.data);
      setProjectLabels(labelsRes.data);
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

    return () => { s.emit('leave-project', projectId); s.disconnect(); };
  }, [projectId]);

  // Filter tasks
  const filteredTasks = useMemo(() => {
    let result = tasks;

    // Auto-archive: hide done tasks older than auto_archive_days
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
    if (filterAssignee) {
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
    return result;
  }, [tasks, filterSearch, filterAssignee, filterPriority, filterLabel, filterBlocked, settings.auto_archive_days]);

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
      if (selectedTask) return; // modal handles its own keys
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        newTaskInputRef.current?.focus();
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        document.getElementById('filter-search')?.focus();
        return;
      }
      if (e.key === '?' && e.shiftKey) {
        e.preventDefault();
        alert('Keyboard Shortcuts:\n\nN — New task\nF — Focus search\n↑↓ — Navigate cards\n←→ — Move card between columns\nEnter — Open focused card\nE — Edit focused card\nB — Toggle blocked on focused card\nEsc — Close modal / Clear focus');
        return;
      }
      if (e.key === 'Escape') {
        setFocusedTaskId(null);
        return;
      }

      // Arrow navigation
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        if (!focusedTaskId) {
          if (flatTaskIds.length) setFocusedTaskId(flatTaskIds[0]);
          return;
        }
        const idx = flatTaskIds.indexOf(focusedTaskId);
        if (e.key === 'ArrowDown' && idx < flatTaskIds.length - 1) setFocusedTaskId(flatTaskIds[idx + 1]);
        if (e.key === 'ArrowUp' && idx > 0) setFocusedTaskId(flatTaskIds[idx - 1]);
        return;
      }

      // Left/Right to move focused card between columns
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

      // Enter opens focused card
      if (e.key === 'Enter' && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (task) setSelectedTask(task);
        return;
      }

      // E to edit focused card
      if ((e.key === 'e' || e.key === 'E') && focusedTaskId) {
        e.preventDefault();
        const task = filteredTasks.find(t => t.id === focusedTaskId);
        if (task) setSelectedTask(task);
        return;
      }

      // B to toggle blocked on focused card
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
  }

  const isPrivileged = ['owner', 'admin'].includes(myRole);

  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Navbar */}
      <nav style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: '0 24px', height: 58, display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 1px 0 #e2e8f0, 0 2px 8px rgba(0,0,0,0.04)', position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20, filter: 'drop-shadow(0 2px 4px rgba(99,102,241,0.3))' }}>⚡</span>
          <a href="/app" className="nav-back" style={{ color: C.muted, fontSize: 13, textDecoration: 'none', fontWeight: 500 }}>← Projects</a>
          <span style={{ color: C.border, fontSize: 18 }}>|</span>
          <span style={{ fontWeight: 800, fontSize: 15, color: C.text }}>Kanban Board</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
          <button className="btn" onClick={() => navigate(`/project/${projectId}/analytics`)}
            style={{ padding: '6px 15px', background: C.bg, color: C.muted, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            📊 Analytics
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
            style={{ padding: '10px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.bg, color: newTaskAssignee ? C.text : C.muted, flexShrink: 0 }}>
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
          <select value={filterAssignee} onChange={e => setFilterAssignee(e.target.value)} className="field"
            style={{ padding: '8px 12px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, background: C.surface, color: filterAssignee ? C.text : C.muted }}>
            <option value="">All assignees</option>
            <option value="__unassigned">Unassigned</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)} className="field"
            style={{ padding: '8px 12px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, background: C.surface, color: filterPriority ? C.text : C.muted }}>
            <option value="">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          {projectLabels.length > 0 && (
            <select value={filterLabel} onChange={e => setFilterLabel(e.target.value)} className="field"
              style={{ padding: '8px 12px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 12, background: C.surface, color: filterLabel ? C.text : C.muted }}>
              <option value="">All labels</option>
              {projectLabels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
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
                let colTasks = filteredTasks.filter(t => t.status === col.key);
                if (filterAssignee === '__unassigned') {
                  colTasks = colTasks.filter(t => !t.assignee_id);
                }
                return (
                  <Column key={col.key} col={col} index={i}
                    tasks={colTasks}
                    onTaskClick={setSelectedTask}
                    wipLimit={settings[col.wipKey] as number | null}
                    focusedTaskId={focusedTaskId}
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

      {selectedTask && (
        <TaskModal
          task={selectedTask} members={members} projectLabels={projectLabels}
          extraComments={taskCommentsCache[selectedTask.id] || []}
          onClose={() => setSelectedTask(null)}
          onDelete={deleteTask}
          onUpdate={updated => {
            setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
            setSelectedTask(updated);
            api.get(`/projects/${projectId}/activity`).then(r => setActivity(r.data));
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          projectId={projectId!}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={setSettings}
        />
      )}
    </div>
  );
}
