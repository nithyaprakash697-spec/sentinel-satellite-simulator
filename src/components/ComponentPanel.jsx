import React, { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { HealthBar, StatusPill, componentHealthPct, statusLabel } from './ui.jsx';

const SUBSYSTEM_ORDER = ['EPS', 'ADCS', 'COMM', 'OBC', 'THERMAL', 'PROPULSION', 'PAYLOAD', 'STRUCTURE'];

export default function ComponentPanel({ components, subsystems, snapshot, selectedId, onSelect }) {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [filter, setFilter] = useState('all');

  const grouped = useMemo(() => {
    const map = new Map();
    for (const comp of components) {
      if (!map.has(comp.subsystem)) map.set(comp.subsystem, []);
      map.get(comp.subsystem).push(comp);
    }
    return SUBSYSTEM_ORDER.filter((s) => map.has(s)).map((id) => ({
      id,
      meta: subsystems?.[id] || { name: id, short: id, color: '#8aa0c8' },
      items: map.get(id),
    }));
  }, [components, subsystems]);

  const subStatus = snapshot.propagation?.subsystemStatus || {};
  const faultsByComp = useMemo(() => {
    const m = new Map();
    for (const f of snapshot.faults) {
      if (!m.has(f.componentId)) m.set(f.componentId, []);
      m.get(f.componentId).push(f);
    }
    return m;
  }, [snapshot.faults]);

  const toggle = (id) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const activeFaultCount = snapshot.faults.filter((f) => f.activeNow).length;

  return (
    <aside className="side-panel side-panel--left" aria-label="Subsystems and components">
      <div className="side-panel__head">
        <div>
          <p className="eyebrow">SPACECRAFT MODEL</p>
          <h2>Subsystems &amp; components</h2>
        </div>
        <span className="count-badge" title="Components in this mission's registry">
          {components.length}
        </span>
      </div>

      <div className="panel-toolbar">
        <div className="mini-tabs" role="tablist" aria-label="Filter components">
          <button type="button" className={`mini-tab ${filter === 'all' ? 'is-active' : ''}`} onClick={() => setFilter('all')}>
            All
          </button>
          <button
            type="button"
            className={`mini-tab ${filter === 'flagged' ? 'is-active' : ''}`}
            onClick={() => setFilter('flagged')}
          >
            Flagged {activeFaultCount > 0 ? `(${activeFaultCount})` : ''}
          </button>
        </div>
        <span className="panel-hint">
          <Icon name="mouse" size={12} /> pick a component to inspect
        </span>
      </div>

      <div className="component-scroll">
        {grouped.map((group) => {
          const isCollapsed = collapsed.has(group.id);
          const sStatus = subStatus[group.id] || 'normal';
          const items = group.items.filter((comp) => {
            if (filter !== 'flagged') return true;
            const st = snapshot.componentHealth[comp.id]?.status || 'normal';
            return st !== 'normal';
          });
          if (items.length === 0) return null;
          return (
            <section key={group.id} className={`subsystem-group subsystem-group--${group.id.toLowerCase()}`}>
              <button
                type="button"
                className="subsystem-head"
                onClick={() => toggle(group.id)}
                aria-expanded={!isCollapsed}
              >
                <span className="subsystem-head__swatch" style={{ background: group.meta.color }} />
                <span className="subsystem-head__name">
                  <strong>{group.meta.name}</strong>
                  <small>{group.items.length} component{group.items.length === 1 ? '' : 's'}</small>
                </span>
                <StatusPill status={sStatus} />
                <Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} size={14} />
              </button>

              {!isCollapsed && (
                <ul className="component-list">
                  {items.map((comp) => {
                    const info = snapshot.componentHealth[comp.id] || { status: 'normal' };
                    const compFaults = faultsByComp.get(comp.id) || [];
                    const active = compFaults.filter((f) => f.activeNow);
                    const pct = componentHealthPct(info, compFaults);
                    const selected = selectedId === comp.id;
                    return (
                      <li key={comp.id}>
                        <button
                          type="button"
                          className={`component-row component-row--${info.status} ${selected ? 'is-selected' : ''}`}
                          onClick={() => onSelect(comp.id)}
                          title={`${comp.name} — ${statusLabel(info.status)}`}
                        >
                          <span className="component-row__top">
                            <span className="component-row__id">
                              <i className={`status-dot status-dot--${info.status}`} />
                              <strong>{comp.shortName}</strong>
                            </span>
                            <span className="component-row__state">{statusLabel(info.status)}</span>
                          </span>
                          <span className="component-row__name">{comp.name}</span>
                          <span className="component-row__meta">
                            <HealthBar value={pct} />
                            <span className="component-row__pct">{pct}%</span>
                          </span>
                          {active.length > 0 && (
                            <span className="component-row__fault">
                              <Icon name="zap" size={11} />
                              {active.map((f) => f.label).join(' · ')}
                              {active[0].mitigationPct > 0 ? ` · ${active[0].mitigationPct}% mitigated` : ''}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <footer className="panel-legend">
        <span><i className="status-dot status-dot--normal" /> nominal</span>
        <span><i className="status-dot status-dot--affected" /> affected</span>
        <span><i className="status-dot status-dot--degraded" /> degraded</span>
        <span><i className="status-dot status-dot--faulted" /> faulted</span>
        <span><i className="status-dot status-dot--protected" /> protected</span>
      </footer>
    </aside>
  );
}
