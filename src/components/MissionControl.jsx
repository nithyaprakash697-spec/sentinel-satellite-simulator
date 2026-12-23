import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useGLTF } from '@react-three/drei';
import { AutonomousController } from '../controller/AutonomousController.js';
import { publicUrl } from '../data/publicUrl.js';
import TopBar from './TopBar.jsx';
import ComponentPanel from './ComponentPanel.jsx';
import SceneStage from './SceneStage.jsx';
import InspectorPanel from './InspectorPanel.jsx';
import BottomDock from './BottomDock.jsx';
import Icon from './Icon.jsx';

const MODEL_CACHE_KEYS = [
  'assets/models/earth/earth.glb',
  'assets/models/earth/earth-clouds.glb',
  'assets/models/sun/sun.glb',
  'assets/models/satellites/hubble.glb',
  'assets/models/satellites/voyager.glb',
];

function defaultPlotSelection(mission, profile) {
  const preferred =
    mission.id === 'earth-orbit'
      ? ['sa_power_a', 'battery_soc_pct', 'pointing_error_mas']
      : ['rtg1_power_w', 'power_margin_w', 'pointing_error_deg'];
  const valid = preferred.filter((id) => profile.channels.some((c) => c.id === id && c.plot));
  if (valid.length > 0) return valid;
  return profile.channels.filter((c) => c.plot).slice(0, 3).map((c) => c.id);
}

