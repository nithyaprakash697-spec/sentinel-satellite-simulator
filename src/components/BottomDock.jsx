import React, { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import PipelineStepper from './PipelineStepper.jsx';
import TelemetryPanel from './TelemetryPanel.jsx';
import PropagationPanel from './PropagationPanel.jsx';
import DiagnosisPanel from './DiagnosisPanel.jsx';
import CandidatesPanel from './CandidatesPanel.jsx';
import VerificationPanel from './VerificationPanel.jsx';
import ActivityFeed from './ActivityFeed.jsx';
import PipelineTracePanel from './PipelineTracePanel.jsx';

export default function BottomDock({
  mission,
  snapshot,
  components,
  rfModel,
  candidatesDoc,
  plotSelection,
  onTogglePlot,
}) {
  const [tab, setTab] = useState('telemetry');
  const [pinnedId, setPinnedId] = useState(null);
  const [focusStageId, setFocusStageId] = useState(null);

  const pipelines = snapshot.pipelines || [];
  const latestId = snapshot.pipeline?.id || null;
  const activeId = snapshot.activePipelineId || null;

  // Follow the newest response plan automatically whenever a new one starts.
  useEffect(() => {
    setPinnedId(null);
  }, [latestId]);

  const viewId = pinnedId || latestId;
  const viewed = pipelines.find((p) => p.id === viewId) || snapshot.pipeline;
  const hasPipeline = Boolean(viewed?.id);

  const handleStageClick = (stageId) => {
    setFocusStageId(stageId);
    setTab('trace');
    window.setTimeout(() => {
      document.getElementById(`trace-stage-${stageId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 40);
  };

  const badgeFor = (id) => {
    if (id === 'candidates') return viewed?.candidates?.length ? String(viewed.candidates.length) : null;
    if (id === 'verify') {
      if (viewed?.verification?.status) return viewed.verification.status;
      if (hasPipeline) return 'observing';
      return null;
    }
    if (id === 'propagation') {
      const total = snapshot.propagation?.primary?.length
        ? (snapshot.propagation.primary.length || 0) +
          (snapshot.propagation.direct?.length || 0) +
          (snapshot.propagation.secondary?.length || 0) +
          (snapshot.propagation.mission?.length || 0)
        : 0;
      return total > 0 ? String(total) : null;
    }
    if (id === 'ai' && snapshot.ai && !snapshot.ai.isNominal) return 'anomaly';
    if (id === 'activity') return snapshot.activity?.length ? String(snapshot.activity.length) : null;
    return null;
  };

  const TABS = [
    { id: 'telemetry', label: 'Telemetry', icon: 'activity' },
    { id: 'propagation', label: 'Propagation', icon: 'layers' },
    { id: 'ai', label: 'AI Diagnosis', icon: 'brain' },
    { id: 'candidates', label: 'Candidates', icon: 'wrench' },
    { id: 'verify', label: 'Verify', icon: 'shield' },
    { id: 'activity', label: 'Activity', icon: 'terminal' },
    { id: 'trace', label: 'Pipeline trace', icon: 'cpu' },
  ];

  return (
    <section className="bottom-dock" aria-label="Telemetry and autonomous pipeline">
      <PipelineStepper
        pipeline={viewed}
        pipelines={pipelines}
        viewId={viewId}
        onViewId={(id) => setPinnedId(id)}
        activePipelineId={activeId}
        onStageClick={handleStageClick}
      />

      <div className="dock-tabs" role="tablist" aria-label="Mission control panels">
        {TABS.map((t) => {
          const badge = badgeFor(t.id);
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`dock-tab ${tab === t.id ? 'is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
              {badge && <em className="dock-tab__badge">{badge}</em>}
            </button>
          );
        })}
        <span className="dock-tabs__hint">
          {hasPipeline ? `viewing ${viewed.id} · ${viewed.status}` : 'baseline warmed · pipeline armed'}
        </span>
      </div>

      <div className="dock-body" role="tabpanel">
        {tab === 'telemetry' && (
          <TelemetryPanel snapshot={snapshot} plotSelection={plotSelection} onTogglePlot={onTogglePlot} />
        )}
        {tab === 'propagation' && <PropagationPanel mission={mission} snapshot={snapshot} />}
        {tab === 'ai' && (
          <DiagnosisPanel mission={mission} snapshot={snapshot} rfModel={rfModel} components={components} />
        )}
        {tab === 'candidates' && (
          <CandidatesPanel mission={mission} snapshot={snapshot} pipeline={viewed} candidatesDoc={candidatesDoc} />
        )}
        {tab === 'verify' && <VerificationPanel mission={mission} snapshot={snapshot} pipeline={viewed} />}
        {tab === 'activity' && <ActivityFeed snapshot={snapshot} />}
        {tab === 'trace' && (
          <PipelineTracePanel
            mission={mission}
            snapshot={snapshot}
            pipeline={viewed}
            viewId={viewed?.id}
            onViewId={(id) => setPinnedId(id)}
            focusStageId={focusStageId}
          />
        )}
      </div>
    </section>
  );
}
