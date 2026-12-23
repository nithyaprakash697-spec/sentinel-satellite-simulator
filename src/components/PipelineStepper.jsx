import React from 'react';
import Icon from './Icon.jsx';
import { statusLabel } from './ui.jsx';

const STAGE_ICON = {
  done: 'check',
  warning: 'alert',
  active: 'clock',
  skipped: 'chevronRight',
};

export default function PipelineStepper({ pipeline, pipelines = [], viewId, onViewId, activePipelineId, onStageClick }) {
  const hasPipeline = Boolean(pipeline?.id);
  const stages = pipeline?.stages || [];
  const completed = stages.filter((s) => ['done', 'warning', 'skipped'].includes(s.status)).length;
  const total = stages.length || 8;
  const viewingOld = pipeline?.id && activePipelineId && pipeline.id !== activePipelineId;

  return (
    <div className="pipeline-stepper">
      <div className="pipeline-stepper__meta">
        <div className="pipeline-stepper__title">
          <span className="eyebrow">AUTONOMOUS RESPONSE</span>
          {hasPipeline ? (
            <div className="pipeline-stepper__id">
              <strong>{pipeline.id}</strong>
              <span className={`chip chip--${
                pipeline.status === 'verified'
                  ? 'green'
                  : pipeline.status === 'held'
                    ? 'cyan'
                    : pipeline.status === 'blocked'
                      ? 'red'
                      : pipeline.status === 'partial'
                        ? 'amber'
                        : 'violet'
              }`}>
                {statusLabel(pipeline.status)}
              </span>
              {pipeline.phase === 'verifying' && (
                <span className="pipeline-stepper__countdown">
                  <span className="dot dot--amber pulse" /> observing · due tick {pipeline.verifyDueTick}
                </span>
              )}
              {viewingOld && <span className="chip chip--neutral">viewing history</span>}
            </div>
          ) : (
            <div className="pipeline-stepper__id">
              <strong>STANDBY</strong>
              <span className="pipeline-stepper__countdown">inject a fault to trigger DETECT → VERIFY</span>
            </div>
          )}
        </div>

        {pipelines.length > 0 && (
          <label className="pipeline-stepper__picker">
            <span>Plan</span>
            <select value={viewId || pipeline?.id || ''} onChange={(e) => onViewId(e.target.value)} aria-label="View pipeline run">
              {[...pipelines].reverse().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id} · {p.status} · tick {p.startedTick}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <ol className="pipeline-steps" aria-label="Autonomous pipeline stages">
        {stages.map((stage, i) => {
          const icon = STAGE_ICON[stage.status];
          return (
            <li key={stage.id} className={`pipeline-step pipeline-step--${stage.status}`}>
              <button
                type="button"
                className="pipeline-step__btn"
                onClick={() => onStageClick?.(stage.id)}
                title={stage.detail || stage.title}
              >
                <span className="pipeline-step__num">
                  {icon ? <Icon name={icon} size={13} strokeWidth={2.4} /> : String(i + 1).padStart(2, '0')}
                </span>
                <span className="pipeline-step__text">
                  <strong>{stage.label}</strong>
                  <small>{stage.status === 'pending' ? 'waiting' : statusLabel(stage.status)}</small>
                </span>
              </button>
              {i < stages.length - 1 && <span className="pipeline-step__link" aria-hidden="true" />}
            </li>
          );
        })}
        {!hasPipeline && (
          <li className="pipeline-idle-note">
            {total} stages armed · warm baseline tick {pipeline?.startedTick ?? '—'} · classifier &amp; safety projection ready
          </li>
        )}
      </ol>
    </div>
  );
}
