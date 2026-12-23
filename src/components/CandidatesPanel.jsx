import React from 'react';
import Icon from './Icon.jsx';
import { Chip, fmt } from './ui.jsx';

function Rejection({ r }) {
  const hasValue = r.metric || (r.actual !== undefined && r.limit !== undefined);
  return (
    <li className={`rejection ${r.hard === false ? 'rejection--soft' : ''}`}>
      <span className="rejection__label">
        <Icon name="x" size={11} strokeWidth={2.6} /> {r.label}
      </span>
      {r.op && r.limit !== undefined && r.actual !== undefined && (
        <code className="rejection__cond">
          actual {fmt(r.actual, 2)}
          {r.unit ? ` ${r.unit}` : ''} {r.op === '>=' ? '≥' : r.op === '<=' ? '≤' : r.op} limit {fmt(r.limit, 2)}
          {r.unit ? ` ${r.unit}` : ''}
        </code>
      )}
      {r.reason && <span className="rejection__reason">{r.reason}</span>}
    </li>
  );
}

export default function CandidatesPanel({ mission, snapshot, pipeline, candidatesDoc }) {
  const hasPipeline = Boolean(pipeline?.id);
  const candidates = pipeline?.candidates || [];
  const feasible = candidates.filter((c) => c.feasible);
  const rejected = candidates.filter((c) => !c.feasible);
  const selected = pipeline?.selected;
  const baseline = pipeline?.projectedBaseline;
  const templatesForMission = (candidatesDoc?.actions || []).filter((a) => !a.mission || a.mission === mission.id).length;

  if (!hasPipeline) {
    return (
      <div className="preflight-panel">
        <div className="preflight-hero">
          <span className="preflight-hero__icon"><Icon name="wrench" size={22} /></span>
          <div>
            <h3>No planning run yet</h3>
            <p>
              Inject a fault and advance the clock. On the next tick SENTINEL generates candidates only from{' '}
              <b>{mission.spacecraft}</b> hardware, projects each one forward with the live simulator and rejects any
              option that crosses a hard safety limit.
            </p>
          </div>
        </div>
        <div className="preflight-grid">
          <div className="preflight-card">
            <span className="mini-label">1 · GENERATION SOURCES</span>
            <ul>
              <li><b>Declared redundancy</b> — backup paths listed per component in <code>components.json</code></li>
              <li><b>JSON action templates</b> — {templatesForMission} templates valid for this mission</li>
              <li><b>Safe-hold / load-shed bundles</b> — combined responses when a single action is insufficient</li>
              <li><b>Hold configuration</b> — always offered if the active configuration already passes</li>
            </ul>
          </div>
          <div className="preflight-card">
            <span className="mini-label">2 · HARDWARE VALIDITY</span>
            <ul>
              <li>No action is ever generated for hardware absent from {mission.spacecraft}.</li>
              <li>{mission.id === 'earth-orbit' ? 'Hubble has no propulsion, so no orbit-replan candidate can exist.' : 'Voyager has no solar arrays, no battery and no reaction wheels, so none appear in any plan.'}</li>
              <li>Candidates carry their action IDs, tags, risk and mitigation factors so the UI can show exactly what would run.</li>
            </ul>
          </div>
          <div className="preflight-card">
            <span className="mini-label">3 · SAFETY SCREENING</span>
            <ul>
              <li>Each candidate is simulated on a forked copy of the live spacecraft — the real state is untouched until selection.</li>
              <li>Hard limits: battery reserve, bus voltage, temperature ceilings, pointing, link margin, payload and mission-specific trajectory/propellant rules.</li>
              <li>Rejected candidates stay visible with their exact violation reasons; the highest-scoring feasible candidate is implemented.</li>
            </ul>
          </div>
        </div>
        <p className="preflight-note">
          <Icon name="shield" size={12} /> Candidates reduce consequences; they never erase fault records or claim damaged hardware
          was repaired. All limits are illustrative simulator settings, not Hubble or Voyager flight rules.
        </p>
      </div>
    );
  }

  return (
    <div className="candidates-panel">
      <div className="candidates-head">
        <div className="candidates-head__summary">
          <span className="mini-label">GENERATE → SAFETY EVALUATION → SELECT · {pipeline.id}</span>
          <div className="candidates-head__stats">
            <span><b>{candidates.length}</b> generated</span>
            <span className="good"><b>{feasible.length}</b> feasible</span>
            <span className="bad"><b>{rejected.length}</b> rejected</span>
            <span>horizon <b>{pipeline.projectionTicks ?? '—'} ticks</b></span>
            {baseline && (
              <span>
                no-action baseline harm <b>{fmt(baseline.harm, 2)}</b> {baseline.feasible ? '(feasible)' : `(${baseline.violations.length} hard violation${baseline.violations.length === 1 ? '' : 's'})`}
              </span>
            )}
          </div>
        </div>
        {selected ? (
          <div className={`candidates-selected ${selected.isHold ? 'is-hold' : ''}`}>
            <span className="mini-label">{selected.isHold ? 'SELECTED · HOLD' : 'SELECTED · IMPLEMENTED'}</span>
            <strong>{selected.label}</strong>
            <span>
              {selected.actionIds?.length ? `actions: ${selected.actionIds.join(', ')}` : 'no new actuator command'}
            </span>
          </div>
        ) : (
          <div className="candidates-selected candidates-selected--none">
            <span className="mini-label">SELECTION RESULT</span>
            <strong>No feasible candidate — no command issued</strong>
            <span>Spacecraft left in {snapshot.mode}. Fault records preserved.</span>
          </div>
        )}
      </div>

      {candidates.length === 0 ? (
        <p className="muted-note">
          No hardware-valid candidate could be generated for the active fault set. No actuator command was issued.
        </p>
      ) : (
        <div className="candidate-list">
          {candidates.map((c) => {
            const isSelected = selected?.id === c.id;
            const isFeasible = c.feasible;
            return (
              <article
                key={c.id}
                className={`candidate-card ${isFeasible ? 'candidate-card--feasible' : 'candidate-card--rejected'} ${isSelected ? 'is-selected' : ''}`}
              >
                <div className="candidate-card__top">
                  <span className="candidate-card__rank">#{c.rank}</span>
                  <div className="candidate-card__title">
                    <strong>{c.label}</strong>
                    <code>{c.id}</code>
                  </div>
                  <Chip tone={isFeasible ? 'green' : 'red'} icon={isFeasible ? 'check' : 'x'}>
                    {isFeasible ? 'FEASIBLE' : 'REJECTED'}
                  </Chip>
                  {isSelected && <Chip tone="violet" icon="target">{c.isHold ? 'SELECTED · HOLD' : pipeline.implemented ? 'SELECTED · ACTIVE' : 'SELECTED'}</Chip>}
                </div>

                <p className="candidate-card__desc">{c.description}</p>

                <div className="candidate-card__tags">
                  {(c.tags || []).map((t) => (
                    <span key={t} className="tag">{t}</span>
                  ))}
                  <span className="tag tag--muted">risk {fmt(c.risk, 2)}</span>
                  {c.loadShedW > 0 && <span className="tag tag--amber">load shed {Math.round(c.loadShedW)} W</span>}
                  {c.thermalMitigationFactor > 0 && <span className="tag tag--amber">thermal −{Math.round(c.thermalMitigationFactor * 100)}%</span>}
                  {c.pointingMitigationFactor > 0 && <span className="tag tag--cyan">pointing −{Math.round(c.pointingMitigationFactor * 100)}%</span>}
                  {c.commMitigationFactor > 0 && <span className="tag tag--violet">comms −{Math.round(c.commMitigationFactor * 100)}%</span>}
                  {c.payloadMitigationFactor > 0 && <span className="tag tag--cyan">payload −{Math.round(c.payloadMitigationFactor * 100)}%</span>}
                  {c.replanOrbit && <span className="tag tag--amber">replan cruise burn</span>}
                  {c.payloadCapacityPenaltyPct > 0 && <span className="tag tag--muted">payload cap −{c.payloadCapacityPenaltyPct}%</span>}
                </div>

                <div className="candidate-card__scores">
                  <div><span>Score</span><b>{fmt(c.score, 2)}</b></div>
                  <div><span>Utility</span><b>{fmt(c.utility, 2)}</b></div>
                  <div><span>Projected harm</span><b>{fmt(c.harmBefore, 2)} → {fmt(c.harmAfter, 2)}</b></div>
                  <div><span>Risk penalty</span><b>{fmt(c.risk, 2)}</b></div>
                  <div><span>Rank</span><b>{c.rank} / {candidates.length}</b></div>
                </div>

                {!isFeasible && c.rejections?.length > 0 && (
                  <div className="candidate-card__rejections">
                    <span className="mini-label"><Icon name="shield" size={11} /> REJECTED BY SAFETY EVALUATION</span>
                    <ul>
                      {c.rejections.map((r, i) => (
                        <Rejection key={`${r.id}-${i}`} r={r} />
                      ))}
                    </ul>
                  </div>
                )}

                {c.warnings?.length > 0 && (
                  <div className="candidate-card__warnings">
                    {c.warnings.map((w, i) => (
                      <Chip key={i} tone="amber" icon="alert" title={w.reason || String(w)}>
                        {w.label || String(w)} {w.actual !== undefined ? `· ${fmt(w.actual, 2)}${w.unit || ''}` : ''}
                      </Chip>
                    ))}
                  </div>
                )}

                {isFeasible && c.improvements?.length > 0 && (
                  <div className="candidate-card__improvements">
                    {c.improvements.slice(0, 5).map((imp) => (
                      <span key={imp.metric} className={`imp ${imp.improved ? 'imp--better' : 'imp--worse'}`}>
                        {imp.label} {fmt(imp.before, 1)} → {fmt(imp.after, 1)} {imp.unit}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="preflight-note">
        <Icon name="shield" size={12} /> Safety projection uses the live simulator forked for {pipeline.projectionTicks ?? '—'} illustrative
        ticks. Rejected options are kept for audit. Reconfiguration offsets consequences only — it never erases injected fault records.
      </p>
    </div>
  );
}
