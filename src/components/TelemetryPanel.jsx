import React, { useEffect, useMemo, useRef } from 'react';
import Chart from 'chart.js/auto';
import Icon from './Icon.jsx';
import { fmt } from './ui.jsx';

function TelemetryChartCard({ channel, history, tick, stats }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: channel.label,
            data: [],
            borderColor: channel.color || '#5cecff',
            backgroundColor: 'rgba(92, 236, 255, 0.08)',
            borderWidth: 1.7,
            pointRadius: 0,
            pointHoverRadius: 3,
            tension: 0.25,
            fill: true,
            spanGaps: true,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(7, 13, 30, 0.96)',
            borderColor: 'rgba(110, 160, 255, 0.35)',
            borderWidth: 1,
            titleColor: '#9fb4dd',
            bodyColor: '#eaf2ff',
            padding: 8,
            displayColors: false,
            callbacks: {
              title: (items) => `tick ${items[0]?.label ?? ''}`,
              label: (item) => `${channel.label}: ${Number(item.raw).toFixed(channel.precision ?? 1)} ${channel.unit}`,
            },
          },
        },
        scales: {
          x: {
            ticks: { color: '#687b9f', maxTicksLimit: 7, font: { size: 9, family: 'ui-monospace, monospace' } },
            grid: { color: 'rgba(110, 150, 230, 0.07)', drawTicks: false },
            border: { color: 'rgba(110, 150, 230, 0.14)' },
          },
          y: {
            ticks: {
              color: '#687b9f',
              maxTicksLimit: 5,
              font: { size: 9, family: 'ui-monospace, monospace' },
              callback: (v) => Number(v).toFixed(channel.precision ?? 1),
            },
            grid: { color: 'rgba(110, 150, 230, 0.08)' },
            border: { display: false },
          },
        },
      },
    });
    chartRef.current = chart;
    return () => {
      chart.destroy();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel.id]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const series = history.series[channel.id] || [];
    const ticks = history.ticks;
    const ctx = chart.ctx;
    const g = ctx.createLinearGradient(0, 0, 0, 150);
    const color = channel.color || '#5cecff';
    g.addColorStop(0, `${color}44`);
    g.addColorStop(1, `${color}02`);
    chart.data.labels = ticks;
    chart.data.datasets[0].data = series;
    chart.data.datasets[0].backgroundColor = g;
    chart.update('none');
  }, [tick, channel.id, channel.color, history]);

  const value = history.series[channel.id]?.[history.series[channel.id].length - 1];
  return (
    <div className="telemetry-card">
      <div className="telemetry-card__head">
        <span className="telemetry-card__name">
          <i style={{ background: channel.color }} />
          {channel.label}
          <em>{channel.unit}</em>
        </span>
        <span className="telemetry-card__value">
          {value === undefined ? '—' : fmt(value, channel.precision ?? 1)}
          <small>nom {fmt(channel.nominal, channel.precision ?? 1)}</small>
        </span>
      </div>
      <div className="telemetry-card__chart">
        <canvas ref={canvasRef} aria-label={`${channel.label} telemetry chart`} />
      </div>
      {stats && (
        <div className="telemetry-card__foot">
          <span>mean <b>{fmt(stats.mean, channel.precision ?? 1)}</b></span>
          <span>σ <b>{fmt(stats.standardDeviation, 2)}</b></span>
          <span>MAD <b>{fmt(stats.medianAbsoluteDeviation, 2)}</b></span>
          <span>Δroc <b>{fmt(stats.rateOfChange, 2)}</b></span>
        </div>
      )}
    </div>
  );
}

function StatTable({ selectedChannels, analysis, windowSize }) {
  const byId = useMemo(() => {
    const m = new Map();
    for (const item of analysis?.perChannel || []) m.set(item.id, item);
    return m;
  }, [analysis]);
  if (!selectedChannels.length) return null;
  return (
    <div className="stat-table-wrap">
      <div className="stat-table__caption">
        <Icon name="activity" size={13} />
        Rolling window statistics — last {windowSize} telemetry samples per channel. All eight statistics (after scale
        normalization) are real input features to the Random Forest, not display-only numbers.
      </div>
      <table className="stat-table">
        <thead>
          <tr>
            <th>Channel</th>
            <th>Mean</th>
            <th>Median</th>
            <th>Std σ</th>
            <th>Variance</th>
            <th>Min</th>
            <th>Max</th>
            <th>MAD</th>
            <th>Rate of change</th>
          </tr>
        </thead>
        <tbody>
          {selectedChannels.map((ch) => {
            const s = byId.get(ch.id)?.stats;
            const p = ch.precision ?? 1;
            return (
              <tr key={ch.id}>
                <td>
                  <span className="stat-table__ch">
                    <i style={{ background: ch.color }} />
                    {ch.label} <em>{ch.unit}</em>
                  </span>
                </td>
                <td>{s ? fmt(s.mean, p) : '—'}</td>
                <td>{s ? fmt(s.median, p) : '—'}</td>
                <td>{s ? fmt(s.standardDeviation, Math.max(2, p + 1)) : '—'}</td>
                <td>{s ? fmt(s.variance, Math.max(3, p + 2)) : '—'}</td>
                <td>{s ? fmt(s.min, p) : '—'}</td>
                <td>{s ? fmt(s.max, p) : '—'}</td>
                <td>{s ? fmt(s.medianAbsoluteDeviation, Math.max(2, p + 1)) : '—'}</td>
                <td>{s ? fmt(s.rateOfChange, Math.max(2, p + 1)) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function TelemetryPanel({ snapshot, plotSelection, onTogglePlot }) {
  const plotChannels = snapshot.plotChannels;
  const selectedChannels = plotSelection.map((id) => plotChannels.find((c) => c.id === id)).filter(Boolean);
  const windowSize = snapshot.ai?.windowSize ?? 12;

  return (
    <div className="telemetry-panel">
      <div className="telemetry-picker">
        <span className="mini-label">PLOT CHANNELS · {selectedChannels.length}/3</span>
        <div className="telemetry-picker__list">
          {plotChannels.map((ch) => {
            const active = plotSelection.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                className={`plot-chip ${active ? 'is-active' : ''}`}
                onClick={() => onTogglePlot(ch.id)}
                title={`${active ? 'Remove' : 'Plot'} ${ch.label} (${ch.unit})`}
              >
                <i style={{ background: ch.color }} />
                {ch.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="telemetry-charts">
        {selectedChannels.map((ch) => {
          const statItem = snapshot.analysis?.perChannel?.find((x) => x.id === ch.id);
          return (
            <TelemetryChartCard
              key={ch.id}
              channel={ch}
              history={snapshot.history}
              tick={snapshot.tick}
              stats={statItem?.stats}
            />
          );
        })}
        {selectedChannels.length === 0 && (
          <div className="empty-inline">Select up to three telemetry channels above to plot rolling history.</div>
        )}
      </div>

      <StatTable selectedChannels={selectedChannels} analysis={snapshot.analysis} windowSize={windowSize} />
    </div>
  );
}
