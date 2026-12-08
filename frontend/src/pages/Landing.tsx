import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const C = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', radius: '10px',
};

const MOCK_COLS = [
  {
    label: 'To Do', dot: '#94a3b8',
    tasks: [
      { title: 'Design system audit', priority: 'high', tag: 'Design', av: 'A', subtasks: '2/4' },
      { title: 'API documentation', priority: 'medium', tag: 'Dev', av: 'B', subtasks: '' },
      { title: 'User research', priority: 'low', tag: 'Research', av: 'C', subtasks: '0/3' },
    ],
  },
  {
    label: 'In Progress', dot: '#f59e0b', wipLimit: 3,
    tasks: [
      { title: 'Auth flow implementation', priority: 'high', tag: 'Dev', av: 'D', subtasks: '3/5', blocked: true },
      { title: 'Mobile responsive fixes', priority: 'medium', tag: 'Design', av: 'A', subtasks: '' },
    ],
  },
  {
    label: 'Done', dot: '#22c55e',
    tasks: [
      { title: 'CI/CD pipeline setup', priority: 'high', tag: 'DevOps', av: 'B', subtasks: '5/5' },
      { title: 'Database schema', priority: 'medium', tag: 'Dev', av: 'D', subtasks: '' },
    ],
  },
];

const P_STYLE: Record<string, { bg: string; color: string }> = {
  high:   { bg: '#fee2e2', color: '#dc2626' },
  medium: { bg: '#fef3c7', color: '#d97706' },
  low:    { bg: '#dcfce7', color: '#16a34a' },
};
const AV_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b'];

const FEATURES = [
  { icon: '⚡', title: 'Real-time sync', desc: 'Every drag, comment, and update syncs instantly across your whole team. No refreshing.', accent: '#6366f1', bg: '#e0e7ff' },
  { icon: '🎯', title: 'WIP limits & Kanban flow', desc: 'Set work-in-progress limits per column. Visual warnings keep your team focused and flowing.', accent: '#8b5cf6', bg: '#ede9fe' },
  { icon: '🔍', title: 'Instant filtering & search', desc: 'Filter by assignee, label, priority, or search — all client-side, zero latency.', accent: '#10b981', bg: '#d1fae5' },
  { icon: '⌨️', title: 'Keyboard shortcuts', desc: 'Navigate cards with arrow keys, N to create, E to edit, B to block. Power users rejoice.', accent: '#06b6d4', bg: '#cffafe' },
  { icon: '✅', title: 'Subtasks & checklists', desc: 'Break tasks into subtasks with progress bars visible right on the card — no click needed.', accent: '#f59e0b', bg: '#fef3c7' },
  { icon: '🚫', title: 'Blocked status & dependencies', desc: 'One-click "Mark as Blocked" with reason. Red outline makes blockers impossible to miss.', accent: '#ef4444', bg: '#fee2e2' },
  { icon: '👥', title: 'Role-based access control', desc: 'Owners and admins move any task. Members can only move their own. Full team governance.', accent: '#8b5cf6', bg: '#ede9fe' },
  { icon: '📊', title: 'Card aging & auto-archive', desc: 'Stale cards fade visually. Done cards auto-hide after configurable days. Board stays clean.', accent: '#64748b', bg: '#f1f5f9' },
];

const STEPS = [
  { n: '1', title: 'Create a project', desc: 'Name it, describe it, done. Your board is ready in seconds.' },
  { n: '2', title: 'Invite your team', desc: 'Add teammates by username and assign roles to keep things organized.' },
  { n: '3', title: 'Ship together', desc: 'Create tasks, drag them across the board, and hit every deadline.' },
];

