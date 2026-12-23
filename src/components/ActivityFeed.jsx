import React, { useMemo, useState } from 'react';
import Icon from './Icon.jsx';

const KIND_META = {
  system: { icon: 'terminal', tone: 'neutral', label: 'System' },
  fault: { icon: 'zap', tone: 'red', label: 'Injected fault' },
  pipeline: { icon: 'layers', tone: 'cyan', label: 'Pipeline' },
  mode: { icon: 'shield', tone: 'amber', label: 'Flight mode' },
  ai: { icon: 'brain', tone: 'violet', label: 'Random Forest' },
  propagate: { icon: 'layers', tone: 'amber', label: 'Propagation' },
  generate: { icon: 'wrench', tone: 'cyan', label: 'Candidates' },
  select: { icon: 'target', tone: 'violet', label: 'Selection' },
  implement: { icon: 'wrench', tone: 'green', label: 'Implemented' },
  verify: { icon: 'shield', tone: 'green', label: 'Verification' },
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'fault', label: 'Injected' },
  { id: 'ai', label: 'AI' },
  { id: 'candidates', label: 'Candidates', kinds: ['generate', 'select', 'implement'] },
  { id: 'verify', label: 'Verify', kinds: ['verify'] },
  { id: 'mode', label: 'Modes', kinds: ['mode', 'system', 'pipeline'] },
];

export default function ActivityFeed({ snapshot }) {
  const [filter, setFilter] = useState('all');
  const activity = snapshot.activity || [];

  const filtered = useMemo(() => {
    if (filter === 'all') return activity;
    const def = FILTERS.find((f) => f.id === filter);
    if (def?.kinds) return activity.filter((a) => def.kinds.includes(a.kind));
    return activity.filter((a) => a.kind === filter);
  }, [activity, filter]);

  const counts = useMemo(() => {
    const m = { all: activity.length };
    for (const a of activity) m[a.kind] = (m[a.kind] || 0) + 1;
    return m;
  }, [activity]);

  return (
    <div className="activity-panel">
      <div className="activity-toolbar">
        <div className="mini-tabs">
          {FILTERS.map((f) => {
            const count = f.kinds ? f.kinds.reduce((n, k) => n + (counts[k] || 0), 0) : counts[f.id] || 0;
            return (
              <button
                key={f.id}
                type="button"
                className={`mini-tab ${filter === f.id ? 'is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label} <span className="mini-tab__count">{count}</span>
              </button>
            );
          })}
        </div>
        <span className="mini-tab__note">Newest first · last {activity.length} controller events</span>
      </div>

      {filtered.length === 0 ? (
        <p className="muted-note" style={{ padding: '14px 4px' }}>
          No SENTINEL events in this filter yet. Inject a fault and let the clock advance.
        </p>
      ) : (
        <ol className="activity-list">
          {filtered.map((a) => {
            const meta = KIND_META[a.kind] || KIND_META.system;
            return (
              <li key={a.id} className={`activity-item activity-item--${meta.tone}`}>
                <span className="activity-item__icon">
                  <Icon name={meta.icon} size={13} />
                </span>
                <span className="activity-item__time">
                  <b>t{a.tick}</b>
                  <small>{a.simTime}</small>
                </span>
                <span className="activity-item__body">
                  <span className="activity-item__kind">{meta.label}</span>
                  <p>{a.text}</p>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
