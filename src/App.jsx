import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { loadRandomForest, loadStaticData } from './data/loadData.js';
import { STAGE_DEFS } from './controller/AutonomousController.js';
import Landing from './components/Landing.jsx';
import Icon from './components/Icon.jsx';
import {
  clearStoredHistory,
  loadHistory,
  loadLastMission,
  loadPrefs,
  saveHistory,
  saveLastMission,
  savePrefs,
} from './utils/storage.js';

const MissionControl = lazy(() => import('./components/MissionControl.jsx'));

function BootScreen({ error, onRetry }) {
  return (
    <div className="boot-screen">
      <div className="boot-grid" aria-hidden="true" />
      <div className="boot-core">
        <div className="boot-mark">
          <span className="boot-ring" />
          <Icon name="satellite" size={34} />
        </div>
        <p className="eyebrow">SENTINEL · AUTONOMOUS FAULT MANAGEMENT</p>
        <h1>SENTINEL</h1>
        {error ? (
          <>
            <p className="boot-error">
              Mission data could not be loaded. {String(error.message || error)}
            </p>
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              Retry loading
            </button>
          </>
        ) : (
          <>
            <p className="boot-status">
              Loading mission registries, fault rules and the exported Random Forest<span className="boot-dots">…</span>
            </p>
            <div className="boot-bar">
              <span />
            </div>
            <p className="boot-note">Self-contained simulation · all assets served locally</p>
          </>
        )}
      </div>
    </div>
  );
}

function MissionLoading() {
  return (
    <div className="boot-screen">
      <div className="boot-grid" aria-hidden="true" />
      <div className="boot-core">
        <div className="boot-mark">
          <span className="boot-ring" />
          <Icon name="orbit" size={34} />
        </div>
        <p className="eyebrow">ENTERING MISSION CONTROL</p>
        <p className="boot-status">Streaming the active spacecraft model and 3D scene…</p>
        <div className="boot-bar">
          <span />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [staticData, setStaticData] = useState(null);
  const [rfBundle, setRfBundle] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState({ screen: 'landing' });
  const [history, setHistory] = useState(() => loadHistory());
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const [lastMissionId, setLastMissionId] = useState(() => loadLastMission());
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let alive = true;
    setBootError(null);
    Promise.all([loadStaticData(), loadRandomForest()])
      .then(([sd, rf]) => {
        if (!alive) return;
        setStaticData(sd);
        setRfBundle(rf);
      })
      .catch((err) => {
        if (alive) setBootError(err);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handlePrefs = useCallback((patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const enterMission = useCallback((missionId) => {
    const sessionId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    saveLastMission(missionId);
    setLastMissionId(missionId);
    setView({ screen: 'mission', missionId, sessionId });
  }, []);

  const exitMission = useCallback(() => {
    setView({ screen: 'landing' });
  }, []);

  const handleSession = useCallback((session) => {
    setHistory((prev) => {
      const existing = prev.find((item) => item.id === session.id);
      if (
        existing &&
        existing.tick === session.tick &&
        existing.mode === session.mode &&
        existing.reconfigCount === session.reconfigCount &&
        existing.faultCount === session.faultCount &&
        existing.verifyStatus === session.verifyStatus
      ) {
        return prev;
      }
      const next = [session, ...prev.filter((item) => item.id !== session.id)].slice(0, 6);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    clearStoredHistory();
    setHistory([]);
    setToast('Saved simulator history cleared from this browser.');
  }, []);

  const missions = staticData?.missionsDoc?.missions || [];
  const session = useMemo(() => {
    if (view.screen !== 'mission' || !staticData || !rfBundle) return null;
    const mission = missions.find((m) => m.id === view.missionId);
    if (!mission) return null;
    const profile = staticData.telemetryProfiles.profiles[mission.telemetryProfile];
    return {
      mission,
      missionId: mission.id,
      sessionId: view.sessionId,
      bundle: {
        mission,
        profile,
        componentsDoc: staticData.componentsDoc,
        scenarios: staticData.scenarios,
        dependencies: staticData.dependencies,
        constraints: staticData.constraints,
        candidatesDoc: staticData.candidatesDoc,
        simSecondsPerTick: staticData.missionsDoc.simSecondsPerTickAt1x || 60,
      },
      rfBundle,
    };
  }, [view, staticData, rfBundle, missions]);

  if (!staticData || !rfBundle) {
    return <BootScreen error={bootError} onRetry={() => setAttempt((a) => a + 1)} />;
  }

  return (
    <>
      {view.screen === 'mission' && session ? (
        <Suspense fallback={<MissionLoading />}>
          <MissionControl
            key={`${session.missionId}-${session.sessionId}`}
            mission={session.mission}
            bundle={session.bundle}
            rfBundle={session.rfBundle}
            staticData={staticData}
            sessionId={session.sessionId}
            prefs={prefs}
            onPrefs={handlePrefs}
            onExit={exitMission}
            onSession={handleSession}
          />
        </Suspense>
      ) : (
        <Landing
          staticData={staticData}
          rfBundle={rfBundle}
          history={history}
          prefs={prefs}
          lastMissionId={lastMissionId}
          stages={STAGE_DEFS}
          onEnter={enterMission}
          onClearHistory={handleClearHistory}
        />
      )}
      {toast && (
        <div className="global-toast" role="status">
          <Icon name="check" size={15} />
          {toast}
        </div>
      )}
    </>
  );
}
