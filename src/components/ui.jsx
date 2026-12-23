import React from 'react';
import Icon from './Icon.jsx';

export const MODE_META = {
  NOMINAL: { slug: 'nominal', label: 'NOMINAL', icon: 'check', blurb: 'All subsystems within operating limits.' },
  DEGRADED: { slug: 'degraded', label: 'DEGRADED', icon: 'alert', blurb: 'Fault effects are reducing capability; the mission continues.' },
  'SAFE MODE': { slug: 'safe', label: 'SAFE MODE', icon: 'shield', blurb: 'Loads shed and payload stowed to protect the spacecraft.' },
  'MISSION LOSS': { slug: 'loss', label: 'MISSION LOSS', icon: 'x', blurb: 'A hard mission limit was crossed.' },
};

export function modeSlug(mode) {
  return MODE_META[mode]?.slug || 'nominal';
}

export const STATUS_LABEL = {
  normal: 'Nominal',
  degraded: 'Degraded',
  affected: 'Affected',
  protected: 'Protected',
  faulted: 'Faulted',
  pending: 'Pending',
  active: 'Active',
  done: 'Done',
  warning: 'Attention',
  skipped: 'Skipped',
  verified: 'Verified',
  partial: 'Partial',
  held: 'Held',
  blocked: 'Blocked',
  verifying: 'Observing',
  complete: 'Complete',
  idle: 'Standby',
};

export function statusLabel(status) {
  return STATUS_LABEL[status] || status || '—';
}

export function StatusPill({ status = 'normal', children, className = '', title }) {
  return (
    <span className={`status-pill status-pill--${status} ${className}`} title={title}>
      <span className="status-pill__dot" />
      {children || statusLabel(status)}
    </span>
  );
}

export function ModeBadge({ mode, size = 'md', reason }) {
  const meta = MODE_META[mode] || MODE_META.NOMINAL;
  return (
    <span className={`mode-badge mode-badge--${meta.slug} mode-badge--${size}`} title={reason || meta.blurb}>
      <Icon name={meta.icon} size={size === 'lg' ? 18 : 13} strokeWidth={2.2} />
      {meta.label}
    </span>
  );
}

export function HealthBar({ value, tone = 'auto' }) {
  const v = Math.max(0, Math.min(100, value));
  const color =
    tone !== 'auto'
      ? `var(--tone-${tone})`
      : v >= 85
        ? 'var(--green)'
        : v >= 60
          ? 'var(--amber)'
          : 'var(--red)';
  return (
    <span className="health-bar" role="presentation">
      <span style={{ width: `${v}%`, background: color }} />
    </span>
  );
}

export function componentHealthPct(healthInfo, faults = []) {
  if (!healthInfo) return 100;
  const status = healthInfo.status;
  const active = faults.filter((f) => f.activeNow);
  const worstResidual = active.reduce((m, f) => Math.max(m, f.residualPct || 0), 0);
  let base = 100;
  if (status === 'faulted') base = 42;
  else if (status === 'degraded') base = 68;
  else if (status === 'affected') base = 82;
  else if (status === 'protected') base = 88;
  // Mitigation and residual effects modulate the visual health score.
  const modulated = base + (100 - Math.min(100, worstResidual)) * (status === 'faulted' ? 0.18 : 0.08);
  return Math.round(Math.max(18, Math.min(100, modulated)));
}

export function fmt(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

export function fmtSigned(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}`;
}

export function Chip({ children, tone = 'neutral', icon, title }) {
  return (
    <span className={`chip chip--${tone}`} title={title}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}

export function SectionTitle({ icon, children, right }) {
  return (
    <div className="section-title">
      <span>
        {icon && <Icon name={icon} size={14} />}
        {children}
      </span>
      {right}
    </div>
  );
}
