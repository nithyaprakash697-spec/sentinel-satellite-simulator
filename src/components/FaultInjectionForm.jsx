import React, { useEffect, useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { Chip } from './ui.jsx';

export default function FaultInjectionForm({ components, subsystems, selectedId, onSelect, scenarios, onInject, disabled }) {
  const [subsystem, setSubsystem] = useState(null);
  const [componentId, setComponentId] = useState(null);
  const [faultType, setFaultType] = useState('');
  const [severity, setSeverity] = useState('moderate');
  const [trigger, setTrigger] = useState('immediate');
  const [lastInjected, setLastInjected] = useState(null);

  const subsystemIds = useMemo(() => {
    const seen = [];
    for (const c of components) if (!seen.includes(c.subsystem)) seen.push(c.subsystem);
    return seen;
  }, [components]);

  // Keep the form in sync with the component selected in the list / 3D scene.
  useEffect(() => {
    if (!selectedId) return;
    const comp = components.find((c) => c.id === selectedId);
    if (!comp) return;
    setSubsystem(comp.subsystem);
    setComponentId(comp.id);
    setFaultType(comp.faults?.[0]?.type || '');
    setLastInjected(null);
  }, [selectedId, components]);

  const subsystemComponents = useMemo(
    () => components.filter((c) => c.subsystem === subsystem),
    [components, subsystem],
  );
  const component = components.find((c) => c.id === componentId) || subsystemComponents[0] || null;
  const faults = component?.faults || [];
  const selectedFault = faults.find((f) => f.type === faultType) || faults[0] || null;

  const handleSubsystem = (value) => {
    setSubsystem(value);
    const first = components.find((c) => c.subsystem === value);
    if (first) {
      setComponentId(first.id);
      setFaultType(first.faults?.[0]?.type || '');
      setLastInjected(null);
      onSelect?.(first.id);
    }
  };

  const handleComponent = (value) => {
    const comp = components.find((c) => c.id === value);
    setComponentId(value);
    setFaultType(comp?.faults?.[0]?.type || '');
    setLastInjected(null);
    onSelect?.(value);
  };

  const submit = (e) => {
    e.preventDefault();
    if (!component || !selectedFault || disabled) return;
    const payload = { componentId: component.id, faultType: selectedFault.type, severity, trigger };
    onInject(payload);
    setLastInjected({
      label: selectedFault.label,
      component: component.shortName,
      severity,
      trigger,
    });
  };

  const severities = scenarios?.severities || [];
  const triggers = scenarios?.triggers || [];
  const activeSeverity = severities.find((s) => s.id === severity);
  const activeTrigger = triggers.find((t) => t.id === trigger);

  return (
    <form className="injection-form" onSubmit={submit}>
      <div className="form-row">
        <label htmlFor="inj-subsystem">1 · Subsystem</label>
        <select
          id="inj-subsystem"
          value={subsystem || ''}
          onChange={(e) => handleSubsystem(e.target.value)}
          disabled={disabled}
        >
          {subsystemIds.map((id) => (
            <option key={id} value={id}>
              {subsystems?.[id]?.name || id} ({id})
            </option>
          ))}
        </select>
      </div>

      <div className="form-row">
        <label htmlFor="inj-component">2 · Component</label>
        <select
          id="inj-component"
          value={component?.id || ''}
          onChange={(e) => handleComponent(e.target.value)}
          disabled={disabled}
        >
          {subsystemComponents.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.shortName})
            </option>
          ))}
        </select>
      </div>

      <div className="form-row">
        <label htmlFor="inj-fault">3 · Fault type</label>
        <select
          id="inj-fault"
          value={selectedFault?.type || ''}
          onChange={(e) => {
            setFaultType(e.target.value);
            setLastInjected(null);
          }}
          disabled={disabled || faults.length === 0}
        >
          {faults.map((f) => (
            <option key={f.type} value={f.type}>
              {f.label} — {f.type.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      <div className="form-row">
        <label htmlFor="inj-severity">4 · Severity</label>
        <select
          id="inj-severity"
          value={severity}
          onChange={(e) => {
            setSeverity(e.target.value);
            setLastInjected(null);
          }}
          disabled={disabled}
        >
          {severities.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} · ×{s.scale} impact
            </option>
          ))}
        </select>
        {activeSeverity && <p className="form-hint">{activeSeverity.description}</p>}
      </div>

      <div className="form-row">
        <label htmlFor="inj-trigger">5 · Trigger</label>
        <select
          id="inj-trigger"
          value={trigger}
          onChange={(e) => {
            setTrigger(e.target.value);
            setLastInjected(null);
          }}
          disabled={disabled}
        >
          {triggers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        {activeTrigger && <p className="form-hint">{activeTrigger.description}</p>}
      </div>

      <button type="submit" className="btn btn-danger btn-block" disabled={disabled || !component || !selectedFault}>
        <Icon name="zap" size={16} />
        {disabled ? 'Simulation halted' : 'Inject fault'}
      </button>

      <p className="form-note">
        Injects one persistent fault record into the live simulated spacecraft. Effects begin on the next tick, when
        SENTINEL runs DETECT → … → VERIFY.
      </p>

      {lastInjected && (
        <div className="injection-ack">
          <Chip tone="red" icon="zap">Injected</Chip>
          <span>
            {lastInjected.component} — {lastInjected.label} · {lastInjected.severity} · {lastInjected.trigger}. Advance the
            clock to see detection and response.
          </span>
        </div>
      )}
    </form>
  );
}
