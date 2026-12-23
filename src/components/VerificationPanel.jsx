import React from 'react';
import Icon from './Icon.jsx';
import { Chip, fmt, statusLabel } from './ui.jsx';

const VERIFY_TONE = { verified: 'green', held: 'cyan', partial: 'amber', blocked: 'red' };

function SnapshotCard({ title, tag, snap, tone = 'neutral', highlight }) {
  if (!snap) return null;
  return (
    <div className={`verify-snap verify-snap--${tone} ${highlight ? 'is-highlight' : ''}`}>
      <span className="mini-label">{title}</span>
      <div className="verify-snap__tick">
        tick <b>{snap.tick}</b> <span>· T+ {snap.simTime}</span>
      </div>
      <div className="verify-snap__mode">
        <span>{snap.mode}</span>
        {snap.missionLoss && <Chip tone="red">MISSION LOSS</Chip>}
      </div>
      <div className="verify-snap__harm">
        harm index <b>{fmt(snap.harm, 2)}</b>
      </div>
      <div className="verify-snap__tag">{tag}</div>
    </div>
  );
}

function ConstraintsNow({ constraints }) {
  if (!constraints) return null;
  const violations = constraints.violations || [];
  const warnings = constraints.warnings || [];
  return (
    <div className="verify-constraints">
      <span className="mini-label">HARD CONSTRAINTS AT COMPLETION</span>
      {violations.length === 0 ? (
        <Chip tone="green" icon="check">all hard constraints satisfied right now</Chip>
      ) : (
        violations.map((v) => (
          <Chip key={v.id} tone="red" icon="alert" title={v.reason}>
            {v.label}: {fmt(v.actual, 2)}
            {v.unit || ''} violates {v.op} {v.limit}
            {v.unit || ''}
          </Chip>
        ))
      )}
      {warnings.map((w) => (
        <Chip key={w.id || w.label} tone="amber" icon="alert" title={w.reason}>
          soft limit · {w.label} {w.actual !== undefined ? fmt(w.actual, 2) : ''}
          {w.unit || ''}
        </Chip>
      ))}
    </div>
  );
}

