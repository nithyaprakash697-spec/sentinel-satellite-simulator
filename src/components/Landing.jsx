import React, { useEffect, useMemo, useRef, useState } from 'react';
import { publicUrl } from '../data/publicUrl.js';
import Icon from './Icon.jsx';

const HARDWARE = {
  'earth-orbit': [
    'No propulsion hardware — orbital path is never changed by ADCS faults',
    'Dual solar arrays + scaled 1,600 Wh battery bank',
    'Reaction wheels & Fine Guidance Sensors steer attitude only',
  ],
  'deep-space': [
    '3 × MHW-RTG radioisotope generators — no solar arrays, no battery',
    'Hydrazine thrusters + trajectory-correction motor for the cruise path',
    'No reaction wheels — gyros, tracker and attitude jets',
  ],
};

const MODE_LABEL = {
  NOMINAL: 'Nominal',
  DEGRADED: 'Degraded',
  'SAFE MODE': 'Safe mode',
  'MISSION LOSS': 'Mission loss',
};

function StarfieldBackdrop() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let raf = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars = [];
    let meteor = null;
    let nextMeteor = 1800;

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(320, rect.width);
      h = Math.max(480, rect.height);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(260, Math.round((w * h) / 7200));
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.3 + Math.random() * 1.25,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 1.5,
        tint: Math.random() < 0.18 ? '#9bdcff' : Math.random() < 0.12 ? '#ffd9a8' : '#ffffff',
      }));
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement);

    let last = performance.now();
    const draw = (now) => {
      const dt = Math.min(48, now - last);
      last = now;
      const t = now / 1000;
      ctx.clearRect(0, 0, w, h);
      // subtle nebula washes
      const g1 = ctx.createRadialGradient(w * 0.76, h * 0.22, 0, w * 0.76, h * 0.22, Math.max(w, h) * 0.55);
      g1.addColorStop(0, 'rgba(70, 92, 255, 0.2)');
      g1.addColorStop(0.5, 'rgba(36, 30, 120, 0.08)');
      g1.addColorStop(1, 'rgba(5, 8, 22, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);
      const g2 = ctx.createRadialGradient(w * 0.12, h * 0.78, 0, w * 0.12, h * 0.78, Math.max(w, h) * 0.5);
      g2.addColorStop(0, 'rgba(0, 190, 220, 0.12)');
      g2.addColorStop(1, 'rgba(5, 8, 22, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);

      for (const s of stars) {
        const a = reduced ? 0.7 : 0.38 + 0.55 * Math.abs(Math.sin(t * s.speed + s.phase));
        ctx.globalAlpha = a;
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (!reduced) {
        if (!meteor) {
          nextMeteor -= dt;
          if (nextMeteor <= 0) {
            meteor = { x: w * (0.25 + Math.random() * 0.6), y: h * (0.05 + Math.random() * 0.3), vx: -420 - Math.random() * 220, vy: 210 + Math.random() * 120, life: 0, max: 0.85 + Math.random() * 0.4 };
            nextMeteor = 3800 + Math.random() * 5200;
          }
        } else {
          meteor.life += dt / 1000;
          const px = meteor.x + meteor.vx * meteor.life;
          const py = meteor.y + meteor.vy * meteor.life;
          const k = 1 - meteor.life / meteor.max;
          if (k <= 0) {
            meteor = null;
          } else {
            const grad = ctx.createLinearGradient(px, py, px - meteor.vx * 0.12, py - meteor.vy * 0.12);
            grad.addColorStop(0, `rgba(190, 235, 255, ${0.85 * k})`);
            grad.addColorStop(1, 'rgba(120, 200, 255, 0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - meteor.vx * 0.12, py - meteor.vy * 0.12);
            ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  return <canvas ref={canvasRef} className="landing-stars" aria-hidden="true" />;
}

function TiltCard({ children, className = '', onClick, as = 'article' }) {
  const ref = useRef(null);
  const handleMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-py * 6).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(px * 8).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`);
  };
  const handleLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };
  const Tag = as;
  return (
    <Tag ref={ref} className={`tilt-card ${className}`} onMouseMove={handleMove} onMouseLeave={handleLeave} onClick={onClick}>
      {children}
    </Tag>
  );
}

function MissionCard({ mission, rfModel, historyCount, isLast, onEnter, index }) {
  const accent = mission.accent || '#5cecff';
  const isEarth = mission.id === 'earth-orbit';
  const evalData = rfModel?.evaluation || {};
  const training = rfModel?.training || {};
  const hardware = HARDWARE[mission.id] || [];
  const modelLine = isEarth
    ? `${mission.orbit.altitudeKm} km · ${mission.orbit.inclinationDeg}° inclination`
    : 'Illustrative cruise path · not ephemeris';

  return (
    <TiltCard className={`mission-card mission-card--${isEarth ? 'earth' : 'deep'}`} as="article">
      <div className="mission-card__glow" style={{ '--accent': accent }} aria-hidden="true" />
      <div className="mission-card__media">
        <img src={publicUrl(mission.previewImage)} alt={`${mission.spacecraft} 3D preview`} loading="lazy" />
        <div className="mission-card__scan" aria-hidden="true" />
        <div className="mission-card__chip">{mission.scenario}</div>
        <div className="mission-card__chip mission-card__chip--right">{modelLine}</div>
        <div className="mission-card__index">0{index + 1}</div>
        {isLast && <div className="mission-card__resume">LAST FLOWN</div>}
      </div>

      <div className="mission-card__body">
        <div className="mission-card__heading">
          <div>
            <p className="eyebrow" style={{ color: accent }}>
              {mission.eyebrow}
            </p>
            <h3>{mission.name}</h3>
            <p className="mission-card__craft">
              <Icon name={isEarth ? 'globe' : 'orbit'} size={15} />
              {mission.spacecraft}
            </p>
          </div>
          <span className="mission-card__tag">&ldquo;{mission.tagline}&rdquo;</span>
        </div>

        <p className="mission-card__desc">{mission.description}</p>

        <dl className="mission-facts">
          {mission.missionFacts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mission-card__hardware">
          <span className="mini-label">
            <Icon name="shield" size={12} /> Hardware truth for this spacecraft
          </span>
          <ul>
            {hardware.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        <div className="mission-card__model">
          <span>
            <Icon name="brain" size={13} /> Onboard classifier · {training.nEstimators ?? 90} trees · {rfModel?.nFeatures ?? '—'} inputs
          </span>
          <span className="mission-card__metrics">
            synthetic hold-out acc <b>{(evalData.accuracy * 100).toFixed(1)}%</b> · macro-F1{' '}
            <b>{(evalData.macroF1 * 100).toFixed(1)}%</b>
          </span>
        </div>

        <div className="mission-card__actions">
          <button type="button" className="btn btn-primary btn-lg" style={{ '--btn-accent': accent }} onClick={() => onEnter(mission.id)}>
            {isLast ? 'Resume mission control' : 'Enter mission control'}
            <Icon name="arrowRight" size={17} />
          </button>
          <span className="mission-card__sessions">
            {historyCount > 0 ? `${historyCount} saved session${historyCount === 1 ? '' : 's'} in this browser` : 'No saved sessions yet'}
          </span>
        </div>
      </div>
    </TiltCard>
  );
}

export default function Landing({ staticData, rfBundle, history, lastMissionId, stages, onEnter, onClearHistory }) {
  const missions = staticData.missionsDoc.missions;
  const components = staticData.componentsDoc.components;
  const scenarios = staticData.scenarios;
  const [showAllFaults, setShowAllFaults] = useState(false);

  const stats = useMemo(() => {
    const faultPairs = components.reduce((n, c) => n + (c.faults?.length || 0), 0);
    const rules = scenarios.effectRules?.length ?? 0;
    const trees = rfBundle.models['earth-orbit']?.training?.nEstimators ?? 90;
    return {
      missions: missions.length,
      components: components.length,
      faultPairs,
      rules,
      trees,
      stages: stages.length,
      modes: staticData.missionsDoc ? 4 : 4,
    };
  }, [components, scenarios, rfBundle, missions, stages]);

  const rulebook = useMemo(() => {
    const list = [];
    for (const comp of components) {
      for (const f of comp.faults || []) list.push({ comp, fault: f });
    }
    return list;
  }, [components]);

  return (
    <div className="landing">
      <StarfieldBackdrop />
      <div className="landing-vignette" aria-hidden="true" />

      <header className="landing-nav">
        <a className="brand" href="#top" aria-label="SENTINEL home">
          <span className="brand__mark">
            <Icon name="satellite" size={20} />
          </span>
          <span className="brand__text">
            <strong>SENTINEL</strong>
            <small>Autonomous fault management simulator</small>
          </span>
        </a>
        <nav className="landing-nav__links" aria-label="Sections">
          <a href="#pipeline">How it heals</a>
          <a href="#missions">Missions</a>
          <a href="#sessions">Saved sessions</a>
          <a href="#faultbook">Fault book</a>
        </nav>
        <span className="nav-badge">
          <span className="dot dot--green" /> SYNTHETIC DEMO · NO BACKEND
        </span>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero__copy">
            <p className="eyebrow">
              <span className="pulse-dot" /> SPACECRAFT FAULT INJECTION · PROPAGATION · AUTONOMOUS RECONFIGURATION
            </p>
            <h1>
              When hardware fails, <span className="grad-text">the mission doesn&rsquo;t have to.</span>
            </h1>
            <p className="hero__lead">
              Fly Hubble in low Earth orbit or Voyager 1 on an illustrative interstellar cruise. Inject realistic
              faults, watch consequences cascade through a spacecraft-specific dependency graph, let an exported
              Random Forest read live rolling telemetry statistics, then watch SENTINEL screen reconfiguration
              candidates for safety before touching the simulation.
            </p>
            <div className="hero__cta">
              <a className="btn btn-primary btn-lg" href="#missions">
                <Icon name="orbit" size={18} />
                Choose a mission
              </a>
              {lastMissionId && (
                <button type="button" className="btn btn-ghost btn-lg" onClick={() => onEnter(lastMissionId)}>
                  <Icon name="play" size={15} />
                  Resume {lastMissionId === 'deep-space' ? 'Voyager' : 'Hubble'}
                </button>
              )}
            </div>
            <dl className="hero__stats">
              <div>
                <dt>Missions</dt>
                <dd>{stats.missions}</dd>
              </div>
              <div>
                <dt>Components</dt>
                <dd>{stats.components}</dd>
              </div>
              <div>
                <dt>Fault scenarios</dt>
                <dd>{stats.faultPairs}</dd>
              </div>
              <div>
                <dt>Response stages</dt>
                <dd>{stats.stages}</dd>
              </div>
            </dl>
          </div>

          <div className="hero__visual" aria-hidden="true">
            <div className="holo-card">
              <div className="holo-card__bar">
                <span>SENTINEL / LIVE DEMO PREVIEW</span>
                <span className="holo-card__rec">
                  <span className="dot dot--red" /> SIMULATED
                </span>
              </div>
              <div className="holo-card__img">
                <img src={publicUrl('assets/backgrounds/preview-hubble.png')} alt="" />
                <span className="holo-chip holo-chip--tl">HUBBLE · LEO</span>
                <span className="holo-chip holo-chip--br">7,672 tris · 5 materials</span>
              </div>
              <div className="holo-card__img holo-card__img--small">
                <img src={publicUrl('assets/backgrounds/preview-voyager.png')} alt="" />
                <span className="holo-chip holo-chip--tl">VOYAGER · CRUISE</span>
                <span className="holo-chip holo-chip--br">20,390 tris · 4 meshes</span>
              </div>
              <div className="holo-card__flow">
                {stages.slice(0, 5).map((s, i) => (
                  <React.Fragment key={s.id}>
                    <span>{s.label}</span>
                    {i < 4 && <Icon name="chevronRight" size={11} />}
                  </React.Fragment>
                ))}
                <span className="muted">…</span>
              </div>
            </div>
            <div className="hero__orbit-ring" />
          </div>
        </section>

        <section className="pipeline-section" id="pipeline">
          <div className="section-head">
            <p className="eyebrow">THE AUTONOMOUS RESPONSE LOOP</p>
            <h2>Eight stages from anomaly to verified recovery.</h2>
            <p>
              Every stage is executed in the browser on the live simulated spacecraft. Reconfiguration never erases a
              fault record or claims failed hardware is repaired — it only reduces consequences, and VERIFY compares
              real observed telemetry before claiming success.
            </p>
          </div>
          <ol className="pipeline-grid">
            {stages.map((stage, i) => (
              <li key={stage.id} className="pipeline-card">
                <span className="pipeline-card__num">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <h3>{stage.label}</h3>
                  <strong>{stage.title}</strong>
                  <p>{stage.description}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="section-note">
            <Icon name="alert" size={13} />
            Honesty by design: the classifier is a Random Forest trained on synthetic simulator data, not flight
            telemetry. Training metrics below are synthetic hold-out scores, not real-flight accuracy.
          </p>
        </section>

        <section className="missions-section" id="missions">
          <div className="section-head">
            <p className="eyebrow">SELECT MISSION</p>
            <h2>Two spacecraft. Two very different physics envelopes.</h2>
            <p>
              Each mission loads only its own 3D model, component registry, fault rules, telemetry channels and
              Random Forest. Hardware that does not exist on a spacecraft is never offered as a candidate.
            </p>
          </div>
          <div className="mission-grid">
            {missions.map((m, i) => (
              <MissionCard
                key={m.id}
                mission={m}
                rfModel={rfBundle.models[m.id]}
                historyCount={history.filter((h) => h.missionId === m.id).length}
                isLast={lastMissionId === m.id}
                onEnter={onEnter}
                index={i}
              />
            ))}
          </div>
        </section>

        <section className="sessions-section" id="sessions">
          <div className="section-head section-head--row">
            <div>
              <p className="eyebrow">LOCAL SESSION LOG</p>
              <h2>Saved flights in this browser.</h2>
              <p>Session summaries are stored in localStorage only — nothing leaves this device.</p>
            </div>
            {history.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClearHistory}>
                <Icon name="x" size={14} /> Clear saved history
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <div className="empty-panel">
              <Icon name="terminal" size={20} />
              <p>No saved simulator sessions yet. Enter a mission, run the clock and inject a fault to begin.</p>
            </div>
          ) : (
            <ul className="session-list">
              {history.map((h) => (
                <li key={h.id} className="session-item">
                  <span className="session-item__mission">{h.missionId === 'deep-space' ? 'VOYAGER' : 'HUBBLE'}</span>
                  <span className={`mode-badge mode-badge--${String(h.mode || '').toLowerCase().replace(/\s+/g, '-')}`}>
                    {MODE_LABEL[h.mode] || h.mode}
                  </span>
                  <span className="session-item__metric">
                    tick <b>{h.tick}</b>
                  </span>
                  <span className="session-item__metric">
                    faults <b>{h.faultCount}</b>
                  </span>
                  <span className="session-item__metric">
                    reconfigs <b>{h.reconfigCount}</b>
                  </span>
                  <span className="session-item__metric">
                    verify <b>{h.verifyStatus || '—'}</b>
                  </span>
                  <span className="session-item__time">{h.savedAt ? new Date(h.savedAt).toLocaleTimeString() : ''}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEnter(h.missionId)}>
                    New run <Icon name="arrowRight" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="faultbook-section" id="faultbook">
          <div className="section-head section-head--row">
            <div>
              <p className="eyebrow">JSON-DRIVEN CONTENT</p>
              <h2>The fault book that drives the simulation.</h2>
              <p>
                {stats.components} components · {stats.faultPairs} component-fault pairs · {stats.rules} conditional
                effect rules · {stats.trees} trees per mission · {stats.modes} operating modes. Every entry below is
                read from editable JSON at runtime.
              </p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAllFaults((v) => !v)}>
              {showAllFaults ? 'Collapse list' : `Show all ${stats.faultPairs} pairs`}
            </button>
          </div>
          <div className="faultbook-tags">
            {(showAllFaults ? rulebook : rulebook.slice(0, 14)).map(({ comp, fault }) => (
              <span key={`${comp.id}-${fault.type}`} className={`fault-tag fault-tag--${comp.mission === 'earth-orbit' ? 'earth' : 'deep'}`}>
                <b>{comp.shortName}</b> {fault.label}
                <em>{fault.type}</em>
              </span>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div>
          <strong>SENTINEL</strong> — independent, educational autonomous spacecraft fault-management simulator.
        </div>
        <div>
          3D models: NASA 3D Resources (Hubble Space Telescope, Voyager Probe, Earth, Sun) — NASA does not endorse this
          simulator. ML classifier trained offline on synthetic simulation rows. No paid APIs, no backend, no live
          telemetry.
        </div>
      </footer>
    </div>
  );
}