export default function MissionControl({ mission, bundle, rfBundle, staticData, sessionId, prefs, onPrefs, onExit, onSession }) {
  const controller = useMemo(
    () =>
      new AutonomousController({
        bundle,
        rfBundle,
        seed: 20261224,
        verifyTicks: 8,
        autoPipeline: false,
      }),
    [bundle, rfBundle],
  );
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  const components = useMemo(
    () => staticData.componentsDoc.components.filter((c) => c.mission === mission.id),
    [staticData, mission.id],
  );
  const subsystems = staticData.componentsDoc.subsystems;
  const rfModel = rfBundle.models[mission.id];
  const tickMs = 1000 / (staticData.missionsDoc.tickHz || 4);

  const [paused, setPaused] = useState(false);
  const [selectedId, setSelectedId] = useState(() => components[0]?.id || null);
  const [systemsOpen, setSystemsOpen] = useState(false);
  const [mobileConsoleOpen, setMobileConsoleOpen] = useState(false);
  const [plotSelection, setPlotSelection] = useState(() => defaultPlotSelection(mission, bundle.profile));

  const speed = prefs.speed || 1;
  const quality = prefs.quality || 'MEDIUM';

  const speedRef = useRef(speed);
  const pausedRef = useRef(paused);
  speedRef.current = speed;
  pausedRef.current = paused;

  const selectedComp = components.find((c) => c.id === selectedId) || components[0];

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(200, now - last);
      last = now;
      if (pausedRef.current) return;
      acc += dt * speedRef.current;
      let steps = 0;
      while (acc >= tickMs && steps < 4) {
        acc -= tickMs;
        steps += 1;
        controller.tick();
      }
      if (acc > tickMs) acc = 0;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [controller, tickMs]);

  useEffect(() => {
    if (snapshot.missionLoss) setPaused(true);
  }, [snapshot.missionLoss]);

  useEffect(
    () => () => {
      for (const key of MODEL_CACHE_KEYS) {
        try {
          useGLTF.clear(publicUrl(key));
        } catch {
          /* cache entry may not exist */
        }
      }
    },
    [],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Escape' && systemsOpen) {
        setSystemsOpen(false);
        return;
      }
      if (e.code !== 'Space') return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (['input', 'select', 'textarea', 'button', 'a'].includes(tag) || e.target?.isContentEditable) return;
      e.preventDefault();
      setPaused((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [systemsOpen]);

  const summaryRef = useRef(null);
  summaryRef.current = {
    id: sessionId,
    missionId: mission.id,
    tick: snapshot.tick,
    simTime: snapshot.simTime,
    mode: snapshot.mode,
    faultCount: snapshot.faults.length,
    activeFaultCount: snapshot.faults.filter((f) => f.activeNow).length,
    reconfigCount: snapshot.reconfigs.length,
    verifyStatus: snapshot.pipeline?.verification?.status || (snapshot.pipeline?.id ? 'observing' : null),
    savedAt: Date.now(),
  };
  const summaryKey = `${summaryRef.current.mode}|${summaryRef.current.faultCount}|${summaryRef.current.reconfigCount}|${summaryRef.current.verifyStatus}`;
  const lastSaveRef = useRef({ key: '', at: 0 });
  useEffect(() => {
    const now = Date.now();
    if (summaryKey !== lastSaveRef.current.key || now - lastSaveRef.current.at > 3000) {
      lastSaveRef.current = { key: summaryKey, at: now };
      onSession({ ...summaryRef.current, savedAt: now });
    }
  }, [summaryKey, snapshot.tick, onSession]);
  useEffect(
    () => () => {
      if (summaryRef.current) onSession({ ...summaryRef.current, savedAt: Date.now() });
    },
    [onSession],
  );

  const handleTogglePause = useCallback(() => setPaused((p) => !p), []);
  const handleReset = useCallback(() => {
    controller.reset();
    setPaused(false);
  }, [controller]);

  const handleInject = useCallback(
    (form) => {
      try {
        controller.injectFault(form);
      } catch (err) {
        console.error('Fault injection failed', err);
      }
    },
    [controller],
  );

  const handleRunReconfig = useCallback(() => {
    controller.runReconfigurationAnalysis();
  }, [controller]);

  const handleImplementReconfig = useCallback(() => {
    controller.implementSelectedReconfiguration();
  }, [controller]);

  const handleTogglePlot = useCallback((id) => {
    setPlotSelection((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }, []);

  const handleQuality = useCallback((q) => onPrefs({ quality: q }), [onPrefs]);
  const handleSpeed = useCallback((s) => onPrefs({ speed: s }), [onPrefs]);

  if (!selectedComp) {
    return (
      <div className="mission-error">
        <Icon name="alert" size={24} />
        <h2>No component registry found for {mission.spacecraft}.</h2>
        <button type="button" className="btn btn-primary" onClick={onExit}>
          Back to Missions
        </button>
      </div>
    );
  }

  return (
    <div className={`mission-shell mission-shell--${mission.id}`}>
      <TopBar
        mission={mission}
        snapshot={snapshot}
        paused={paused}
        onTogglePause={handleTogglePause}
        speed={speed}
        onSpeedChange={handleSpeed}
        onReset={handleReset}
        quality={quality}
        onQualityChange={handleQuality}
        onExit={onExit}
      />

      <div className="mission-grid mission-grid--redesign">
        <main className="mission-center">
          <SceneStage
            mission={mission}
            snapshot={snapshot}
            components={components}
            selectedId={selectedComp.id}
            onSelect={setSelectedId}
            quality={quality}
            onReset={handleReset}
            onOpenSystems={() => setSystemsOpen((v) => !v)}
            systemsOpen={systemsOpen}
          />
          <BottomDock
            mission={mission}
            snapshot={snapshot}
            components={components}
            rfModel={rfModel}
            candidatesDoc={staticData.candidatesDoc}
            plotSelection={plotSelection}
            onTogglePlot={handleTogglePlot}
          />
        </main>

        <InspectorPanel
          mission={mission}
          snapshot={snapshot}
          components={components}
          subsystems={subsystems}
          profile={bundle.profile}
          scenarios={staticData.scenarios}
          selectedId={selectedComp.id}
          onSelect={setSelectedId}
          onInject={handleInject}
          onRunReconfig={handleRunReconfig}
          onImplementReconfig={handleImplementReconfig}
          mobileOpen={mobileConsoleOpen}
          onMobileClose={() => setMobileConsoleOpen(false)}
        />

        <button
          type="button"
          className="mobile-console-fab"
          onClick={() => setMobileConsoleOpen(true)}
        >
          <Icon name="wrench" size={16} />
          <span>Mission Console</span>
        </button>
      </div>

      <ComponentPanel
        open={systemsOpen}
        onClose={() => setSystemsOpen(false)}
        components={components}
        subsystems={subsystems}
        snapshot={snapshot}
        selectedId={selectedComp.id}
        onSelect={setSelectedId}
      />
    </div>
  );
}
