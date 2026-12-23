import React, { useState } from 'react';
import Icon from './Icon.jsx';
import TelemetryPanel from './TelemetryPanel.jsx';
import PropagationPanel from './PropagationPanel.jsx';
import DiagnosisPanel from './DiagnosisPanel.jsx';
import CandidatesPanel from './CandidatesPanel.jsx';
import VerificationPanel from './VerificationPanel.jsx';
import ActivityFeed from './ActivityFeed.jsx';

export default function BottomDock({
  mission,
  snapshot,
  components,
  rfModel,
  candidatesDoc,
  plotSelection,
  onTogglePlot,
}) {
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState('telemetry');

  const viewed = snapshot.pipeline;
  const hasPipeline = Boolean(viewed?.id);

  const handleTabClick = (id) => {
    if (expanded && tab === id) {
      setExpanded(false);
    } else {
      setTab(id);
      setExpanded(true);
    }
  };

  const badgeFor = (id) => {
    if (id === 'candidates') return viewed?.candidates?.length ? String(viewed.candidates.length) : null;
    if (id === 'verify') {
      if (viewed?.verification?.status) return viewed.verification.status;
      if (viewed?.phase === 'verifying') return 'observing';
      return null;
    }
    if (id === 'propagation') {
      const total =
        (snapshot.propagation?.primary?.length || 0) +
        (snapshot.propagation?.direct?.length || 0) +
        (snapshot.propagation?.secondary?.length || 0) +
        (snapshot.propagation?.mission?.length || 0);
      return total > 0 ? String(total) : null;
    }
    if (id === 'ai' && snapshot.ai && !snapshot.ai.isNominal) return 'anomaly';
    if (id === 'activity') return snapshot.activity?.length ? String(snapshot.activity.length) : null;
    return null;
  };

  const TABS = [
    { id: 'telemetry', label: 'Telemetry', icon: 'activity' },
    { id: 'propagation', label: 'Fault Impact', icon: 'layers' },
    { id: 'ai', label: 'AI Diagnosis', icon: 'brain' },
    { id: 'candidates', label: 'Candidates', icon: 'wrench' },
    { id: 'verify', label: 'Verification', icon: 'shield' },
    { id: 'activity', label: 'Activity', icon: 'terminal' },
  ];

  const activeStage = viewed?.stages?.find((s) => s.status === 'active');

  return (
    <section
      className={`bottom-dock ${expanded ? 'is-expanded' : 'is-collapsed'}`}
      aria-label="Analytics drawer"
    >
      <div className="dock-tabs" role="tablist" aria-label="Mission analytics tabs">
        {TABS.map((t) => {
          const badge = badgeFor(t.id);
          const isActive = expanded && tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`dock-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => handleTabClick(t.id)}
            >
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
              {badge && <em className="dock-tab__badge">{badge}</em>}
            </button>
          );
        })}

        <span className="dock-tabs__hint">
          {hasPipeline
            ? activeStage
              ? `${activeStage.title}`
              : `${viewed.id} · ${viewed.status.replace(/_/g, ' ')}`
            : 'Click Telemetry to expand live graphs'}
        </span>

        <button
          type="button"
          className="dock-expand-btn"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title={expanded ? 'Collapse analytics drawer' : 'Expand analytics drawer'}
        >
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={15} />
          <span>{expanded ? 'Hide' : 'Show'}</span>
        </button>
      </div>

      {expanded && (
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
        </div>
      )}
    </section>
  );
}
