import React, { useMemo } from 'react';
import Icon from './Icon.jsx';
import FaultInjectionForm from './FaultInjectionForm.jsx';
import { Chip, StatusPill, fmtSigned, statusLabel } from './ui.jsx';

const SEVERITY_TONE = { minor: 'cyan', moderate: 'amber', severe: 'orange', critical: 'red' };

const STAGE_LABELS = {
  DETECT: 'Fault Detection',
  CLASSIFY: 'Classification',
  PROPAGATE: 'Impact Analysis',
  GENERATE: 'Candidate Generation',
  EVALUATE: 'Safety Evaluation',
  SELECT: 'Candidate Selection',
  IMPLEMENT: 'Implementation',
  VERIFY: 'Verification',
};

function verificationLabel(verification, mode) {
  if (!verification) return null;
  if (mode === 'MISSION LOSS' || verification.status === 'failed') {
    return { text: 'Mission Recovery Failed', tone: 'red' };
  }
  if (verification.status === 'blocked') {
    return { text: 'No Safe Recovery', tone: 'red' };
  }
  if (verification.status === 'held') {
    return { text: mode === 'SAFE MODE' ? 'Safe Mode' : 'Configuration Held', tone: 'amber' };
  }
  if (mode === 'SAFE MODE') {
    return { text: 'Safe Mode', tone: 'amber' };
  }
  const verdict = String(verification.verdict || verification.status || '').toLowerCase();
  if (verdict.includes('full') || verification.status === 'verified') {
    return { text: 'Fully Recovered', tone: 'green' };
  }
  if (verdict.includes('partial')) {
    return { text: 'Partially Recovered', tone: 'cyan' };
  }
  return { text: 'Mission Degraded', tone: 'amber' };
}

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
  onRunReconfig,
  onImplementReconfig,
  mobileOpen = false,
  onMobileClose,
}) {
  const comp = components.find((c) => c.id === selectedId) || components[0];
  const info = snapshot.componentHealth?.[comp.id] || { status: 'normal' };
  const subMeta = subsystems?.[comp.subsystem];
  const pipeline = snapshot.pipeline;
  const hasActiveFault = snapshot.faults.some((f) => f.activeNow);
  const prop = snapshot.propagation || { primary: [], direct: [], secondary: [], mission: [] };
  const awaitingImpl = pipeline?.phase === 'awaiting_implementation';
  const verifying = pipeline?.phase === 'verifying';
  const hasCandidates = Boolean(pipeline?.candidates?.length);
  const selectedCandidate = pipeline?.selected || null;
  const verification = pipeline?.verification || null;
  const verdictInfo = verificationLabel(verification, snapshot.mode);

  const channelById = useMemo(() => {
    const m = new Map();
    for (const ch of profile.channels) m.set(ch.id, ch);
    return m;
  }, [profile]);

  const abnormalReadings = useMemo(() => {
    const list = [];
    for (const ch of profile.channels) {
      const value = snapshot.telemetry.values?.[ch.id];
      if (typeof value !== 'number') continue;
      const delta = value - ch.nominal;
      const ratio = ch.scale > 0 ? Math.abs(delta) / ch.scale : 0;
      if (ratio > 0.04) {
        list.push({ ch, value, delta, ratio });
      }
    }
    return list.sort((a, b) => b.ratio - a.ratio).slice(0, 4);
  }, [profile.channels, snapshot.telemetry.values]);

  const directSubsystems = useMemo(
    () => [...new Set(prop.direct.map((n) => subsystems?.[n.subsystem]?.name || n.subsystem).filter(Boolean))],
    [prop.direct, subsystems],
  );
  const secondarySubsystems = useMemo(
    () => [...new Set(prop.secondary.map((n) => subsystems?.[n.subsystem]?.name || n.subsystem).filter(Boolean))],
    [prop.secondary, subsystems],
  );

  const latestFault = snapshot.faults[snapshot.faults.length - 1] || null;

  return (
    <aside
      className={`mission-console ${mobileOpen ? 'is-mobile-open' : ''}`}
      aria-label="Mission Console"
    >
      <div className="mc-header">
        <div>
          <h2>Mission Console</h2>
          <p className="mc-header__sub">{mission.spacecraft}</p>
        </div>
        {onMobileClose && (
          <button
            type="button"
            className="btn btn-ghost btn-sm mc-close-mobile"
            onClick={onMobileClose}
            aria-label="Close Mission Console"
          >
            <Icon name="close" size={16} />
          </button>
        )}
      </div>

      <div className="mc-scroll">
        {/* SECTION 1 — SELECTED COMPONENT */}
        <section className="mc-section">
          <div className="mc-section__head">
            <h3>Selected Component</h3>
            <StatusPill status={info.status}>{statusLabel(info.status)}</StatusPill>
          </div>
          <div className="mc-comp-card">
            <div className="mc-comp-card__title">
              <strong>{comp.name}</strong>
              <span className="mc-comp-card__sub">{subMeta?.name || comp.subsystem}</span>
            </div>
            <p className="mc-comp-card__desc">{comp.description}</p>
          </div>
        </section>

        {/* SECTION 2 — FAULT INJECTION */}
        <section className="mc-section">
          <div className="mc-section__head">
            <h3>Fault Injection</h3>
            <span className="mc-section__hint">Step 1</span>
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

        {/* SECTION 3 — FAULT CONSEQUENCES (shown after fault injection) */}
        {snapshot.faults.length > 0 && latestFault && (
          <section className="mc-section mc-section--alert">
            <div className="mc-section__head">
              <h3>Fault Consequences</h3>
              <Chip tone={SEVERITY_TONE[latestFault.severity] || 'amber'}>{latestFault.severity}</Chip>
            </div>
            <div className="mc-impact-grid">
              <div className="mc-kv">
                <span>Faulted component</span>
                <strong>{latestFault.componentShort}</strong>
              </div>
              <div className="mc-kv">
                <span>Fault type</span>
                <strong>{latestFault.label}</strong>
              </div>
              <div className="mc-kv">
                <span>Directly affected</span>
                <strong>{directSubsystems.length ? directSubsystems.join(', ') : 'None yet'}</strong>
              </div>
              <div className="mc-kv">
                <span>Secondary affected</span>
                <strong>{secondarySubsystems.length ? secondarySubsystems.join(', ') : 'None'}</strong>
              </div>
            </div>
            {prop.mission.length > 0 && (
              <div className="mc-impact-note">
                <strong>Mission impact:</strong> {prop.mission.map((m) => m.label).slice(0, 2).join(' · ')}
              </div>
            )}
            {abnormalReadings.length > 0 && (
              <ul className="mc-abnormals">
                {abnormalReadings.map(({ ch, value, delta }) => (
                  <li key={ch.id}>
                    <span>{ch.label}</span>
                    <strong>
                      {value.toFixed(ch.precision ?? 1)} {ch.unit}
                      <em>{fmtSigned(delta, ch.precision ?? 1)}</em>
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* SECTION 4 — SENTINEL RECONFIGURATION */}
        <section className="mc-section">
          <div className="mc-section__head">
            <h3>SENTINEL Reconfiguration</h3>
            <span className="mc-section__hint">Step 2</span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-block mc-action-btn"
            onClick={onRunReconfig}
            disabled={snapshot.missionLoss || (!hasActiveFault && snapshot.faults.length === 0)}
          >
            <Icon name="shield" size={16} />
            <span>
              {awaitingImpl
                ? 'Re-run SENTINEL Analysis'
                : 'Run SENTINEL Reconfiguration'}
            </span>
          </button>

          {!pipeline?.id ? (
            <p className="mc-muted">
              Inject a fault above, then run SENTINEL to detect, classify, evaluate safety, and rank recovery candidates.
            </p>
          ) : (
            <ol className="mc-progress-list">
              {pipeline.stages.map((st, idx) => (
                <li key={st.id} className={`mc-stage mc-stage--${st.status}`}>
                  <span className="mc-stage__num">{idx + 1}</span>
                  <span className="mc-stage__name">{STAGE_LABELS[st.id] || st.title}</span>
                  <span className="mc-stage__status">{st.status}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* SECTION 5 — RECONFIGURATION CANDIDATES */}
        {hasCandidates && (
          <section className="mc-section">
            <div className="mc-section__head">
              <h3>Reconfiguration Candidates</h3>
              <span className="mc-section__hint">{pipeline.candidates.length} evaluated</span>
            </div>

            <div className="mc-candidate-list">
              {pipeline.candidates.map((cand) => {
                const isSelected = selectedCandidate && selectedCandidate.id === cand.id;
                const stateClass = isSelected
                  ? 'is-selected'
                  : cand.feasible
                    ? 'is-feasible'
                    : 'is-rejected';
                return (
                  <div key={cand.id} className={`mc-cand ${stateClass}`}>
                    <div className="mc-cand__top">
                      <strong>{cand.label}</strong>
                      <Chip tone={isSelected ? 'violet' : cand.feasible ? 'green' : 'red'}>
                        {isSelected ? 'Selected' : cand.feasible ? 'Feasible' : 'Rejected'}
                      </Chip>
                    </div>
                    {cand.strategy && (
                      <p className="mc-cand__desc">{cand.strategy}</p>
                    )}
                    <div className="mc-cand__meta">
                      {cand.actionIds?.length > 0 && (
                        <span>Actions: {cand.actionIds.join(', ')}</span>
                      )}
                      {cand.feasible ? (
                        <span>Projected score: <b>{cand.score}</b> · utility {cand.utility}</span>
                      ) : (
                        <span className="mc-cand__reject">
                          Rejected: {cand.rejections?.map((r) => r.label).join(', ') || 'Safety constraint violation'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedCandidate && (
              <div className="mc-selected-bar">
                <div className="mc-selected-bar__info">
                  <span>Selected Candidate</span>
                  <strong>{selectedCandidate.label}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-block mc-action-btn"
                  onClick={onImplementReconfig}
                  disabled={!awaitingImpl || snapshot.missionLoss}
                >
                  <Icon name="check" size={16} />
                  <span>
                    {awaitingImpl
                      ? 'Implement Reconfiguration'
                      : verifying
                        ? 'Verifying Recovery…'
                        : pipeline.implemented
                          ? 'Reconfiguration Implemented'
                          : 'No Action Required'}
                  </span>
                </button>
              </div>
            )}
          </section>
        )}

        {/* SECTION 6 — RECOVERY VERIFICATION */}
        {(verifying || verification) && (
          <section className="mc-section mc-section--verify">
            <div className="mc-section__head">
              <h3>Recovery Verification</h3>
              {verdictInfo ? (
                <Chip tone={verdictInfo.tone}>{verdictInfo.text}</Chip>
              ) : (
                <Chip tone="cyan">Observing</Chip>
              )}
            </div>

            {verifying && (
              <p className="mc-muted">
                Observing live telemetry after implementation to verify whether constraints and stability hold…
              </p>
            )}

            {verification && (
              <div className="mc-verify-body">
                <div className="mc-kv">
                  <span>Strategy</span>
                  <strong>{selectedCandidate?.label || 'Hold active configuration'}</strong>
                </div>
                <div className="mc-kv">
                  <span>Mission condition</span>
                  <strong>{snapshot.mode}</strong>
                </div>
                {verification.summary && (
                  <p className="mc-verify-summary">{verification.summary}</p>
                )}
                {verification.improvements?.length > 0 && (
                  <ul className="mc-abnormals">
                    {verification.improvements.slice(0, 4).map((imp) => {
                      const ch = channelById.get(imp.metric);
                      return (
                        <li key={imp.metric}>
                          <span>{ch?.label || imp.label || imp.metric}</span>
                          <strong>
                            {imp.before !== undefined ? Number(imp.before).toFixed(1) : '—'} →{' '}
                            {imp.after !== undefined ? Number(imp.after).toFixed(1) : '—'}
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
