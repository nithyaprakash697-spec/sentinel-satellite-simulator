import React from 'react';
import Icon from './Icon.jsx';
import { Chip, fmt, statusLabel } from './ui.jsx';

function toneFor(status) {
  if (status === 'done' || status === 'verified' || status === 'held') return 'green';
  if (status === 'warning' || status === 'partial') return 'amber';
  if (status === 'active' || status === 'verifying') return 'violet';
  if (status === 'skipped') return 'neutral';
  return 'red';
}

export default function PipelineTracePanel({ mission, snapshot, pipeline, viewId, onViewId, focusStageId }) {
  const pipelines = snapshot.pipelines || [];

  if (!pipeline?.id) {
    return (
      <div className="trace-preflight">
        <div className="preflight-hero">
          <span className="preflight-hero__icon"><Icon name="terminal" size={22} /></span>
          <div>
            <h3>Pipeline trace is standing by</h3>
            <p>
              The simulation warm-started {snapshot.tick} nominal ticks so the rolling telemetry window is full before
              any fault. Inject a fault in the inspector; on the next tick SENTINEL writes a decision trace here for
              each of the eight stages, including the exact Random Forest votes, propagation counts, candidate
              rejections, selected action and verification outcome.
            </p>
          </div>
        </div>
        <div className="trace-facts">
          <div><span className="mini-label">MODEL</span><b>{mission.shortName} · Random Forest {snapshot.modelMeta.nTrees} trees</b><small>{snapshot.modelMeta.nFeatures} features from {snapshot.analysis?.windowSize} × {snapshot.analysis?.perChannel?.length} channels × 8 stats</small></div>
          <div><span className="mini-label">WARM BASELINE</span><b>Tick {snapshot.baseline.tick} · {snapshot.baseline.mode}</b><small>harm index {fmt(snapshot.baseline.harm, 2)} · AI reads “{snapshot.baseline.keyTelemetry ? snapshot.ai?.predictedLabel : '—'}”</small></div>
          <div><span className="mini-label">VERIFY WINDOW</span><b>8 ticks after implementation</b><small>before-fault · after-fault · after-reconfiguration comparison</small></div>
        </div>
        <p className="preflight-note">
          <Icon name="layers" size={12} /> Every stage is computed live in JavaScript from the exported model and editable JSON rules.
          Nothing in this trace is pre-scripted.
        </p>
      </div>
    );
  }

  return (
    <div className="trace-panel">
      <div className="trace-layout">
        <div className="trace-main">
          <div className="trace-head">
            <div>
              <span className="mini-label">DECISION TRACE · {pipeline.id}</span>
              <h3>
                {pipeline.startedTick} → {pipeline.completedTick ?? pipeline.verifyDueTick ?? snapshot.tick}{' '}
                <span>ticks</span>
              </h3>
            </div>
            <div className="trace-head__tags">
              {pipeline.faultLabels.map((f) => (
                <Chip key={f.faultId} tone="red" icon="zap">
                  {f.faultId} {f.componentShort} · {f.label} · {f.severity}
                </Chip>
              ))}
              <Chip tone={pipeline.status === 'verified' || pipeline.status === 'held' ? 'green' : pipeline.status === 'blocked' ? 'red' : 'violet'}>
                {statusLabel(pipeline.status)}
              </Chip>
            </div>
          </div>

          <ol className="trace-stages">
            {pipeline.stages.map((stage, i) => (
              <li
                key={stage.id}
                id={`trace-stage-${stage.id}`}
                className={`trace-stage trace-stage--${stage.status} ${focusStageId === stage.id ? 'is-focused' : ''}`}
              >
                <div className="trace-stage__rail">
                  <span className="trace-stage__num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="trace-stage__line" />
                </div>
                <div className="trace-stage__body">
                  <div className="trace-stage__head">
                    <strong>{stage.label}</strong>
                    <span className="trace-stage__sub">{stage.title}</span>
                    <Chip tone={toneFor(stage.status)}>{statusLabel(stage.status)}</Chip>
                    {stage.tick !== null && <span className="trace-stage__tick">tick {stage.tick}</span>}
                  </div>
                  <p className="trace-stage__detail">{stage.detail}</p>
                  {stage.id === 'CLASSIFY' && stage.data?.topFeatures?.length > 0 && (
                    <div className="trace-stage__extra">
                      {stage.data.topFeatures.slice(0, 4).map((f) => (
                        <code key={f.index}>
                          {f.featureLabel} = {fmt(f.normalizedValue, 3)}
                        </code>
                      ))}
                    </div>
                  )}
                  {stage.id === 'SELECT' && stage.data?.projectedFinal && (
                    <div className="trace-stage__extra">
                      <code>projected harm {fmt(stage.data.harmBefore, 2)} → {fmt(stage.data.harmAfter, 2)}</code>
                      <code>utility {fmt(stage.data.utility, 2)}</code>
                      <code>score {fmt(stage.data.score, 2)}</code>
                      <code>risk {fmt(stage.data.risk, 2)}</code>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>

        <aside className="trace-history">
          <span className="mini-label">PLAN HISTORY · {pipelines.length}</span>
          <ul>
            {[...pipelines].reverse().map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`trace-history__item ${p.id === pipeline.id ? 'is-active' : ''}`}
                  onClick={() => onViewId(p.id)}
                >
                  <span className="trace-history__top">
                    <strong>{p.id}</strong>
                    <Chip tone={p.status === 'verified' || p.status === 'held' ? 'green' : p.status === 'blocked' ? 'red' : 'violet'}>
                      {statusLabel(p.status)}
                    </Chip>
                  </span>
                  <span className="trace-history__meta">
                    tick {p.startedTick}{p.completedTick ? ` → ${p.completedTick}` : ' → observing'}
                  </span>
                  <span className="trace-history__faults">
                    {p.faultLabels.map((f) => `${f.componentShort} ${f.faultType}`).join(', ')}
                  </span>
                  <span className="trace-history__selection">
                    {p.selected ? `→ ${p.selected.shortLabel || p.selected.label}` : '→ no feasible candidate'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
