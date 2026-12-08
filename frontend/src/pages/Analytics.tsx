import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';

const C = {
  primary: '#6366f1', primaryDark: '#4f46e5', primaryLight: '#e0e7ff',
  bg: '#f8fafc', surface: '#ffffff', border: '#e2e8f0',
  text: '#0f172a', muted: '#64748b', danger: '#ef4444', dangerLight: '#fee2e2',
  success: '#22c55e', successLight: '#dcfce7',
  warning: '#f59e0b', warningLight: '#fef3c7',
  radius: '10px',
  shadow: '0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)',
  shadowMd: '0 4px 12px rgba(0,0,0,0.08)',
};

const api = axios.create({ baseURL: `${(import.meta.env.VITE_API_URL as string) || ''}/api` });
api.interceptors.request.use(c => { c.headers.Authorization = `Bearer ${localStorage.getItem('token')}`; return c; });

const AVATAR_COLORS = ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#06b6d4','#f97316'];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[Math.abs(h)];
}

function formatHours(h: number | null): string {
  if (h === null || h === undefined || isNaN(h)) return '—';
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 24) return `${h}h`;
  return `${(h / 24).toFixed(1)}d`;
}

// ─── Chart Components (pure SVG) ──────────────────────────

function StatCard({ label, value, sub, color, icon }: { label: string; value: string | number; sub?: string; color: string; icon: string }) {
  return (
    <div className="analytics-card" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 22px', boxShadow: C.shadow, display: 'flex', alignItems: 'flex-start', gap: 14 }}>
      <div style={{ width: 44, height: 44, borderRadius: 12, background: color + '18', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 }}>
        {icon}
      </div>
      <div>
        <p style={{ margin: 0, fontSize: 24, fontWeight: 800, color: C.text, letterSpacing: '-0.5px', lineHeight: 1.1 }}>{value}</p>
        <p style={{ margin: '4px 0 0', fontSize: 13, fontWeight: 600, color: C.muted }}>{label}</p>
        {sub && <p style={{ margin: '2px 0 0', fontSize: 11, color: color }}>{sub}</p>}
      </div>
    </div>
  );
}

