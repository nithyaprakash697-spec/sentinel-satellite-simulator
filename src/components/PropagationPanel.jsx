import React from 'react';
import Icon from './Icon.jsx';
import { Chip, StatusPill } from './ui.jsx';

const SUBSYSTEM_NAMES = {
  EPS: 'Electrical Power',
  ADCS: 'Attitude & Pointing',
  COMM: 'Communications',
  OBC: 'Onboard Computing',
  THERMAL: 'Thermal Control',
  PROPULSION: 'Propulsion',
  PAYLOAD: 'Payload',
  STRUCTURE: 'Structure & Mechanisms',
};

function LayerColumn({ title, subtitle, tone, items, empty, render }) {
  return (
    <div className={`prop-column prop-column--${tone}`}>
      <div className="prop-column__head">
        <span className="prop-column__title">{title}</span>
        <span className="prop-column__count">{items.length}</span>
        <small>{subtitle}</small>
      </div>
      <div className="prop-column__body">
        {items.length === 0 ? (
          <p className="prop-empty">{empty}</p>
        ) : (
          items.map((item) => (
            <article key={item.id} className={`prop-node prop-node--${item.status}`}>
              {render(item)}
            </article>
          ))
        )}
      </div>
    </div>
  );
}

export default function PropagationPanel({ mission, snapshot }) {
  const prop = snapshot.propagation;
  const subStatus = prop?.subsystemStatus || {};
  const layers = prop?.layers || { primary: 0, direct: 0, secondary: 0, mission: 0 };
  const hasGraph = (prop?.primary?.length || 0) + (prop?.direct?.length || 0) + (prop?.secondary?.length || 0) + (prop?.mission?.length || 0) > 0;

  return (
    <div className="prop-panel">
      <div className="prop-head">
        <div>
          <span className="mini-label">JSON DEPENDENCY GRAPH · {mission.spacecraft.toUpperCase()}</span>
          <p className="prop-summary">
            {hasGraph ? prop.summary : 'No active fault propagation. The dependency graph is armed and waiting for a fault record.'}
          </p>
        </div>
        <div className="prop-layers">
          <Chip tone="red">primary {layers.primary}</Chip>
          <Icon name="chevronRight" size={11} />
          <Chip tone="amber">direct {layers.direct}</Chip>
          <Icon name="chevronRight" size={11} />
          <Chip tone="violet">secondary {layers.secondary}</Chip>
          <Icon name="chevronRight" size={11} />
          <Chip tone="cyan">mission {layers.mission}</Chip>
        </div>
      </div>

      <div className="prop-subsystems">
        {Object.keys(subStatus).length === 0 && <span className="muted-note">All subsystems nominal.</span>}
        {Object.entries(subStatus).map(([id, status]) => (
          <span key={id} className={`prop-sub prop-sub--${status}`}>
            <StatusPill status={status}>{SUBSYSTEM_NAMES[id] || id}</StatusPill>
          </span>
        ))}
      </div>

      <div className="prop-columns">
        <LayerColumn
          title="PRIMARY FAULT"
          subtitle="injected record"
          tone="primary"
          items={prop?.primary || []}
          empty="No primary fault record. Inject a fault from the inspector to populate the graph."
          render={(item) => (
            <>
              <header>
                <strong>{item.label}</strong>
                <Chip tone="red">{item.severity}</Chip>
              </header>
              <p className="prop-node__sub">{item.sublabel}</p>
              <StatusPill status={item.status} />
              <p className="prop-node__reason">{item.reason}</p>
              <div className="prop-node__meters">
                <span>effective magnitude <b>{Math.round((item.effectiveMagnitude ?? 0) * 100)}%</b></span>
                <span>mitigation <b>{item.mitigationPct ?? 0}%</b></span>
              </div>
            </>
          )}
        />
        <LayerColumn
          title="DIRECT EFFECTS"
          subtitle="touched components"
          tone="direct"
          items={prop?.direct || []}
          empty="No downstream component effects."
          render={(item) => (
            <>
              <header>
                <strong>{item.label}</strong>
                <StatusPill status={item.status} />
              </header>
              <p className="prop-node__sub">
                {item.componentId} · from {item.fromLabel || item.fromId}
              </p>
              <p className="prop-node__reason">{item.reason}</p>
              {item.status === 'protected' && (
                <p className="prop-node__flag"><Icon name="shield" size={11} /> consequence blocked by active reconfiguration</p>
              )}
            </>
          )}
        />
        <LayerColumn
          title="SECONDARY IMPACTS"
          subtitle="subsystem consequences"
          tone="secondary"
          items={prop?.secondary || []}
          empty="No subsystem-level degradation."
          render={(item) => (
            <>
              <header>
                <strong>{item.label}</strong>
                <StatusPill status={item.status} />
              </header>
              <p className="prop-node__sub">fed by {(item.fromLabels || []).join(', ') || 'primary fault'}</p>
              <ul className="prop-node__list">
                {(item.reasons || []).slice(0, 4).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </>
          )}
        />
        <LayerColumn
          title="MISSION CONSEQUENCES"
          subtitle="why it matters"
          tone="mission"
          items={prop?.mission || []}
          empty="No mission-level consequence: objectives and hardware remain within limits."
          render={(item) => (
            <>
              <header>
                <strong>{item.label}</strong>
                <StatusPill status={item.status} />
              </header>
              <p className="prop-node__sub">{item.sublabel}</p>
              <p className="prop-node__reason">{item.reason}</p>
              {item.protectedIncoming && (
                <p className="prop-node__flag"><Icon name="shield" size={11} /> incoming chain interrupted by reconfiguration</p>
              )}
            </>
          )}
        />
      </div>

      <p className="prop-foot">
        <Icon name="layers" size={12} /> Rules come from editable JSON (<code>dependencies.json</code>,{' '}
        <code>fault-scenarios.json</code>). Statuses: faulted → affected/degraded → protected. Only hardware that exists on{' '}
        {mission.spacecraft} appears; no cross-mission components are instantiated.
      </p>
    </div>
  );
}