export default function VerificationPanel({ mission, snapshot, pipeline }) {
  const verification = pipeline?.verification;

  if (!pipeline?.id) {
    return (
      <div className="verify-preflight">
        <div className="verify-preflight__head">
          <span className="verify-preflight__icon"><Icon name="gauge" size={22} /></span>
          <div>
            <h3>Verification closes the loop — it does not rubber-stamp it.</h3>
            <p>
              When a response is implemented, SENTINEL keeps the clock running for a further observation window before
              judging the outcome. It compares real telemetry snapshots taken from the live simulator, then reports one
              of four honest outcomes.
            </p>
          </div>
        </div>
        <div className="verify-steps">
          <div className="verify-step">
            <span className="verify-step__num">A</span>
            <strong>Before fault</strong>
            <p>Captured when a fault is injected: mode, harm index, health metrics and key telemetry.</p>
          </div>
          <div className="verify-step">
            <span className="verify-step__num">B</span>
            <strong>After fault · implementation</strong>
            <p>Captured on the tick the selected candidate is applied. The fault record remains active.</p>
          </div>
          <div className="verify-step">
            <span className="verify-step__num">C</span>
            <strong>After reconfiguration</strong>
            <p>Captured after the observation window, alongside the no-reconfiguration projection computed during safety screening.</p>
          </div>
        </div>
        <div className="verify-outcomes">
          <Chip tone="green" icon="check">verified — feasible action, observed telemetry confirms improvement</Chip>
          <Chip tone="cyan" icon="shield">held — active configuration stayed within hard limits, no new command</Chip>
          <Chip tone="amber" icon="alert">partial — implemented, but improvement is not yet confirmed / limit flagged</Chip>
          <Chip tone="red" icon="x">blocked — no feasible candidate existed; no command was issued</Chip>
        </div>
        <p className="preflight-note">
          <Icon name="alert" size={12} /> Faulted hardware is never reported as repaired. Verification observes the simulated
          telemetry response — it is an illustrative engineering simulation with accelerated dynamics, not flight data.
        </p>
      </div>
    );
  }

  if (!verification) {
    const before = pipeline.beforeFault;
    const after = pipeline.afterFault;
    const due = pipeline.verifyDueTick ?? snapshot.tick;
    const remaining = Math.max(0, due - snapshot.tick);
    const windowTicks = Math.max(1, due - (after?.tick ?? snapshot.tick));
    const progress = Math.min(100, Math.max(0, ((windowTicks - remaining) / windowTicks) * 100));
    return (
      <div className="verify-pending">
        <div className="verify-pending__head">
          <div>
            <span className="mini-label">OBSERVATION WINDOW · {pipeline.id}</span>
            <h3>
              <span className="spinner spinner--sm" /> Observing telemetry — {remaining} tick{remaining === 1 ? '' : 's'} remaining
            </h3>
          </div>
          <div className="verify-pending__progress">
            <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
            <small>
              tick {snapshot.tick} / due {due}
            </small>
          </div>
        </div>
        <div className="verify-snaps">
          <SnapshotCard title="A · BEFORE FAULT" tag="baseline health" snap={before} tone="cyan" />
          <SnapshotCard title="B · AFTER FAULT / IMPLEMENTATION" tag={pipeline.implemented ? 'candidate applied' : 'no actuator action'} snap={after} tone="amber" />
          <div className="verify-snap verify-snap--pending">
            <span className="mini-label">C · AFTER RECONFIGURATION</span>
            <div className="verify-snap__tick">
              tick <b>{due}</b>
            </div>
            <div className="verify-snap__mode"><span>observing…</span></div>
            <div className="verify-snap__harm">
              harm index <b>pending</b>
            </div>
            <div className="verify-snap__tag">awaiting observation window</div>
          </div>
        </div>
        <p className="verify-pending__note">
          The selected candidate is running inside the live simulation. Fault records stay in place; VERIFY will compare
          observed telemetry against both the fault-onset snapshot and the no-reconfiguration projection once the window
          closes.{' '}
          {pipeline.selected
            ? `Action under observation: ${pipeline.selected.label}.`
            : 'No feasible candidate existed — the window records the honest no-action outcome.'}
        </p>
      </div>
    );
  }

  const v = verification;
  const tone = VERIFY_TONE[v.status] || 'neutral';
  const improved = (v.improvements || []).filter((i) => i.improved);
  const regressions = (v.improvements || []).filter((i) => !i.improved);
  const vsProj = v.comparisonVsProjection || [];

  return (
    <div className="verify-panel">
      <div className={`verify-banner verify-banner--${tone}`}>
        <div className="verify-banner__top">
          <span className="verify-banner__icon">
            <Icon name={v.status === 'verified' ? 'check' : v.status === 'blocked' ? 'x' : v.status === 'held' ? 'shield' : 'alert'} size={18} strokeWidth={2.4} />
          </span>
          <div>
            <span className="mini-label">
              VERIFY OUTCOME · {pipeline.id} · COMPLETED TICK {v.completedTick} · OBSERVED {v.ticksObserved} TICKS
            </span>
            <h3>{statusLabel(v.status).toUpperCase()}</h3>
          </div>
          {v.truncated && <Chip tone="amber" icon="alert">observation window shortened by a new event</Chip>}
          {v.actionTaken ? (
            <Chip tone="violet" icon="wrench">action implemented</Chip>
          ) : (
            <Chip tone="neutral" icon="shield">no new actuator command</Chip>
          )}
        </div>
        <p className="verify-banner__summary">{v.summary}</p>
      </div>

      <div className="verify-snaps">
        <SnapshotCard title="A · BEFORE FAULT" tag="captured at injection" snap={v.beforeFault} tone="cyan" />
        <SnapshotCard title="B · AFTER FAULT" tag="fault effect at implementation tick" snap={v.afterFault} tone="amber" />
        <SnapshotCard title="C · AFTER RECONFIGURATION" tag={`observed at tick ${v.afterReconfig?.tick}`} snap={v.afterReconfig} tone={tone} highlight />
      </div>

      <div className="verify-grid">
        <div className="verify-block">
          <div className="section-title">
            <span><Icon name="activity" size={13} /> Observed telemetry change · after fault → after reconfiguration</span>
            <span className="section-title__hint">
              harm {fmt(v.afterFault?.harm, 2)} → {fmt(v.afterReconfig?.harm, 2)} (Δ {fmt(-v.harmDelta, 2)})
            </span>
          </div>
          {v.improvements?.length === 0 ? (
            <p className="muted-note">No measured health metric moved beyond its dead-band during the observation window.</p>
          ) : (
            <table className="mini-table">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th>After fault</th>
                  <th>After reconfig</th>
                  <th>Δ observed</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {v.improvements.map((imp) => (
                  <tr key={imp.metric}>
                    <td>{imp.label}</td>
                    <td>{fmt(imp.before, 2)} {imp.unit}</td>
                    <td>{fmt(imp.after, 2)} {imp.unit}</td>
                    <td className={imp.improved ? 'good' : 'bad'}>
                      {imp.delta > 0 ? '+' : ''}
                      {fmt(imp.delta, 2)} {imp.unit}
                    </td>
                    <td>
                      <Chip tone={imp.improved ? 'green' : 'amber'}>{imp.improved ? 'improved' : imp.better === 'lower' ? 'higher — cost/lag' : 'lower — cost/lag'}</Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(improved.length > 0 || regressions.length > 0) && (
            <p className="verify-hint">
              Some signals above the fault-onset snapshot can reflect lagging fault dynamics or configured offsets (load
              shed, payload penalty). The decisive check is against the no-reconfiguration projection below.
            </p>
          )}
        </div>

        <div className="verify-block">
          <div className="section-title">
            <span><Icon name="target" size={13} /> Observed vs no-reconfiguration projection</span>
            <span className="section-title__hint">
              {v.projected ? `selected ${v.projected.candidateId} · horizon ${v.projected.projectionTicks ?? '—'} ticks` : 'no candidate selected'}
            </span>
          </div>
          {vsProj.length === 0 ? (
            <p className="muted-note">No projection comparison available for this run.</p>
          ) : (
            <table className="mini-table">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th>Projected without action</th>
                  <th>Observed with reconfiguration</th>
                  <th>Observed better?</th>
                </tr>
              </thead>
              <tbody>
                {vsProj.slice(0, 7).map((c) => (
                  <tr key={c.metric}>
                    <td>{c.label}</td>
                    <td>{fmt(c.projected, 2)} {c.unit}</td>
                    <td>{fmt(c.observed, 2)} {c.unit}</td>
                    <td>
                      <Chip tone={c.observedBetter ? 'green' : 'neutral'}>{c.observedBetter ? 'yes' : 'no'}</Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ConstraintsNow constraints={v.constraintsNow} />
        </div>

        <div className="verify-block">
          <div className="section-title">
            <span><Icon name="alert" size={13} /> Residual fault records · never erased, never "repaired"</span>
            <span className="section-title__hint">{v.residualFaults?.length || 0} persistent</span>
          </div>
          {v.residualFaults?.length === 0 ? (
            <p className="muted-note">No fault records in the simulation.</p>
          ) : (
            <ul className="residual-list">
              {v.residualFaults.map((f) => (
                <li key={f.faultId}>
                  <div className="residual-list__top">
                    <strong>{f.faultId} · {f.componentShort}</strong>
                    <span>{f.faultType.replace(/_/g, ' ')}</span>
                    <Chip tone={f.activeNow ? 'red' : 'neutral'}>{f.activeNow ? 'active' : 'cycling / off'}</Chip>
                  </div>
                  <div className="residual-list__bar">
                    <span className="residual-list__residual" style={{ width: `${Math.min(100, f.residualPct)}%` }} />
                    <span className="residual-list__mitigated" style={{ width: `${Math.min(100, f.mitigationPct)}%` }} />
                  </div>
                  <div className="residual-list__meta">
                    <span>mitigated {f.mitigationPct}%</span>
                    <span>residual effective magnitude {f.residualPct}%</span>
                    <span>{f.label}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <ul className="verify-notes">
            {(v.notes || []).map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
