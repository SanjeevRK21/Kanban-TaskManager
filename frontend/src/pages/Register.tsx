import { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

const API = `${(import.meta.env.VITE_API_URL as string) || ''}/api`;

const C = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', danger: '#ef4444', dangerLight: '#fee2e2',
  radius: '10px',
  shadowLg: '0 20px 60px rgba(0,0,0,0.12), 0 8px 24px rgba(0,0,0,0.08)',
};

const PERKS = ['Unlimited projects', 'Team roles: dev, tester, admin', 'Real-time updates', 'Activity history'];

export default function Register() {
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const { data } = await axios.post(`${API}/auth/register`, form);
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      navigate('/app');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Registration failed');
      setShakeKey(k => k + 1);
    } finally { setLoading(false); }
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh', fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Hero */}
      <div className="gradient-hero" style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 48, minWidth: 0, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-15%', right: '-10%', width: 380, height: 380, borderRadius: '50%', background: 'rgba(255,255,255,0.07)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: '-20%', left: '-5%', width: 320, height: 320, borderRadius: '50%', background: 'rgba(255,255,255,0.05)', pointerEvents: 'none' }} />

        <div className="anim-slide-up" style={{ color: '#fff', maxWidth: 380, textAlign: 'center', position: 'relative', zIndex: 1 }}>
          <div style={{ fontSize: 54, marginBottom: 14, filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.2))' }}>⚡</div>
          <h1 style={{ fontSize: 42, fontWeight: 800, margin: '0 0 12px', letterSpacing: '-0.8px', textShadow: '0 2px 12px rgba(0,0,0,0.15)' }}>TaskFlow</h1>
          <p style={{ fontSize: 17, opacity: 0.9, margin: '0 0 36px', lineHeight: 1.65 }}>
            Your team's command center<br />for getting things done.
          </p>
          <div style={{ padding: '20px 24px', background: 'rgba(255,255,255,0.13)', borderRadius: 14, textAlign: 'left', border: '1px solid rgba(255,255,255,0.2)', backdropFilter: 'blur(8px)' }}>
            <p style={{ margin: '0 0 12px', fontWeight: 700, fontSize: 11, opacity: 0.75, letterSpacing: '1px', textTransform: 'uppercase' }}>Included for free</p>
            {PERKS.map((f, i) => (
              <div key={f} className={`anim-slide-up d${i + 1}`} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: i < PERKS.length - 1 ? 10 : 0, fontSize: 14, opacity: 0.92 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>✓</span> {f}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="anim-slide-right" style={{ width: 500, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 56px', background: C.surface, boxShadow: C.shadowLg }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
          <div className="anim-slide-up" style={{ marginBottom: 32 }}>
            <h2 style={{ fontSize: 28, fontWeight: 800, color: C.text, margin: '0 0 6px', letterSpacing: '-0.4px' }}>Create your account</h2>
            <p style={{ color: C.muted, margin: 0, fontSize: 14 }}>Start collaborating in seconds</p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            {[
              { key: 'name', label: 'Full Name', type: 'text', placeholder: 'Jane Smith', cls: 'd1' },
              { key: 'email', label: 'Email address', type: 'email', placeholder: 'jane@example.com', cls: 'd2' },
            ].map(({ key, label, type, placeholder, cls }) => (
              <div key={key} className={`anim-slide-up ${cls}`}>
                <label style={{ display: 'block', marginBottom: 7, fontSize: 13, fontWeight: 600, color: C.text }}>{label}</label>
                <input type={type} required value={(form as any)[key]}
                  onChange={e => setForm({ ...form, [key]: e.target.value })}
                  className="field"
                  style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, fontFamily: 'inherit' }}
                  placeholder={placeholder} />
              </div>
            ))}

            <div className="anim-slide-up d3">
              <label style={{ display: 'block', marginBottom: 7, fontSize: 13, fontWeight: 600, color: C.text }}>Username</label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: C.muted, fontSize: 14, pointerEvents: 'none', fontWeight: 500 }}>@</span>
                <input type="text" required value={form.username}
                  onChange={e => setForm({ ...form, username: e.target.value })}
                  className="field"
                  style={{ width: '100%', padding: '11px 14px 11px 30px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, fontFamily: 'inherit' }}
                  placeholder="janesmith" />
              </div>
            </div>

            <div className="anim-slide-up d4">
              <label style={{ display: 'block', marginBottom: 7, fontSize: 13, fontWeight: 600, color: C.text }}>Password</label>
              <input type="password" required value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
                className="field"
                style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${C.border}`, borderRadius: C.radius, fontSize: 14, color: C.text, background: C.bg, fontFamily: 'inherit' }}
                placeholder="At least 8 characters" />
            </div>

            {error && (
              <div key={shakeKey} className="anim-shake error-msg" style={{ padding: '11px 14px', background: C.dangerLight, border: `1px solid #fca5a5`, borderRadius: C.radius, fontSize: 13, color: C.danger, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 15 }}>⚠</span> {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn btn-primary anim-slide-up d5"
              style={{ padding: '12px 0', borderRadius: C.radius, fontSize: 14, fontWeight: 700, marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              {loading ? <><span className="spinner" /> Creating account…</> : 'Create Account →'}
            </button>
          </form>

          <p className="anim-slide-up d6" style={{ textAlign: 'center', marginTop: 32, fontSize: 13, color: C.muted }}>
            Already have an account?{' '}
            <a href="/login" style={{ color: C.primary, fontWeight: 700, textDecoration: 'none' }}>Sign in</a>
          </p>
        </div>
      </div>
    </div>
  );
}
