import React, { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { HealthBar, StatusPill, componentHealthPct, statusLabel } from './ui.jsx';

const SUBSYSTEM_ORDER = ['EPS', 'ADCS', 'COMM', 'OBC', 'THERMAL', 'PROPULSION', 'PAYLOAD', 'STRUCTURE'];

export default function ComponentPanel({ open, onClose, components, subsystems, snapshot, selectedId, onSelect }) {
  const [expanded, setExpanded] = useState(() => new Set(['EPS', 'ADCS']));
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
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleSelect = (id) => {
    onSelect(id);
    onClose?.();
  };

  if (!open) return null;

  const activeFaultCount = snapshot.faults.filter((f) => f.activeNow).length;

  return (
    <div className="systems-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="systems-drawer"
        aria-label="Spacecraft systems and components"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="systems-drawer__head">
          <div>
            <h2>Systems</h2>
            <p className="systems-drawer__sub">{components.length} components across {grouped.length} subsystems</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close systems drawer">
            <Icon name="close" size={16} />
          </button>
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
        </div>

        <div className="component-scroll">
          {grouped.map((group) => {
            const isExpanded = expanded.has(group.id) || filter === 'flagged';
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
                  aria-expanded={isExpanded}
                >
                  <span className="subsystem-head__swatch" style={{ background: group.meta.color }} />
                  <span className="subsystem-head__name">
                    <strong>{group.meta.name}</strong>
                    <small>{group.items.length} component{group.items.length === 1 ? '' : 's'}</small>
                  </span>
                  <StatusPill status={sStatus} />
                  <Icon name={isExpanded ? 'chevronDown' : 'chevronRight'} size={14} />
                </button>

                {isExpanded && (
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
                            onClick={() => handleSelect(comp.id)}
                          >
                            <span className="component-row__top">
                              <span className="component-row__id">
                                <i className={`status-dot status-dot--${info.status}`} />
                                <strong>{comp.name}</strong>
                              </span>
                              <span className="component-row__state">{statusLabel(info.status)}</span>
                            </span>
                            <span className="component-row__meta">
                              <HealthBar value={pct} />
                              <span className="component-row__pct">{pct}%</span>
                            </span>
                            {active.length > 0 && (
                              <span className="component-row__fault">
                                <Icon name="zap" size={11} />
                                {active.map((f) => f.label).join(' · ')}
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
          <span><i className="status-dot status-dot--normal" /> Nominal</span>
          <span><i className="status-dot status-dot--affected" /> Affected</span>
          <span><i className="status-dot status-dot--degraded" /> Degraded</span>
          <span><i className="status-dot status-dot--faulted" /> Faulted</span>
          <span><i className="status-dot status-dot--protected" /> Protected</span>
        </footer>
      </aside>
    </div>
  );
}