function KanbanMockup() {
  return (
    <div style={{
      display: 'flex', gap: 8, padding: 14, background: '#f1f5f9',
      borderRadius: 14, border: '1px solid #e2e8f0',
      boxShadow: '0 24px 64px rgba(0,0,0,0.18), 0 8px 24px rgba(0,0,0,0.1)',
    }}>
      {MOCK_COLS.map(col => (
        <div key={col.label} style={{ flex: 1, background: '#f8fafc', borderRadius: 10, padding: 10, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 9 }}>
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: col.dot, flexShrink: 0 }} />
            <span style={{ fontSize: 9, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.5px', whiteSpace: 'nowrap' }}>{col.label}</span>
            <span style={{ marginLeft: 'auto', fontSize: 9, fontWeight: 700, color: '#94a3b8', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 20, padding: '0 5px', flexShrink: 0 }}>
              {col.tasks.length}{(col as any).wipLimit ? ` / ${(col as any).wipLimit}` : ''}
            </span>
          </div>
          {col.tasks.map((task, i) => {
            const p = P_STYLE[task.priority];
            const avColor = AV_COLORS[task.title.charCodeAt(0) % AV_COLORS.length];
            return (
              <div key={i} style={{
                background: (task as any).blocked ? '#fef2f2' : '#fff', borderRadius: 7, padding: '8px 9px', marginBottom: 6,
                border: (task as any).blocked ? '1px solid #fca5a5' : '1px solid #e2e8f0',
                borderLeft: `2.5px solid ${(task as any).blocked ? '#ef4444' : p.color}`,
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
              }}>
                {(task as any).blocked && (
                  <span style={{ fontSize: 7, fontWeight: 700, color: '#fff', background: '#ef4444', padding: '0 4px', borderRadius: 2, display: 'inline-block', marginBottom: 3 }}>BLOCKED</span>
                )}
                <p style={{ margin: '0 0 6px', fontSize: 10, fontWeight: 600, color: '#1e293b', lineHeight: 1.3 }}>{task.title}</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 3, background: p.bg, color: p.color, flexShrink: 0 }}>{task.priority}</span>
                  <span style={{ fontSize: 8, color: '#94a3b8', background: '#f1f5f9', padding: '1px 5px', borderRadius: 3, flexShrink: 0 }}>{task.tag}</span>
                  {task.subtasks && (
                    <span style={{ fontSize: 8, color: task.subtasks.startsWith(task.subtasks.split('/')[1]) ? '#22c55e' : '#6366f1', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 2 }}>
                      <span style={{ display: 'inline-block', width: 16, height: 3, background: '#e2e8f0', borderRadius: 1.5, overflow: 'hidden' }}>
                        <span style={{ display: 'block', height: '100%', width: `${(parseInt(task.subtasks) / parseInt(task.subtasks.split('/')[1])) * 100}%`, background: '#6366f1', borderRadius: 1.5 }} />
                      </span>
                      {task.subtasks}
                    </span>
                  )}
                  <div style={{ marginLeft: 'auto', width: 16, height: 16, borderRadius: '50%', background: avColor, color: '#fff', fontSize: 7, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{task.av}</div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function Landing() {
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (localStorage.getItem('token')) { navigate('/app'); return; }
    function onScroll() { setScrolled(window.scrollY > 30); }
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", color: C.text }}>

      {/* Navbar */}
      <nav style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200,
        background: scrolled ? 'rgba(255,255,255,0.88)' : 'transparent',
        backdropFilter: scrolled ? 'blur(16px)' : 'none',
        borderBottom: scrolled ? `1px solid ${C.border}` : 'none',
        padding: '0 48px', height: 64,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        transition: 'all 0.3s ease',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 22, filter: 'drop-shadow(0 2px 6px rgba(99,102,241,0.4))' }}>⚡</span>
          <span style={{ fontWeight: 800, fontSize: 19, color: scrolled ? C.primary : '#fff', letterSpacing: '-0.4px', transition: 'color 0.3s ease' }}>TaskFlow</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={() => navigate('/login')} className="btn"
            style={{ padding: '8px 18px', background: scrolled ? 'transparent' : 'rgba(255,255,255,0.12)', color: scrolled ? C.muted : '#fff', border: `1px solid ${scrolled ? C.border : 'rgba(255,255,255,0.3)'}`, borderRadius: C.radius, fontSize: 14, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s ease' }}>
            Sign in
          </button>
          <button onClick={() => navigate('/register')} className="btn btn-primary"
            style={{ padding: '8px 20px', borderRadius: C.radius, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
            Get started free →
          </button>
        </div>
      </nav>

      {/* Hero */}
      <section className="gradient-hero" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', padding: '100px 48px 80px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '8%', right: '3%', width: 420, height: 420, borderRadius: '50%', background: 'rgba(255,255,255,0.05)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: '5%', left: '1%', width: 280, height: 280, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }} />

        <div style={{ maxWidth: 1200, margin: '0 auto', width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 72, alignItems: 'center' }}>
          <div>
            <div className="anim-slide-up" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.22)', borderRadius: 20, padding: '5px 14px', marginBottom: 24, backdropFilter: 'blur(8px)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 8px #4ade80', display: 'inline-block' }} />
              <span style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13, fontWeight: 600 }}>Free forever · No credit card needed</span>
            </div>

            <h1 className="anim-slide-up d1" style={{ fontSize: 58, fontWeight: 800, lineHeight: 1.08, color: '#fff', margin: '0 0 22px', letterSpacing: '-1.8px' }}>
              The kanban board<br />
              <span style={{ background: 'linear-gradient(135deg, #fbbf24 0%, #f9a8d4 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>your team</span>
              <br />will actually use.
            </h1>

            <p className="anim-slide-up d2" style={{ fontSize: 18, color: 'rgba(255,255,255,0.8)', lineHeight: 1.72, margin: '0 0 38px', maxWidth: 440 }}>
              WIP limits, keyboard shortcuts, subtasks, blockers, role-based access, and real-time collaboration — in one clean board.
            </p>

            <div className="anim-slide-up d3" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 36 }}>
              <button onClick={() => navigate('/register')} className="btn"
                style={{ padding: '14px 34px', background: '#fff', color: C.primary, border: 'none', borderRadius: C.radius, fontSize: 15, fontWeight: 800, cursor: 'pointer', boxShadow: '0 6px 24px rgba(0,0,0,0.18)', letterSpacing: '-0.2px' }}>
                Start for free →
              </button>
              <button onClick={() => navigate('/login')} className="btn"
                style={{ padding: '14px 28px', background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.28)', borderRadius: C.radius, fontSize: 15, fontWeight: 600, cursor: 'pointer', backdropFilter: 'blur(8px)' }}>
                Sign in
              </button>
            </div>

            <div className="anim-slide-up d4" style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              {['WIP limits', 'Keyboard shortcuts', 'Subtasks', 'Real-time sync'].map(t => (
                <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: 500 }}>
                  <span style={{ color: '#86efac' }}>✓</span> {t}
                </div>
              ))}
            </div>
          </div>

          {/* Right — kanban mockup */}
          <div className="anim-slide-right d1" style={{ position: 'relative' }}>
            <div style={{ transform: 'perspective(1200px) rotateY(-6deg) rotateX(3deg)' }}>
              <KanbanMockup />
            </div>

            {/* Floating badge: blocked */}
            <div className="float-a" style={{ position: 'absolute', top: -18, right: -20, background: '#fff', borderRadius: 12, padding: '10px 14px', boxShadow: '0 10px 32px rgba(0,0,0,0.14)', display: 'flex', alignItems: 'center', gap: 10, minWidth: 180 }}>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg,#ef4444,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0 }}>🚫</div>
              <div>
                <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: C.text }}>Task blocked</p>
                <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Waiting on API key</p>
              </div>
            </div>

            {/* Floating badge: live update */}
            <div className="float-c" style={{ position: 'absolute', bottom: -18, left: -20, background: '#fff', borderRadius: 12, padding: '10px 14px', boxShadow: '0 10px 32px rgba(0,0,0,0.14)', display: 'flex', alignItems: 'center', gap: 10, minWidth: 210 }}>
              <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'linear-gradient(135deg,#10b981,#059669)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>S</div>
              <p style={{ margin: 0, fontSize: 11, fontWeight: 600, color: C.text }}>Sarah moved to <span style={{ color: '#16a34a', fontWeight: 800 }}>Done ✓</span></p>
            </div>

            {/* Live dot */}
            <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(0,0,0,0.5)', borderRadius: 20, padding: '4px 10px', backdropFilter: 'blur(8px)' }}>
              <span className="dot-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: '#4ade80', display: 'inline-block' }} />
              <span style={{ color: '#fff', fontSize: 10, fontWeight: 600 }}>3 members online</span>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section style={{ padding: '100px 48px', background: '#fff' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto' }}>
          <div className="anim-slide-up" style={{ textAlign: 'center', marginBottom: 60 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: C.primary, background: C.primaryLight, padding: '5px 14px', borderRadius: 20, letterSpacing: '1px', textTransform: 'uppercase' }}>Features</span>
            <h2 style={{ fontSize: 42, fontWeight: 800, margin: '18px 0 14px', letterSpacing: '-1px', color: C.text }}>Everything your team needs</h2>
            <p style={{ fontSize: 17, color: C.muted, margin: 0, maxWidth: 480, marginLeft: 'auto', marginRight: 'auto', lineHeight: 1.65 }}>
              No bloat. No endless settings. Just the tools that actually help you ship.
            </p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 20 }}>
            {FEATURES.map((f, i) => (
              <div key={f.title} className={`card anim-slide-up d${Math.min(i + 1, 6)}`}
                style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 16, padding: '26px 24px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                <div style={{ width: 48, height: 48, borderRadius: 14, background: f.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, marginBottom: 18 }}>
                  {f.icon}
                </div>
                <h3 style={{ margin: '0 0 9px', fontSize: 16, fontWeight: 800, color: C.text, letterSpacing: '-0.2px' }}>{f.title}</h3>
                <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.65 }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section style={{ padding: '100px 48px', background: C.bg }}>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <div className="anim-slide-up" style={{ textAlign: 'center', marginBottom: 64 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: '#8b5cf6', background: '#ede9fe', padding: '5px 14px', borderRadius: 20, letterSpacing: '1px', textTransform: 'uppercase' }}>How it works</span>
            <h2 style={{ fontSize: 42, fontWeight: 800, margin: '18px 0 14px', letterSpacing: '-1px', color: C.text }}>Up and running in minutes</h2>
            <p style={{ fontSize: 17, color: C.muted, margin: 0, lineHeight: 1.65 }}>Three steps. No onboarding call required.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 32, position: 'relative' }}>
            <div style={{ position: 'absolute', top: 32, left: 'calc(16% + 32px)', right: 'calc(16% + 32px)', height: 2, background: 'linear-gradient(90deg, #6366f1, #a78bfa, #6366f1)', borderRadius: 1, zIndex: 0 }} />
            {STEPS.map((s, i) => (
              <div key={s.n} className={`anim-slide-up d${i + 1}`} style={{ textAlign: 'center', position: 'relative', zIndex: 1 }}>
                <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, fontWeight: 800, margin: '0 auto 22px', boxShadow: '0 8px 24px rgba(99,102,241,0.4)' }}>
                  {s.n}
                </div>
                <h3 style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 800, color: C.text, letterSpacing: '-0.2px' }}>{s.title}</h3>
                <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.65 }}>{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Keyboard shortcuts section */}
      <section style={{ padding: '80px 48px', background: '#fff' }}>
        <div style={{ maxWidth: 800, margin: '0 auto', textAlign: 'center' }}>
          <div className="anim-slide-up">
            <span style={{ fontSize: 12, fontWeight: 800, color: '#06b6d4', background: '#cffafe', padding: '5px 14px', borderRadius: 20, letterSpacing: '1px', textTransform: 'uppercase' }}>Power user</span>
            <h2 style={{ fontSize: 36, fontWeight: 800, margin: '18px 0 14px', letterSpacing: '-0.8px', color: C.text }}>Built for keyboard-first teams</h2>
            <p style={{ fontSize: 16, color: C.muted, margin: '0 auto 40px', maxWidth: 440, lineHeight: 1.65 }}>Navigate, create, and manage without leaving the keyboard.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 14, maxWidth: 600, margin: '0 auto' }}>
            {[
              { key: 'N', desc: 'New task' },
              { key: 'F', desc: 'Search / filter' },
              { key: '↑↓', desc: 'Navigate cards' },
              { key: '←→', desc: 'Move between columns' },
              { key: 'Enter', desc: 'Open card' },
              { key: 'B', desc: 'Toggle blocked' },
            ].map(s => (
              <div key={s.key} className="anim-slide-up" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: C.bg, borderRadius: 10, border: `1px solid ${C.border}` }}>
                <kbd style={{ padding: '4px 10px', borderRadius: 6, background: C.surface, border: `1px solid ${C.border}`, fontSize: 13, fontWeight: 700, color: C.text, fontFamily: 'monospace', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}>{s.key}</kbd>
                <span style={{ fontSize: 13, color: C.muted }}>{s.desc}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA banner */}
      <section className="gradient-hero" style={{ padding: '90px 48px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-40%', left: '25%', width: 500, height: 500, borderRadius: '50%', background: 'rgba(255,255,255,0.05)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: '-30%', right: '10%', width: 350, height: 350, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }} />
        <div className="anim-slide-up" style={{ position: 'relative', zIndex: 1 }}>
          <h2 style={{ fontSize: 48, fontWeight: 800, color: '#fff', margin: '0 0 16px', letterSpacing: '-1.2px' }}>
            Ready to ship faster?
          </h2>
          <p style={{ fontSize: 18, color: 'rgba(255,255,255,0.8)', margin: '0 0 40px', lineHeight: 1.65 }}>
            Free forever. No credit card. Set up in 2 minutes.
          </p>
          <button onClick={() => navigate('/register')} className="btn"
            style={{ padding: '16px 44px', background: '#fff', color: C.primary, border: 'none', borderRadius: C.radius, fontSize: 16, fontWeight: 800, cursor: 'pointer', boxShadow: '0 8px 28px rgba(0,0,0,0.18)', letterSpacing: '-0.3px' }}>
            Create your free account →
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer style={{ background: '#0f172a', padding: '32px 48px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 18 }}>⚡</span>
          <span style={{ fontWeight: 800, fontSize: 16, color: '#fff', letterSpacing: '-0.3px' }}>TaskFlow</span>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>Built for teams who actually ship.</p>
        <div style={{ display: 'flex', gap: 20 }}>
          {[['Sign in', '/login'], ['Get started', '/register']].map(([label, path]) => (
            <button key={label} onClick={() => navigate(path)}
              style={{ background: 'none', border: 'none', color: '#64748b', fontSize: 13, cursor: 'pointer', padding: 0, fontFamily: 'inherit', transition: 'color 0.15s ease' }}
              onMouseEnter={e => e.currentTarget.style.color = '#94a3b8'}
              onMouseLeave={e => e.currentTarget.style.color = '#64748b'}>
              {label}
            </button>
          ))}
        </div>
      </footer>

    </div>
  );
}
