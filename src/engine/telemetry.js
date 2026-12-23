/**
 * Fixed-capacity rolling telemetry window buffer.
 * Stores rows aligned to the channel order of the mission telemetry profile.
 */
export class RollingTelemetryBuffer {
  constructor(profile, size = 12) {
    this.profile = profile;
    this.size = size;
    this.channelCount = profile.channels.length;
    this.rows = [];
    this.ticks = [];
  }

  clear() {
    this.rows = [];
    this.ticks = [];
  }

  push(valuesByChannelId, tick = null) {
    const row = new Float64Array(this.channelCount);
    for (let i = 0; i < this.channelCount; i += 1) {
      const v = valuesByChannelId[this.profile.channels[i].id];
      row[i] = Number.isFinite(v) ? v : 0;
    }
    this.rows.push(row);
    this.ticks.push(tick);
    if (this.rows.length > this.size) {
      this.rows.shift();
      this.ticks.shift();
    }
    return row;
  }

  get full() {
    return this.rows.length >= this.size;
  }

  get length() {
    return this.rows.length;
  }

  /** Serializes a frozen copy so analysis can never mutate buffered samples. */
  snapshot() {
    return this.rows.map((r) => Array.from(r));
  }
}
