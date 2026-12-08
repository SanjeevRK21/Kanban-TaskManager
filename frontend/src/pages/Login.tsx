import { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

const API = `${(import.meta.env.VITE_API_URL as string) || ''}/api`;

const C = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', danger: '#ef4444', dangerLight: '#fee2e2',
  radius: '10px',
  shadow: '0 1px 3px rgba(0,0,0,0.08)',
  shadowLg: '0 20px 60px rgba(0,0,0,0.12), 0 8px 24px rgba(0,0,0,0.08)',
};

const FEATURES = ['Kanban boards with drag & drop', 'Real-time team collaboration', 'Role-based project access'];

const FLOAT_CARDS = [
  { top: '12%', left: '8%', cls: 'float-a', w: 180, label: 'Design sprint', tag: 'in progress', tagColor: '#fef3c7', tagText: '#92400e', dot: '#f59e0b' },
  { top: '45%', left: '62%', cls: 'float-b', w: 160, label: 'API integration', tag: 'done', tagColor: '#dcfce7', tagText: '#166534', dot: '#22c55e' },
  { top: '72%', left: '5%', cls: 'float-c', w: 150, label: 'User testing', tag: 'todo', tagColor: '#f1f5f9', tagText: '#475569', dot: '#94a3b8' },
];

export default function Login() {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const { data } = await axios.post(`${API}/auth/login`, form);
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      navigate('/app');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Login failed');
      setShakeKey(k => k + 1);
    } finally { setLoading(false); }
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh', fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Hero */}
      <div className="gradient-hero" style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 48, minWidth: 0, overflow: 'hidden' }}>
        {/* Floating task cards */}
        {FLOAT_CARDS.map((fc, i) => (
          <div key={i} className={fc.cls} style={{ position: 'absolute', top: fc.top, left: fc.left, width: fc.w, background: 'rgba(255,255,255,0.14)', backdropFilter: 'blur(12px)', borderRadius: 12, padding: '12px 14px', border: '1px solid rgba(255,255,255,0.25)', boxShadow: '0 8px 32px rgba(0,0,0,0.12)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: fc.dot }} />
              <p style={{ margin: 0, fontSize: 11, color: 'rgba(255,255,255,0.9)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fc.label}</p>
            </div>
            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 20, background: fc.tagColor, color: fc.tagText }}>{fc.tag}</span>
          </div>
        ))}

        {/* Background blobs */}
        <div style={{ position: 'absolute', top: '-20%', right: '-10%', width: 400, height: 400, borderRadius: '50%', background: 'rgba(255,255,255,0.06)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: '-15%', left: '-8%', width: 300, height: 300, borderRadius: '50%', background: 'rgba(255,255,255,0.06)', pointerEvents: 'none' }} />

        <div className="anim-slide-up" style={{ color: '#fff', maxWidth: 380, textAlign: 'center', position: 'relative', zIndex: 1 }}>
          <div style={{ fontSize: 54, marginBottom: 14, filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.2))' }}>⚡</div>
          <h1 style={{ fontSize: 42, fontWeight: 800, margin: '0 0 12px', letterSpacing: '-0.8px', textShadow: '0 2px 12px rgba(0,0,0,0.15)' }}>TaskFlow</h1>
          <p style={{ fontSize: 17, opacity: 0.9, margin: '0 0 40px', lineHeight: 1.65 }}>
            Ship faster. Stay organized.<br />Collaborate without the chaos.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 13, alignItems: 'flex-start', textAlign: 'left' }}>
            {FEATURES.map((f, i) => (
              <div key={f} className={`anim-slide-up d${i + 2}`} style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'rgba(255,255,255,0.93)', fontSize: 14 }}>
                <span style={{ width: 24, height: 24, background: 'rgba(255,255,255,0.22)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 11, fontWeight: 700, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>✓</span>
                {f}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="anim-slide-right" style={{ width: 500, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 56px', background: C.surface, boxShadow: C.shadowLg }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
          <div className="anim-slide-up" style={{ marginBottom: 36 }}>
            <h2 style={{ fontSize: 28, fontWeight: 800, color: C.text, margin: '0 0 6px', letterSpacing: '-0.4px' }}>Welcome back</h2>
            <p style={{ color: C.muted, margin: 0, fontSize: 14 }}>Sign in to your workspace</p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="anim-slide-up d1">
              <label style={{ display: 'block', marginBottom: 7, fontSize: 13, fontWeight: 600, color: C.text }}>Email address</label>
              <input type="email" required value={form.email} autoComplete="email"
                onChange={e => setForm({ ...form, email: e.target.value })}
                className="field"
                style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, fontFamily: 'inherit' }}
                placeholder="you@example.com" />
            </div>
            <div className="anim-slide-up d2">
              <label style={{ display: 'block', marginBottom: 7, fontSize: 13, fontWeight: 600, color: C.text }}>Password</label>
              <input type="password" required value={form.password} autoComplete="current-password"
                onChange={e => setForm({ ...form, password: e.target.value })}
                className="field"
                style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, fontFamily: 'inherit' }}
                placeholder="••••••••" />
            </div>

            {error && (
              <div key={shakeKey} className="anim-shake error-msg" style={{ padding: '11px 14px', background: C.dangerLight, border: `1px solid #fca5a5`, borderRadius: C.radius, fontSize: 13, color: C.danger, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 15 }}>⚠</span> {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn btn-primary anim-slide-up d3"
              style={{ padding: '12px 0', borderRadius: C.radius, fontSize: 14, fontWeight: 700, marginTop: 4, letterSpacing: '0.1px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              {loading ? <><span className="spinner" /> Signing in…</> : 'Sign in →'}
            </button>
          </form>

          <p className="anim-slide-up d4" style={{ textAlign: 'center', marginTop: 32, fontSize: 13, color: C.muted }}>
            No account?{' '}
            <a href="/register" style={{ color: C.primary, fontWeight: 700, textDecoration: 'none', transition: 'color 0.15s ease' }}>Create one free</a>
          </p>
        </div>
      </div>
    </div>
  );
}