function BarChart({ data, height = 180, barColor = C.primary }: { data: { label: string; value: number }[]; height?: number; barColor?: string }) {
  const max = Math.max(...data.map(d => d.value), 1);
  const barW = Math.min(32, Math.floor(300 / data.length));
  const w = data.length * (barW + 8) + 40;

  return (
    <svg viewBox={`0 0 ${w} ${height + 30}`} width="100%" height={height + 30} style={{ overflow: 'visible' }}>
      {data.map((d, i) => {
        const bh = (d.value / max) * height * 0.85;
        const x = 20 + i * (barW + 8);
        const y = height - bh;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={bh} rx={4} fill={barColor} opacity={0.85}>
              <title>{d.label}: {d.value}</title>
            </rect>
            <text x={x + barW / 2} y={y - 6} textAnchor="middle" fontSize={10} fontWeight={700} fill={C.text}>{d.value}</text>
            <text x={x + barW / 2} y={height + 16} textAnchor="middle" fontSize={9} fill={C.muted}>{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ segments, size = 140 }: { segments: { label: string; value: number; color: string }[]; size?: number }) {
  const total = segments.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <p style={{ color: C.muted, fontSize: 13 }}>No data</p>;
  const r = size / 2 - 12;
  const cx = size / 2;
  const cy = size / 2;
  let cumAngle = -Math.PI / 2;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {segments.filter(s => s.value > 0).map((s, i) => {
          const angle = (s.value / total) * 2 * Math.PI;
          const x1 = cx + r * Math.cos(cumAngle);
          const y1 = cy + r * Math.sin(cumAngle);
          cumAngle += angle;
          const x2 = cx + r * Math.cos(cumAngle);
          const y2 = cy + r * Math.sin(cumAngle);
          const large = angle > Math.PI ? 1 : 0;
          const path = segments.filter(s2 => s2.value > 0).length === 1
            ? `M ${cx},${cy - r} A ${r},${r} 0 1,1 ${cx - 0.01},${cy - r} Z`
            : `M ${cx},${cy} L ${x1},${y1} A ${r},${r} 0 ${large},1 ${x2},${y2} Z`;
          return <path key={i} d={path} fill={s.color} opacity={0.85}><title>{s.label}: {s.value}</title></path>;
        })}
        <circle cx={cx} cy={cy} r={r * 0.55} fill={C.surface} />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={20} fontWeight={800} fill={C.text}>{total}</text>
        <text x={cx} y={cy + 12} textAnchor="middle" fontSize={10} fill={C.muted}>total</text>
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {segments.filter(s => s.value > 0).map(s => (
          <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <div style={{ width: 10, height: 10, borderRadius: 3, background: s.color, flexShrink: 0 }} />
            <span style={{ color: C.text, fontWeight: 600 }}>{s.value}</span>
            <span style={{ color: C.muted }}>{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AreaChart({ data, keys, colors, height = 200 }: { data: { label: string; [k: string]: any }[]; keys: string[]; colors: string[]; height?: number }) {
  if (!data.length) return <p style={{ color: C.muted, fontSize: 13 }}>No data</p>;
  const max = Math.max(...data.map(d => keys.reduce((s, k) => s + (d[k] || 0), 0)), 1);
  const w = 600;
  const xStep = w / Math.max(data.length - 1, 1);

  return (
    <svg viewBox={`0 0 ${w} ${height + 24}`} width="100%" height={height + 24} preserveAspectRatio="none" style={{ overflow: 'visible' }}>
      {keys.map((key, ki) => {
        const points = data.map((d, i) => {
          const prevKeys = keys.slice(0, ki);
          const baseline = prevKeys.reduce((s, k) => s + (d[k] || 0), 0);
          const y = height - ((baseline + (d[key] || 0)) / max) * height * 0.9;
          return `${i * xStep},${y}`;
        });
        const basePoints = data.map((d, i) => {
          const prevKeys = keys.slice(0, ki);
          const baseline = prevKeys.reduce((s, k) => s + (d[k] || 0), 0);
          const y = height - (baseline / max) * height * 0.9;
          return `${i * xStep},${y}`;
        }).reverse();
        return (
          <polygon key={key} points={[...points, ...basePoints].join(' ')} fill={colors[ki]} opacity={0.5} />
        );
      })}
      {data.filter((_, i) => i % Math.max(1, Math.floor(data.length / 8)) === 0).map((d, i, arr) => {
        const origIdx = data.indexOf(d);
        return (
          <text key={i} x={origIdx * xStep} y={height + 16} textAnchor="middle" fontSize={9} fill={C.muted}>
            {d.label}
          </text>
        );
      })}
    </svg>
  );
}

function LineChart({ data, height = 180, lineColor = C.primary }: { data: { label: string; value: number }[]; height?: number; lineColor?: string }) {
  if (!data.length) return <p style={{ color: C.muted, fontSize: 13 }}>No data</p>;
  const max = Math.max(...data.map(d => d.value), 1);
  const min = Math.min(...data.map(d => d.value), 0);
  const range = max - min || 1;
  const w = 600;
  const xStep = w / Math.max(data.length - 1, 1);

  const points = data.map((d, i) => {
    const y = height - ((d.value - min) / range) * height * 0.85 - 8;
    return `${i * xStep},${y}`;
  }).join(' ');

  const areaPoints = `0,${height} ${points} ${(data.length - 1) * xStep},${height}`;

  return (
    <svg viewBox={`0 0 ${w} ${height + 24}`} width="100%" height={height + 24} preserveAspectRatio="none" style={{ overflow: 'visible' }}>
      <polygon points={areaPoints} fill={lineColor} opacity={0.08} />
      <polyline points={points} fill="none" stroke={lineColor} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {data.map((d, i) => {
        const y = height - ((d.value - min) / range) * height * 0.85 - 8;
        return (
          <g key={i}>
            <circle cx={i * xStep} cy={y} r={3} fill={lineColor}>
              <title>{d.label}: {d.value}</title>
            </circle>
          </g>
        );
      })}
      {data.filter((_, i) => i % Math.max(1, Math.floor(data.length / 8)) === 0).map((d, i) => {
        const origIdx = data.indexOf(d);
        return (
          <text key={i} x={origIdx * xStep} y={height + 16} textAnchor="middle" fontSize={9} fill={C.muted}>
            {d.label}
          </text>
        );
      })}
    </svg>
  );
}

function HeatmapChart({ data }: { data: { day_of_week: number; hour: number; count: number }[] }) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const max = Math.max(...data.map(d => d.count), 1);
  const grid: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  data.forEach(d => { grid[d.day_of_week][d.hour] = d.count; });
  const cellSize = 18;
  const gap = 2;

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={24 * (cellSize + gap) + 50} height={7 * (cellSize + gap) + 30} style={{ overflow: 'visible' }}>
        {/* Hour labels */}
        {[0, 3, 6, 9, 12, 15, 18, 21].map(h => (
          <text key={h} x={50 + h * (cellSize + gap) + cellSize / 2} y={12} textAnchor="middle" fontSize={9} fill={C.muted}>{h}h</text>
        ))}
        {/* Day labels + cells */}
        {grid.map((row, di) => (
          <g key={di}>
            <text x={0} y={22 + di * (cellSize + gap) + cellSize / 2 + 3} fontSize={10} fill={C.muted} fontWeight={500}>{days[di]}</text>
            {row.map((val, hi) => {
              const opacity = val > 0 ? 0.15 + (val / max) * 0.85 : 0.04;
              return (
                <rect key={hi} x={50 + hi * (cellSize + gap)} y={22 + di * (cellSize + gap)} width={cellSize} height={cellSize} rx={3}
                  fill={C.primary} opacity={opacity}>
                  <title>{days[di]} {hi}:00 — {val} actions</title>
                </rect>
              );
            })}
          </g>
        ))}
      </svg>
    </div>
  );
}

function HorizontalBar({ items, maxVal }: { items: { label: string; value: number; color: string }[]; maxVal?: number }) {
  const max = maxVal ?? Math.max(...items.map(i => i.value), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.map(item => (
        <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 80, fontSize: 12, fontWeight: 600, color: C.text, textAlign: 'right', flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
          <div style={{ flex: 1, height: 20, background: C.bg, borderRadius: 5, overflow: 'hidden', border: `1px solid ${C.border}` }}>
            <div style={{ height: '100%', width: `${(item.value / max) * 100}%`, background: item.color, borderRadius: 5, transition: 'width 0.5s ease', minWidth: item.value > 0 ? 4 : 0 }} />
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: C.text, width: 32, textAlign: 'right', flexShrink: 0 }}>{item.value}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────

export default function Analytics() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/analytics/project/${projectId}`)
      .then(r => { setData(r.data); setLoading(false); })
      .catch(err => { setError(err.response?.data?.error || 'Failed to load analytics'); setLoading(false); });
  }, [projectId]);

  const throughputData = useMemo(() => {
    if (!data?.throughput) return [];
    return data.throughput.map((t: any) => ({
      label: new Date(t.week_start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      value: parseInt(t.completed),
    }));
  }, [data]);

  const cumulativeFlowData = useMemo(() => {
    if (!data?.cumulativeFlow) return [];
    return data.cumulativeFlow.map((d: any) => ({
      label: new Date(d.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      done: parseInt(d.done) || 0,
      in_progress: parseInt(d.in_progress) || 0,
      todo: parseInt(d.todo) || 0,
    }));
  }, [data]);

  const burndownData = useMemo(() => {
    if (!data?.burndown) return [];
    return data.burndown.map((d: any) => ({
      label: new Date(d.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      value: parseInt(d.remaining),
    }));
  }, [data]);

  const statusSegments = useMemo(() => {
    if (!data?.overview) return [];
    return [
      { label: 'To Do', value: parseInt(data.overview.todo_count), color: '#94a3b8' },
      { label: 'In Progress', value: parseInt(data.overview.in_progress_count), color: '#f59e0b' },
      { label: 'Done', value: parseInt(data.overview.done_count), color: '#22c55e' },
    ];
  }, [data]);

  const prioritySegments = useMemo(() => {
    if (!data?.overview) return [];
    return [
      { label: 'High', value: parseInt(data.overview.high_priority), color: '#ef4444' },
      { label: 'Medium', value: parseInt(data.overview.medium_priority), color: '#f59e0b' },
      { label: 'Low', value: parseInt(data.overview.low_priority), color: '#22c55e' },
    ];
  }, [data]);

  const labelItems = useMemo(() => {
    if (!data?.labelDistribution) return [];
    return data.labelDistribution.map((l: any) => ({
      label: l.name,
      value: parseInt(l.task_count),
      color: l.color,
    }));
  }, [data]);

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif" }}>
        <nav style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: '0 24px', height: 58, display: 'flex', alignItems: 'center', boxShadow: '0 1px 0 #e2e8f0' }}>
          <span style={{ fontSize: 20 }}>⚡</span>
          <span style={{ fontWeight: 800, fontSize: 15, color: C.text, marginLeft: 10 }}>Analytics</span>
        </nav>
        <div style={{ padding: 40, textAlign: 'center' }}>
          <div className="spinner" style={{ borderColor: 'rgba(99,102,241,0.2)', borderTopColor: C.primary, width: 36, height: 36, margin: '60px auto' }} />
          <p style={{ color: C.muted, fontSize: 14 }}>Loading analytics…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif", display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 48, marginBottom: 12 }}>📊</p>
          <p style={{ fontSize: 16, fontWeight: 700, color: C.text, marginBottom: 6 }}>{error}</p>
          <button className="btn btn-primary" onClick={() => navigate(-1)} style={{ padding: '10px 24px', borderRadius: C.radius, fontSize: 14, fontWeight: 700 }}>Go back</button>
        </div>
      </div>
    );
  }

  const ov = data.overview;

  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Navbar */}
      <nav style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: '0 24px', height: 58, display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 1px 0 #e2e8f0, 0 2px 8px rgba(0,0,0,0.04)', position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20, filter: 'drop-shadow(0 2px 4px rgba(99,102,241,0.3))' }}>⚡</span>
          <a href={`/project/${projectId}`} className="nav-back" style={{ color: C.muted, fontSize: 13, textDecoration: 'none', fontWeight: 500 }}>← Board</a>
          <span style={{ color: C.border, fontSize: 18 }}>|</span>
          <span style={{ fontWeight: 800, fontSize: 15, color: C.text }}>📊 Analytics</span>
        </div>
        <button className="btn" onClick={() => navigate(`/project/${projectId}`)}
          style={{ padding: '6px 15px', background: C.primaryLight, color: C.primaryDark, border: 'none', borderRadius: C.radius, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
          Back to Board
        </button>
      </nav>

      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '28px 24px' }}>

        {/* ── Overview Stats ─────────────────────────── */}
        <div className="anim-slide-up" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16, marginBottom: 28 }}>
          <StatCard icon="📋" label="Total Tasks" value={ov.total_tasks} color={C.primary} />
          <StatCard icon="✅" label="Completed This Week" value={ov.completed_this_week} sub={`${ov.created_this_week} created`} color={C.success} />
          <StatCard icon="⏱" label="Avg Cycle Time" value={formatHours(data.cycleTime?.avg_hours)} sub={`Median: ${formatHours(data.cycleTime?.median_hours)}`} color={C.warning} />
          <StatCard icon="📈" label="Avg Lead Time" value={formatHours(data.leadTime?.avg_hours)} sub={`Median: ${formatHours(data.leadTime?.median_hours)}`} color={C.primary} />
          <StatCard icon="🚫" label="Blocked" value={ov.blocked_count} color={C.danger} />
          <StatCard icon="⚠" label="Overdue" value={ov.overdue_count} color={C.danger} />
        </div>

        {/* ── Row: Status + Priority ─────────────────── */}
        <div className="anim-slide-up d1" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 800, color: C.text }}>Tasks by Status</h3>
            <DonutChart segments={statusSegments} />
          </div>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 800, color: C.text }}>Tasks by Priority</h3>
            <DonutChart segments={prioritySegments} />
          </div>
        </div>

        {/* ── Throughput ─────────────────────────────── */}
        <div className="anim-slide-up d2" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow, marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800, color: C.text }}>Weekly Throughput</h3>
          <p style={{ margin: '0 0 16px', fontSize: 12, color: C.muted }}>Tasks completed per week (last 12 weeks)</p>
          {throughputData.length > 0
            ? <BarChart data={throughputData} barColor={C.success} />
            : <p style={{ color: C.muted, fontSize: 13 }}>No completed tasks yet</p>
          }
        </div>

        {/* ── Cumulative Flow + Burndown ──────────────── */}
        <div className="anim-slide-up d3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800, color: C.text }}>Cumulative Flow</h3>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: C.muted }}>Task count per status over last 30 days</p>
            <AreaChart
              data={cumulativeFlowData}
              keys={['done', 'in_progress', 'todo']}
              colors={['#22c55e', '#f59e0b', '#94a3b8']}
            />
          </div>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800, color: C.text }}>Burndown</h3>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: C.muted }}>Tasks remaining (not done) over last 30 days</p>
            <LineChart data={burndownData} lineColor={C.danger} />
          </div>
        </div>

        {/* ── Activity Heatmap ────────────────────────── */}
        <div className="anim-slide-up d4" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow, marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800, color: C.text }}>Activity Heatmap</h3>
          <p style={{ margin: '0 0 16px', fontSize: 12, color: C.muted }}>When your team is most active (last 30 days)</p>
          <HeatmapChart data={data.activityHeatmap?.map((d: any) => ({ ...d, day_of_week: parseInt(d.day_of_week), hour: parseInt(d.hour), count: parseInt(d.count) })) || []} />
        </div>

        {/* ── Label Distribution ──────────────────────── */}
        {labelItems.length > 0 && (
          <div className="anim-slide-up d5" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow, marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 800, color: C.text }}>Label Distribution</h3>
            <HorizontalBar items={labelItems} />
          </div>
        )}

        {/* ── Team Contributions ──────────────────────── */}
        <div className="anim-slide-up d5" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow, marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 800, color: C.text }}>Team Contributions</h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr>
                  {['Member', 'Role', 'Created', 'Done', 'In Progress', 'To Do', 'Comments', 'Subtasks Done', 'Avg Cycle'].map(h => (
                    <th key={h} style={{ padding: '10px 12px', textAlign: 'left', borderBottom: `2px solid ${C.border}`, fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.5px', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.memberStats?.map((m: any, i: number) => (
                  <tr key={m.id} className={`anim-slide-up d${Math.min(i + 1, 6)}`} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ padding: '12px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: avatarColor(m.name), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                        {m.name[0].toUpperCase()}
                      </div>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, color: C.text }}>{m.name}</p>
                        <p style={{ margin: 0, fontSize: 11, color: C.muted }}>@{m.username || '—'}</p>
                      </div>
                    </td>
                    <td style={{ padding: '12px 12px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: m.role === 'owner' ? '#fef3c7' : m.role === 'admin' ? '#ede9fe' : '#f1f5f9', color: m.role === 'owner' ? '#92400e' : m.role === 'admin' ? '#5b21b6' : '#475569' }}>{m.role}</span>
                    </td>
                    <td style={{ padding: '12px 12px', fontWeight: 600 }}>{m.tasks_created}</td>
                    <td style={{ padding: '12px 12px', fontWeight: 700, color: C.success }}>{m.tasks_completed}</td>
                    <td style={{ padding: '12px 12px', fontWeight: 600, color: C.warning }}>{m.tasks_in_progress}</td>
                    <td style={{ padding: '12px 12px', fontWeight: 600, color: C.muted }}>{m.tasks_todo}</td>
                    <td style={{ padding: '12px 12px' }}>{m.comments_posted}</td>
                    <td style={{ padding: '12px 12px' }}>{m.subtasks_completed}</td>
                    <td style={{ padding: '12px 12px', fontWeight: 600 }}>{formatHours(m.avg_cycle_time_hours ? parseFloat(m.avg_cycle_time_hours) : null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Blocked + Overdue Lists ────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
          {/* Blocked tasks */}
          <div className="anim-slide-up d6" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 14px', fontSize: 14, fontWeight: 800, color: C.text }}>
              🚫 Blocked Tasks ({data.blockerStats?.currently_blocked || 0})
            </h3>
            {data.blockedTasks?.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.blockedTasks.map((t: any) => (
                  <div key={t.id} style={{ padding: '10px 14px', background: C.dangerLight, borderRadius: 8, border: '1px solid #fca5a5', borderLeft: '3px solid #ef4444' }}>
                    <p style={{ margin: '0 0 3px', fontSize: 13, fontWeight: 600, color: C.text }}>{t.title}</p>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {t.blocked_reason && <span style={{ fontSize: 11, color: '#991b1b', fontStyle: 'italic' }}>{t.blocked_reason}</span>}
                      {t.assignee_name && <span style={{ fontSize: 11, color: C.muted }}>@{t.assignee_name}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: C.muted, fontSize: 13 }}>No blocked tasks</p>
            )}
          </div>

          {/* Overdue tasks */}
          <div className="anim-slide-up d6" style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '20px 24px', boxShadow: C.shadow }}>
            <h3 style={{ margin: '0 0 14px', fontSize: 14, fontWeight: 800, color: C.text }}>
              ⚠ Overdue Tasks ({ov.overdue_count})
            </h3>
            {data.overdueTasks?.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.overdueTasks.map((t: any) => (
                  <div key={t.id} style={{ padding: '10px 14px', background: C.warningLight, borderRadius: 8, border: '1px solid #fde68a', borderLeft: `3px solid ${parseInt(t.days_overdue) > 3 ? C.danger : C.warning}` }}>
                    <p style={{ margin: '0 0 3px', fontSize: 13, fontWeight: 600, color: C.text }}>{t.title}</p>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: parseInt(t.days_overdue) > 3 ? C.danger : '#92400e' }}>{t.days_overdue}d overdue</span>
                      <span style={{ fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 3, background: t.priority === 'high' ? '#fee2e2' : t.priority === 'medium' ? '#fef3c7' : '#dcfce7', color: t.priority === 'high' ? '#dc2626' : t.priority === 'medium' ? '#d97706' : '#16a34a' }}>{t.priority}</span>
                      {t.assignee_name && <span style={{ fontSize: 11, color: C.muted }}>@{t.assignee_name}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: C.muted, fontSize: 13 }}>No overdue tasks</p>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
