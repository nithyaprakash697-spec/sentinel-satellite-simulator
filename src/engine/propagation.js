import { clamp, round } from './math.js';

function sevRank(order, id) {
  const idx = order.indexOf(id || 'minor');
  return idx < 0 ? 0 : idx;
}

function edgeAllowed(edge, severity, faultType, order) {
  if (sevRank(order, severity) < sevRank(order, edge.minSeverity || 'minor')) return false;
  if (edge.faultTypes && faultType && !edge.faultTypes.includes(faultType)) return false;
  return true;
}

/**
 * PROPAGATE
 * Walks the JSON dependency graph for the active spacecraft model. Returns four
 * display layers (primary, direct, secondary, mission) plus status maps. Edges
 * are conditional on severity rank and fault type; active reconfiguration tags
 * can flip downstream items to `protected`, never `normal`.
 */
export function buildPropagation(engine) {
  const { dependencies, model, componentsById, componentsDoc, activeReconfig } = engine;
  const dep = dependencies.missions[model];
  const order = dependencies.severityOrder;
  const subsystems = componentsDoc.subsystems;
  const activeNow = engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0);
  const tags = new Set(activeReconfig?.tags || []);

  const primary = [];
  const direct = [];
  const secondary = [];
  const mission = [];
  const componentStatus = {};
  const subsystemStatus = {};
  for (const id of Object.keys(subsystems)) subsystemStatus[id] = 'normal';
  for (const comp of componentsById.values()) componentStatus[comp.id] = 'normal';

  if (activeNow.length === 0) {
    return {
      primary,
      direct,
      secondary,
      mission,
      componentStatus,
      subsystemStatus,
      layers: { primary: 0, direct: 0, secondary: 0, mission: 0 },
      summary: 'No active fault. All subsystems report normal.',
    };
  }

  const statusPriority = { normal: 0, protected: 1, affected: 2, degraded: 3, faulted: 4 };
  const worst = (a, b) => (statusPriority[b] > statusPriority[a] ? b : a);

  for (const item of activeNow) {
    const comp = item.component;
    primary.push({
      id: `primary:${item.fault.id}`,
      faultId: item.fault.id,
      layer: 'primary',
      componentId: comp.id,
      subsystem: comp.subsystem,
      label: comp.name,
      sublabel: item.fault.label,
      faultType: item.fault.faultType,
      severity: item.fault.severity,
      status: 'faulted',
      mitigationPct: Math.round(item.mitigation * 100),
      effectiveMagnitude: round(item.magnitude, 3),
      reason: `Injected ${item.fault.severity} fault (${item.fault.trigger} trigger). Residual effective magnitude ${Math.round(item.magnitude * 100)}%${item.mitigation > 0 ? ` after ${Math.round(item.mitigation * 100)}% mitigation` : ''}.`,
    });
    componentStatus[comp.id] = 'faulted';
    subsystemStatus[comp.subsystem] = worst(subsystemStatus[comp.subsystem], 'degraded');
  }

  // DIRECT — component-level dependency edges from each active primary fault
  const directByKey = new Map();
  for (const item of activeNow) {
    const comp = item.component;
    for (const edge of dep.componentEdges || []) {
      if (edge.from !== comp.id) continue;
      if (!edgeAllowed(edge, item.fault.severity, item.fault.faultType, order)) continue;
      const target = componentsById.get(edge.to);
      if (!target) continue; // hardware-validity guard: wrong-model targets are ignored
      const key = `${item.fault.id}->${target.id}`;
      if (directByKey.has(key)) continue;
      const protectedNow = tags.has(target.subsystem);
      const node = {
        id: `direct:${key}`,
        layer: 'direct',
        fromId: `primary:${item.fault.id}`,
        fromLabel: comp.shortName,
        componentId: target.id,
        subsystem: target.subsystem,
        label: target.name,
        sublabel: edge.relation,
        status: protectedNow ? 'protected' : 'affected',
        severity: item.fault.severity,
        reason: edge.reason,
      };
      directByKey.set(key, node);
      if (!protectedNow) componentStatus[target.id] = worst(componentStatus[target.id], 'affected');
      subsystemStatus[target.subsystem] = worst(subsystemStatus[target.subsystem], protectedNow ? 'protected' : 'affected');
    }
  }
  direct.push(...directByKey.values());

  // SECONDARY — subsystem propagation, breadth-first to depth 2
  const impacted = new Map();
  for (const item of activeNow) {
    const sub = item.component.subsystem;
    const existing = impacted.get(sub);
    const reason = `Hosts primary fault on ${item.component.name} (${item.fault.label}).`;
    if (existing) {
      existing.reasons.push(reason);
      existing.sources.push(item.component.id);
      existing.severity = worstSeverity(existing.severity, item.fault.severity, order);
    } else {
      impacted.set(sub, {
        id: `secondary:${sub}`,
        subsystem: sub,
        layer: 'secondary',
        status: 'degraded',
        severity: item.fault.severity,
        depth: 0,
        sources: [item.component.id],
        reasons: [reason],
        fromLabels: [item.component.shortName],
      });
    }
  }

  const queue = [...impacted.keys()];
  while (queue.length > 0) {
    const from = queue.shift();
    const fromNode = impacted.get(from);
    if (!fromNode || fromNode.depth >= 2) continue;
    for (const edge of dep.subsystemEdges || []) {
      if (edge.from !== from) continue;
      if (!edgeAllowed(edge, fromNode.severity, null, order)) continue;
      const targetSub = edge.to;
      if (!subsystems[targetSub]) continue;
      const protectedNow = tags.has(targetSub) && !primary.some((p) => p.subsystem === targetSub);
      const proposed = protectedNow
        ? 'protected'
        : ['PAYLOAD', 'COMM'].includes(targetSub)
          ? 'degraded'
          : 'affected';
      const existing = impacted.get(targetSub);
      if (existing) {
        const wasNormalSource = existing.depth === 0;
        existing.reasons.push(edge.reason);
        existing.sources.push(from);
        existing.fromLabels.push(subsystems[from].short);
        existing.severity = worstSeverity(existing.severity, fromNode.severity, order);
        if (!wasNormalSource) {
          const merged = worst(existing.status, proposed);
          existing.status = merged === 'protected' ? 'degraded' : merged;
        }
      } else {
        const node = {
          id: `secondary:${targetSub}`,
          subsystem: targetSub,
          layer: 'secondary',
          status: proposed,
          severity: fromNode.severity,
          depth: fromNode.depth + 1,
          sources: [from],
          reasons: [edge.reason],
          fromLabels: [subsystems[from].short],
        };
        impacted.set(targetSub, node);
        if (node.depth < 2) queue.push(targetSub);
      }
    }
  }

  for (const node of impacted.values()) {
    const subMeta = subsystems[node.subsystem];
    secondary.push({
      id: node.id,
      layer: 'secondary',
      subsystem: node.subsystem,
      label: subMeta.name,
      sublabel: `${subMeta.short} subsystem`,
      status: node.status,
      severity: node.severity,
      fromLabels: [...new Set(node.fromLabels)],
      reasons: [...new Set(node.reasons)],
      reason: [...new Set(node.reasons)].slice(0, 2).join(' '),
    });
    // A directly protected subsystem is still protected even if generic BFS marks it affected.
    let finalStatus = node.status;
    if (tags.has(node.subsystem) && node.depth > 0) finalStatus = 'protected';
    subsystemStatus[node.subsystem] = worst(subsystemStatus[node.subsystem], finalStatus);
  }

  // MISSION CONSEQUENCES — mission edges from every impacted subsystem
  const missionNodes = dep.missionNodes || {};
  const missionMap = new Map();
  for (const node of impacted.values()) {
    for (const edge of dep.missionEdges || []) {
      if (edge.from !== node.subsystem) continue;
      if (!edgeAllowed(edge, node.severity, null, order)) continue;
      const meta = missionNodes[edge.to] || { label: edge.to, description: '' };
      const protectTags = meta.protectedBy || [];
      const protectedNow = tags.has(node.subsystem) || protectTags.some((t) => tags.has(t));
      const proposed = protectedNow ? 'protected' : edge.status || 'degraded';
      const existing = missionMap.get(edge.to);
      if (existing) {
        existing.reasons.push(edge.reason);
        existing.from.push(subsystems[node.subsystem].short);
        existing.protectedIncoming = existing.protectedIncoming && protectedNow;
        if (!protectedNow) existing.status = existing.status === 'affected' && proposed === 'degraded' ? 'degraded' : proposed;
      } else {
        missionMap.set(edge.to, {
          id: `mission:${edge.to}`,
          missionKey: edge.to,
          layer: 'mission',
          label: meta.label,
          sublabel: meta.description,
          status: proposed,
          severity: node.severity,
          from: [subsystems[node.subsystem].short],
          reasons: [edge.reason],
          protectedIncoming: protectedNow,
        });
      }
    }
  }
  for (const node of missionMap.values()) {
    if (node.status === 'protected' && !node.protectedIncoming) node.status = 'degraded';
    mission.push({
      ...node,
      reason: [...new Set(node.reasons)].slice(0, 2).join(' '),
    });
  }
  // Include `normal` entries in the subsystem summary for the propagation legend panel
  const layerCounts = {
    primary: primary.length,
    direct: direct.length,
    secondary: secondary.length,
    mission: mission.length,
  };

  return {
    primary,
    direct,
    secondary,
    mission,
    componentStatus,
    subsystemStatus: sanitizeSubsystemStatus(subsystemStatus, subsystems),
    layers: layerCounts,
    summary: `${primary.length} active fault${primary.length === 1 ? '' : 's'} → ${direct.length} direct effect${direct.length === 1 ? '' : 's'} → ${secondary.length} subsystem impact${secondary.length === 1 ? '' : 's'} → ${mission.length} mission consequence${mission.length === 1 ? '' : 's'}.`,
  };
}

function worstSeverity(a, b, order) {
  return sevRank(order, b) > sevRank(order, a) ? b : a;
}

function sanitizeSubsystemStatus(map, subsystems) {
  const out = {};
  for (const key of Object.keys(subsystems)) {
    out[key] = map[key] && map[key] !== null ? map[key] : 'normal';
  }
  return out;
}

/** Compact severity class for UI badges. */
export function severityClass(status) {
  return ['faulted', 'affected', 'degraded', 'protected', 'normal'].includes(status) ? status : 'normal';
}

export function healthPercentForStatus(status) {
  return { faulted: 24, degraded: 52, affected: 68, protected: 82, normal: 98 }[status] ?? 98;
}

export function effectiveFaultSummary(engine) {
  return (engine.effectiveFaults || []).map((item) => ({
    faultId: item.fault.id,
    componentId: item.component.id,
    componentName: item.component.name,
    faultType: item.fault.faultType,
    label: item.fault.label,
    severity: item.fault.severity,
    trigger: item.fault.trigger,
    activeNow: item.activeNow,
    mitigationPct: Math.round(item.mitigation * 100),
    residualPct: round(clamp(item.magnitude, 0, 1.5) * 100, 1),
  }));
}
