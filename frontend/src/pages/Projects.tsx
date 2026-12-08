import { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

const C = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', danger: '#ef4444', dangerLight: '#fee2e2',
  success: '#22c55e', successLight: '#dcfce7',
  radius: '10px',
  shadow: '0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)',
  shadowMd: '0 4px 12px rgba(0,0,0,0.08)',
  shadowLg: '0 20px 50px rgba(0,0,0,0.14)',
};

const ROLE_COLORS: Record<string, { bg: string; color: string }> = {
  owner:     { bg: '#fef3c7', color: '#92400e' },
  admin:     { bg: '#ede9fe', color: '#5b21b6' },
  developer: { bg: '#dbeafe', color: '#1e40af' },
  tester:    { bg: '#dcfce7', color: '#166534' },
  member:    { bg: '#f1f5f9', color: '#475569' },
};

const AVATAR_COLORS = ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#06b6d4','#f97316'];

function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h];
}

const api = axios.create({ baseURL: `${(import.meta.env.VITE_API_URL as string) || ''}/api` });
api.interceptors.request.use(c => { c.headers.Authorization = `Bearer ${localStorage.getItem('token')}`; return c; });

export default function Projects() {
  const [projects, setProjects] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [createError, setCreateError] = useState('');
  const [managingId, setManagingId] = useState<string | null>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviteError, setInviteError] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const user = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();

  useEffect(() => {
    api.get('/projects').then(r => { setProjects(r.data); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  async function openMembers(projectId: string) {
    setManagingId(projectId);
    setInviteUsername(''); setInviteRole('member'); setInviteError('');
    const r = await api.get(`/projects/${projectId}/members`);
    setMembers(r.data);
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault(); setInviteError('');
    try {
      await api.post(`/projects/${managingId}/invite`, { username: inviteUsername, role: inviteRole });
      setInviteUsername('');
      const r = await api.get(`/projects/${managingId}/members`);
      setMembers(r.data);
    } catch (err: any) {
      setInviteError(err.response?.data?.error || 'Failed to invite member');
    }
  }

  async function changeRole(userId: string, role: string) {
    try {
      await api.patch(`/projects/${managingId}/members/${userId}/role`, { role });
      setMembers(prev => prev.map(m => m.id === userId ? { ...m, role } : m));
    } catch { /* ignore */ }
  }

  async function removeMember(userId: string) {
    if (!window.confirm('Remove this member from the project?')) return;
    try {
      await api.delete(`/projects/${managingId}/members/${userId}`);
      setMembers(prev => prev.filter(m => m.id !== userId));
    } catch { /* ignore */ }
  }

  async function deleteProject(projectId: string) {
    if (!window.confirm('Delete this project? All tasks and data will be permanently removed.')) return;
    try {
      await api.delete(`/projects/${projectId}`);
      setProjects(prev => prev.filter(p => p.id !== projectId));
    } catch { /* ignore */ }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault(); setCreateError('');
    try {
      const { data } = await api.post('/projects', { name, description });
      setProjects([data, ...projects]);
      setName(''); setDescription('');
    } catch (err: any) {
      setCreateError(err.response?.data?.error || 'Failed to create project');
    }
  }

  const managingProject = projects.find(p => p.id === managingId);

  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Navbar */}
      <nav style={{
        background: C.surface, borderBottom: `1px solid ${C.border}`,
        padding: '0 28px', height: 64,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        position: 'sticky', top: 0, zIndex: 100,
        boxShadow: '0 1px 0 #e2e8f0, 0 2px 8px rgba(0,0,0,0.04)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 22, filter: 'drop-shadow(0 2px 4px rgba(99,102,241,0.3))' }}>⚡</span>
          <span style={{ fontWeight: 800, fontSize: 19, color: C.primary, letterSpacing: '-0.4px' }}>TaskFlow</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 36, height: 36, borderRadius: '50%',
              background: `linear-gradient(135deg, ${C.primary}, #8b5cf6)`,
              color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 14, fontWeight: 700, flexShrink: 0,
              boxShadow: '0 2px 8px rgba(99,102,241,0.3)',
            }}>
              {(user.name || 'U')[0].toUpperCase()}
            </div>
            <div>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: C.text, lineHeight: 1.2 }}>{user.name || 'User'}</p>
              {user.username && <p style={{ margin: 0, fontSize: 11, color: C.muted, lineHeight: 1.2 }}>@{user.username}</p>}
            </div>
          </div>
          <button className="btn"
            onClick={() => { localStorage.removeItem('token'); localStorage.removeItem('user'); navigate('/'); }}
            style={{ padding: '7px 16px', background: 'transparent', border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, color: C.muted, cursor: 'pointer', transition: 'background 0.15s ease, color 0.15s ease' }}
            onMouseEnter={e => { const el = e.currentTarget; el.style.background = '#f1f5f9'; el.style.color = C.text; }}
            onMouseLeave={e => { const el = e.currentTarget; el.style.background = 'transparent'; el.style.color = C.muted; }}
          >
            Logout
          </button>
        </div>
      </nav>

      <div className="page-enter" style={{ maxWidth: 1120, margin: '0 auto', padding: '40px 24px' }}>
        {/* Page header */}
        <div className="anim-slide-up" style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 5 }}>
            <h1 style={{ fontSize: 26, fontWeight: 800, color: C.text, margin: 0, letterSpacing: '-0.4px' }}>My Projects</h1>
            <span style={{ fontSize: 13, fontWeight: 700, color: C.muted, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: '2px 11px', boxShadow: C.shadow }}>
              {projects.length}
            </span>
          </div>
          <p style={{ color: C.muted, margin: 0, fontSize: 14 }}>Manage your projects and collaborate with your team</p>
        </div>

        {/* Create form */}
        <div className="anim-slide-up d1" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: C.radius, padding: '20px 24px', marginBottom: 32, boxShadow: C.shadow }}>
          <p style={{ margin: '0 0 14px', fontWeight: 700, fontSize: 14, color: C.text }}>New Project</p>
          <form onSubmit={create} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Project name" required
              className="field"
              style={{ flex: '1 1 180px', padding: '10px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, minWidth: 0, fontFamily: 'inherit' }} />
            <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Short description (optional)"
              className="field"
              style={{ flex: '2 1 240px', padding: '10px 13px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, minWidth: 0, fontFamily: 'inherit' }} />
            <button className="btn btn-primary"
              style={{ padding: '10px 24px', borderRadius: C.radius, fontSize: 14, fontWeight: 700, flexShrink: 0 }}>
              + Create
            </button>
          </form>
          {createError && <p className="error-msg" style={{ margin: '10px 0 0', fontSize: 13, color: C.danger, display: 'flex', alignItems: 'center', gap: 6 }}><span>⚠</span>{createError}</p>}
        </div>

        {/* Loading skeletons */}
        {loading && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 16 }}>
            {[1,2,3].map(i => (
              <div key={i} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: C.radius, padding: 20, boxShadow: C.shadow }}>
                <div className="skeleton" style={{ height: 44, width: 44, borderRadius: 10, marginBottom: 12 }} />
                <div className="skeleton" style={{ height: 16, width: '60%', marginBottom: 8 }} />
                <div className="skeleton" style={{ height: 13, width: '80%', marginBottom: 16 }} />
                <div className="skeleton" style={{ height: 36, width: '100%', borderRadius: C.radius }} />
              </div>
            ))}
          </div>
        )}

        {/* Projects grid */}
        {!loading && projects.length === 0 && (
          <div className="anim-bounce-in" style={{ textAlign: 'center', padding: '80px 0', color: C.muted }}>
            <div style={{ fontSize: 48, marginBottom: 16, filter: 'grayscale(0.3)' }}>📋</div>
            <p style={{ fontSize: 17, margin: '0 0 6px', fontWeight: 700, color: C.text }}>No projects yet</p>
            <p style={{ fontSize: 14, margin: 0 }}>Create your first project using the form above</p>
          </div>
        )}

        {!loading && projects.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 16 }}>
            {projects.map((p, idx) => {
              const color = avatarColor(p.name);
              const rc = ROLE_COLORS[p.role] || ROLE_COLORS.member;
              const delayClass = `d${Math.min(idx + 1, 6)}`;
              return (
                <div key={p.id} className={`card anim-slide-up ${delayClass}`}
                  style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: C.radius, padding: 20, boxShadow: C.shadow, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ width: 46, height: 46, borderRadius: 12, background: color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 800, flexShrink: 0, boxShadow: `0 4px 12px ${color}55` }}>
                      {p.name[0].toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.text }}>{p.name}</h3>
                        <span className="role-badge" style={{ padding: '2px 9px', borderRadius: 20, fontSize: 11, fontWeight: 700, background: rc.bg, color: rc.color, flexShrink: 0 }}>
                          {p.role}
                        </span>
                      </div>
                      <p style={{ margin: 0, color: C.muted, fontSize: 13, lineHeight: 1.4 }}>{p.description || 'No description'}</p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn" onClick={() => navigate(`/project/${p.id}`)}
                      style={{ flex: 1, padding: '9px 0', background: C.primaryLight, color: C.primaryDark, border: 'none', borderRadius: C.radius, fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'background 0.15s, box-shadow 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#c7d2fe'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = C.primaryLight; }}>
                      Open Board →
                    </button>
                    <button className="btn" onClick={() => navigate(`/project/${p.id}/analytics`)} title="Analytics"
                      style={{ padding: '9px 14px', background: C.bg, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 15, cursor: 'pointer' }}>
                      📊
                    </button>
                    <button className="btn" onClick={() => openMembers(p.id)} title="Manage members"
                      style={{ padding: '9px 14px', background: C.bg, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 15, cursor: 'pointer' }}>
                      👥
                    </button>
                    {p.role === 'owner' && (
                      <button className="btn btn-danger" onClick={() => deleteProject(p.id)} title="Delete project"
                        style={{ padding: '9px 14px', background: C.bg, border: `1px solid ${C.border}`, borderRadius: C.radius, fontSize: 15, cursor: 'pointer', color: '#cbd5e1' }}>
                        🗑
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Member management modal */}
      {managingId && managingProject && (
        <div className="modal-backdrop" onClick={() => setManagingId(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: 20 }}>
          <div className="modal-content" onClick={e => e.stopPropagation()}
            style={{ background: C.surface, borderRadius: 14, width: '100%', maxWidth: 520, maxHeight: '86vh', overflowY: 'auto', boxShadow: C.shadowLg }}>
            <div style={{ padding: '22px 24px', borderBottom: `1px solid ${C.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text }}>Team Members</h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: C.muted }}>{managingProject.name}</p>
              </div>
              <button onClick={() => setManagingId(null)}
                style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: C.muted, lineHeight: 1, padding: 4, transition: 'color 0.15s ease' }}
                onMouseEnter={e => e.currentTarget.style.color = C.text}
                onMouseLeave={e => e.currentTarget.style.color = C.muted}>×</button>
            </div>

            <div style={{ padding: '20px 24px' }}>
              {['owner', 'admin'].includes(managingProject.role) && (
                <div style={{ marginBottom: 24, padding: '16px 18px', background: C.bg, borderRadius: C.radius, border: `1px solid ${C.border}` }}>
                  <p style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: C.text }}>Invite Member</p>
                  <form onSubmit={invite} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', flex: '1 1 140px', minWidth: 0 }}>
                      <span style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: C.muted, fontSize: 13, pointerEvents: 'none', fontWeight: 500 }}>@</span>
                      <input value={inviteUsername} onChange={e => setInviteUsername(e.target.value)}
                        placeholder="username" required className="field"
                        style={{ width: '100%', paddingLeft: 26, paddingRight: 10, paddingTop: 9, paddingBottom: 9, border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.surface, boxSizing: 'border-box', fontFamily: 'inherit' }} />
                    </div>
                    <select value={inviteRole} onChange={e => setInviteRole(e.target.value)} className="field"
                      style={{ padding: '9px 10px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 13, background: C.surface, color: C.text, cursor: 'pointer', flexShrink: 0 }}>
                      {['member', 'developer', 'tester', 'admin'].map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button className="btn btn-primary" style={{ padding: '9px 16px', borderRadius: C.radius, fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                      Invite
                    </button>
                  </form>
                  {inviteError && <p className="error-msg" style={{ margin: '8px 0 0', fontSize: 12, color: C.danger }}>{inviteError}</p>}
                </div>
              )}

              <p style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: C.text }}>
                {members.length} {members.length === 1 ? 'Member' : 'Members'}
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {members.map((m, idx) => {
                  const rc = ROLE_COLORS[m.role] || ROLE_COLORS.member;
                  const color = avatarColor(m.name);
                  const canManage = ['owner', 'admin'].includes(managingProject.role);
                  return (
                    <div key={m.id} className={`member-row anim-slide-up d${Math.min(idx + 1, 6)}`}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: C.bg, borderRadius: C.radius, border: `1px solid ${C.border}` }}>
                      <div style={{ width: 36, height: 36, borderRadius: '50%', background: color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0, boxShadow: `0 2px 6px ${color}55` }}>
                        {m.name[0].toUpperCase()}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: C.text }}>{m.name}</p>
                        <p style={{ margin: 0, fontSize: 12, color: C.muted }}>@{m.username || '—'}</p>
                      </div>
                      {canManage && m.role !== 'owner' ? (
                        <select value={m.role} onChange={e => changeRole(m.id, e.target.value)} className="field"
                          style={{ padding: '4px 8px', border: `1.5px solid ${C.border}`, borderRadius: 6, fontSize: 12, background: rc.bg, color: rc.color, cursor: 'pointer', fontWeight: 700 }}>
                          {['member', 'developer', 'tester', 'admin'].map(r => <option key={r} value={r}>{r}</option>)}
                        </select>
                      ) : (
                        <span className="role-badge" style={{ padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, background: rc.bg, color: rc.color, whiteSpace: 'nowrap' }}>
                          {m.role}
                        </span>
                      )}
                      {canManage && m.role !== 'owner' && (
                        <button className="btn" onClick={() => removeMember(m.id)} title="Remove member"
                          style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 18, padding: '0 2px', lineHeight: 1 }}
                          onMouseEnter={e => e.currentTarget.style.color = C.danger}
                          onMouseLeave={e => e.currentTarget.style.color = '#cbd5e1'}>×</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
