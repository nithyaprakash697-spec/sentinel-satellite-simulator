import React, { useMemo } from 'react';
import Icon from './Icon.jsx';
import FaultInjectionForm from './FaultInjectionForm.jsx';
import { Chip, StatusPill, fmtSigned, statusLabel } from './ui.jsx';

const SEVERITY_TONE = { minor: 'cyan', moderate: 'amber', severe: 'orange', critical: 'red' };

export default function InspectorPanel({
  mission,
  snapshot,
  components,
  subsystems,
  profile,
  scenarios,
  selectedId,
  onSelect,
  onInject,
}) {
  const comp = components.find((c) => c.id === selectedId) || components[0];
  const info = snapshot.componentHealth?.[comp.id] || { status: 'normal' };
  const faultsByComp = snapshot.faults.filter((f) => f.componentId === comp.id);

  const channelById = useMemo(() => {
    const m = new Map();
    for (const ch of profile.channels) m.set(ch.id, ch);
    return m;
  }, [profile]);

  const readings = (comp.telemetry || [])
    .map((id) => channelById.get(id))
    .filter(Boolean)
    .map((ch) => {
      const raw = snapshot.telemetry.values?.[ch.id];
      const value = typeof raw === 'number' ? raw : null;
      const delta = value === null ? null : value - ch.nominal;
      return { ch, value, delta };
    });

  const subMeta = subsystems?.[comp.subsystem];
  const isEarth = mission.id === 'earth-orbit';

  return (
    <aside className="side-panel side-panel--right" aria-label="Component inspector and fault injection">
      <div className="side-panel__head">
        <div>
          <p className="eyebrow">INSPECTOR · {subMeta?.name || comp.subsystem}</p>
          <h2>
            {comp.shortName} <span className="side-panel__sub">{comp.name}</span>
          </h2>
        </div>
        <StatusPill status={info.status}>{statusLabel(info.status)}</StatusPill>
      </div>

      <div className="inspector-scroll">
        <section className="inspector-card">
          <div className="inspector-card__meta">
            <span><b>ID</b> {comp.id}</span>
            <span><b>Location</b> {comp.location}</span>
          </div>
          <p className="inspector-card__desc">{comp.description}</p>
          <div className="inspector-chips">
            <Chip tone={comp.criticality === 'essential' ? 'red' : 'amber'}>{comp.criticality}</Chip>
            <Chip tone="cyan">{comp.role.replace(/_/g, ' ')}</Chip>
            {comp.redundancy ? (
              <Chip tone="green" icon="shield" title={`Declared internal redundancy: ${comp.redundancy.capacity} capacity`}>
                {comp.redundancy.label} · {Math.round(comp.redundancy.capacity * 100)}%
              </Chip>
            ) : (
              <Chip tone="neutral">No declared backup path</Chip>
            )}
          </div>
          <div className="inspector-normal">
            <span className="mini-label">NOMINAL BEHAVIOUR</span>
            <p>{comp.normal}</p>
          </div>
          {faultsByComp.length > 0 && (
            <div className="inspector-faults">
              {faultsByComp.map((f) => (
                <Chip
                  key={f.id}
                  tone={f.activeNow ? 'red' : 'amber'}
                  icon="zap"
                  title={`${f.label} · ${f.severity} · ${f.trigger}`}
                >
                  {f.id} {f.label} {f.activeNow ? `· active ${f.residualPct}%` : `· ${f.trigger}`}
                  {f.mitigationPct > 0 ? ` · ${f.mitigationPct}% mitigated` : ''}
                </Chip>
              ))}
            </div>
          )}
        </section>

        <section className="inspector-section">
          <div className="section-title">
            <span><Icon name="activity" size={14} /> Live component telemetry</span>
            <span className="section-title__hint">{snapshot.mode} · tick {snapshot.tick}</span>
          </div>
          {readings.length === 0 ? (
            <p className="muted-note">No direct telemetry channels mapped to this component.</p>
          ) : (
            <ul className="reading-list">
              {readings.map(({ ch, value, delta }) => (
                <li key={ch.id} className="reading-row">
                  <span className="reading-row__label">
                    <i style={{ background: ch.color || '#6ea8ff' }} />
                    {ch.label}
                  </span>
                  <span className="reading-row__value">
                    {value === null ? '—' : `${value.toFixed(ch.precision ?? 1)} ${ch.unit}`}
                  </span>
                  <span className={`reading-row__delta ${delta !== null && Math.abs(delta) > ch.scale * 0.02 ? 'is-off' : ''}`}>
                    {delta === null ? '' : `${fmtSigned(delta, ch.precision ?? 1)} vs nom`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="inspector-section">
          <div className="section-title">
            <span><Icon name="zap" size={14} /> Fault injection</span>
            <span className="section-title__hint">test harness</span>
          </div>
          <FaultInjectionForm
            components={components}
            subsystems={subsystems}
            selectedId={comp.id}
            onSelect={onSelect}
            scenarios={scenarios}
            onInject={onInject}
            disabled={snapshot.missionLoss}
          />
        </section>

        <section className="inspector-section">
          <div className="section-title">
            <span><Icon name="alert" size={14} /> Fault records</span>
            <span className="section-title__hint">{snapshot.faults.length} in log</span>
          </div>
          {snapshot.faults.length === 0 ? (
            <p className="muted-note">
              No faults injected. The spacecraft is running its nominal baseline{isEarth ? ' in low Earth orbit' : ' on its illustrative cruise'}.
            </p>
          ) : (
            <ul className="fault-record-list">
              {snapshot.faults.map((f) => (
                <li key={f.id} className={`fault-record ${f.activeNow ? 'is-active' : ''}`}>
                  <div className="fault-record__top">
                    <span className="fault-record__id">{f.id}</span>
                    <strong>{f.componentShort}</strong>
                    <Chip tone={SEVERITY_TONE[f.severity] || 'amber'}>{f.severity}</Chip>
                    <span className={`fault-record__state ${f.activeNow ? 'is-active' : ''}`}>
                      {f.activeNow ? 'ACTIVE' : f.trigger === 'delayed' ? 'PENDING DELAY' : f.trigger === 'intermittent' ? 'OFF PHASE' : 'INACTIVE'}
                    </span>
                  </div>
                  <div className="fault-record__label">{f.label}</div>
                  <div className="fault-record__meta">
                    <span>{f.faultType.replace(/_/g, ' ')}</span>
                    <span>trigger: {f.trigger}</span>
                    <span>injected tick {f.injectedTick}</span>
                    {f.mitigationPct > 0 && <span className="good">mitigated {f.mitigationPct}%</span>}
                    <span className="bad">residual {f.residualPct}%</span>
                  </div>
                  <div className="fault-record__note">
                    Persistent record — reconfiguration reduces consequences; the failed hardware is not claimed repaired.
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
