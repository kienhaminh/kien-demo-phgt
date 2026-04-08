import { useState, useCallback, useMemo, useEffect } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Panel,
  useNodesState,
  useEdgesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import graphData from './causalGraph.json';
import patientData from './patientData.json';
import './App.css';

const GROUP_COLORS = {
  demographic: { bg: '#dbeafe', border: '#3b82f6', text: '#1e40af' },
  social:      { bg: '#fef3c7', border: '#f59e0b', text: '#92400e' },
  clinical:    { bg: '#dcfce7', border: '#22c55e', text: '#166534' },
  medical:     { bg: '#fce7f3', border: '#ec4899', text: '#9d174d' },
  outcome:     { bg: '#fee2e2', border: '#ef4444', text: '#991b1b' },
};

const TIER_STYLES = {
  1: { stroke: '#334155', width: 2.5, dash: undefined },
  2: { stroke: '#64748b', width: 1.8, dash: '6 3' },
  3: { stroke: '#94a3b8', width: 1.2, dash: '3 3' },
};

const NODE_LABELS = {
  age_s1: 'Age', gender: 'Gender', race: 'Race',
  educat: 'Education', smokstat_s1: 'Smoking', alcoh: 'Alcohol',
  sleepy02: 'Sleepiness', naps02: 'Napping', sa15: 'Sleep Apnea',
  bmi_s1: 'BMI', systbp: 'Systolic BP', diasbp: 'Diastolic BP',
  avgsat: 'Avg SpO2', ohga1: 'Diabetes (OHGA)', insuln1: 'Insulin',
  hdl: 'HDL', lvh3_1: 'LVH', chol: 'Cholesterol',
  htnmed1: 'HTN Meds', hf15: 'Heart Failure', warf1: 'Warfarin',
  asa15: 'Aspirin', benzod1: 'Benzodiazepine', ccb1: 'CCB',
  ace1: 'ACE Inhibitor',
  outcome_any_cvd: 'CVD Outcome',
};

const NODE_GROUPS = {};
graphData.edges.forEach((e) => {
  NODE_GROUPS[e.src] = e.src_group;
  NODE_GROUPS[e.dst] = e.dst_group;
});


const SEM_TOKEN_MAP = {
  'sem:systbp__outcome_any_cvd': { src: 'systbp', dst: 'outcome_any_cvd' },
  'sem:diasbp__outcome_any_cvd': { src: 'diasbp', dst: 'outcome_any_cvd' },
  'sem:ohga1__outcome_any_cvd': { src: 'ohga1', dst: 'outcome_any_cvd' },
  'sem:htnmed1__outcome_any_cvd': { src: 'htnmed1', dst: 'outcome_any_cvd' },
  'sem:hf15__outcome_any_cvd': { src: 'hf15', dst: 'outcome_any_cvd' },
  'sem:age_s1__outcome_any_cvd': { src: 'age_s1', dst: 'outcome_any_cvd' },
  'sem:gender__outcome_any_cvd': { src: 'gender', dst: 'outcome_any_cvd' },
};

// Define pathway chains: ordered list of nodes forming the causal chain
const PATHWAY_CHAINS = {
  P1: { label: 'Age → SysBP → CVD', novel: false, evidence: 'Established — aging → hypertension → cardiovascular disease', nodes: ['age_s1', 'systbp', 'outcome_any_cvd'], edges: [['age_s1','systbp'], ['systbp','outcome_any_cvd']] },
  P2: { label: 'BMI → SysBP → CVD', novel: false, evidence: 'Established — obesity → hypertension → CVD', nodes: ['bmi_s1', 'systbp', 'outcome_any_cvd'], edges: [['bmi_s1','systbp'], ['systbp','outcome_any_cvd']] },
  P3: { label: 'Napping → DM → CVD | Benzod → Sleep → BMI → SysBP → CVD', novel: true, evidence: 'Novel — two causal chains discovered by 3-algo consensus', nodes: ['naps02', 'ohga1', 'benzod1', 'sleepy02', 'bmi_s1', 'systbp', 'outcome_any_cvd'], edges: [['naps02','ohga1'], ['ohga1','outcome_any_cvd'], ['benzod1','sleepy02'], ['sleepy02','bmi_s1'], ['bmi_s1','systbp'], ['systbp','outcome_any_cvd']] },
  P4: { label: 'Sleep Apnea → HF → CVD', novel: true, evidence: 'Novel — OSA → heart failure → CVD found by causal discovery', nodes: ['sa15', 'hf15', 'outcome_any_cvd'], edges: [['sa15','hf15'], ['hf15','outcome_any_cvd']] },
  P6: { label: 'Napping → DM → SysBP → CVD', novel: false, evidence: 'Established — metabolic syndrome: napping → diabetes → hypertension → CVD', nodes: ['naps02', 'ohga1', 'systbp', 'outcome_any_cvd'], edges: [['naps02','ohga1'], ['ohga1','systbp'], ['systbp','outcome_any_cvd']] },
  P8: { label: 'HF → Warfarin → CVD', novel: false, evidence: 'Established — heart failure → anticoagulant use → CVD severity', nodes: ['hf15', 'warf1', 'outcome_any_cvd'], edges: [['hf15','warf1'], ['warf1','outcome_any_cvd']] },
};

// Clinical variable display config
const CLINICAL_DISPLAY = [
  { key: 'age_s1', label: 'Age', unit: 'yr' },
  { key: 'gender', label: 'Gender', format: (v) => v === 1 ? 'Male' : 'Female' },
  { key: 'bmi_s1', label: 'BMI', unit: 'kg/m2', decimals: 1 },
  { key: 'systbp', label: 'SysBP', unit: 'mmHg', decimals: 0 },
  { key: 'diasbp', label: 'DiaBP', unit: 'mmHg', decimals: 0 },
  { key: 'avgsat', label: 'SpO2', unit: '%', decimals: 1 },
  { key: 'ohga1', label: 'DM', format: (v) => v === 1 ? 'Yes' : 'No' },
  { key: 'htnmed1', label: 'HTN Med', format: (v) => v === 1 ? 'Yes' : 'No' },
  { key: 'hf15', label: 'HF', format: (v) => v >= 1 ? 'Yes' : 'No' },
  { key: 'warf1', label: 'Warfarin', format: (v) => v === 1 ? 'Yes' : 'No' },
  { key: 'benzod1', label: 'Benzod', format: (v) => v === 1 ? 'Yes' : 'No' },
  { key: 'sleepy02', label: 'Sleepiness', decimals: 0 },
  { key: 'naps02', label: 'Napping', decimals: 0 },
  { key: 'sa15', label: 'Sleep Apnea', decimals: 0 },
];

function getPatientLabel(p) {
  if (p.true_label === 1 && p.pred_label === 1) return 'TP';
  if (p.true_label === 0 && p.pred_label === 0) return 'TN';
  if (p.true_label === 0 && p.pred_label === 1) return 'FP';
  return 'FN';
}

function getZScore(value, token) {
  const stats = patientData.population_stats[token];
  if (!stats || stats.std === 0) return 0;
  return (value - stats.mean) / stats.std;
}

function heatColor(z) {
  const clamped = Math.max(-3, Math.min(3, z));
  if (clamped > 0) {
    const t = clamped / 3;
    return `rgb(${Math.round(239*t+100*(1-t))},${Math.round(68*t+116*(1-t))},${Math.round(68*t+130*(1-t))})`;
  } else {
    const t = -clamped / 3;
    return `rgb(${Math.round(59*t+100*(1-t))},${Math.round(130*t+116*(1-t))},${Math.round(246*t+130*(1-t))})`;
  }
}

function getLayoutedElements(nodes, edges, direction = 'TB') {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 80, ranksep: 100, edgesep: 30 });
  nodes.forEach((n) => g.setNode(n.id, { width: 160, height: 50 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);
  return {
    nodes: nodes.map((n) => {
      const pos = g.node(n.id);
      return { ...n, position: { x: pos.x - 80, y: pos.y - 25 } };
    }),
    edges,
  };
}

function buildGraph(selectedPathway, selectedTiers, selectedPatient, activeChain) {
  const filteredEdges = graphData.edges.filter((e) => {
    const tierOk = selectedTiers.includes(e.tier);
    const pathwayOk = selectedPathway === 'All' || e.pathway.startsWith(selectedPathway.split(':')[0]);
    return tierOk && pathwayOk;
  });

  const nodeIds = new Set();
  filteredEdges.forEach((e) => { nodeIds.add(e.src); nodeIds.add(e.dst); });

  // Edge attention map
  const edgeAttention = {};
  if (selectedPatient) {
    const attn = selectedPatient.attention_scores;
    for (const [token, mapping] of Object.entries(SEM_TOKEN_MAP)) {
      const key = `${mapping.src}__${mapping.dst}`;
      edgeAttention[key] = {
        value: attn[token],
        zscore: getZScore(attn[token], token),
        pct: (attn[token] * 100).toFixed(1),
      };
    }
  }

  // Pathway chain highlight sets
  const chainNodes = activeChain ? new Set(activeChain.nodes) : null;
  const chainEdges = activeChain ? new Set(activeChain.edges.map(([s, t]) => `${s}__${t}`)) : null;

  const nodes = [...nodeIds].map((id) => {
    const group = NODE_GROUPS[id] || 'clinical';
    const colors = GROUP_COLORS[group];
    const isOutcome = id === 'outcome_any_cvd';
    const isInChain = chainNodes?.has(id);

    // Show clinical value on node if patient selected and has clinical data
    let label = NODE_LABELS[id] || id;
    if (selectedPatient?.clinical && id !== 'outcome_any_cvd') {
      const val = selectedPatient.clinical[id];
      if (val !== undefined && val !== null) {
        const cfg = CLINICAL_DISPLAY.find((c) => c.key === id);
        let formatted;
        if (cfg?.format) formatted = cfg.format(val);
        else if (cfg?.decimals !== undefined) formatted = Number(val).toFixed(cfg.decimals);
        else formatted = String(val);
        label = `${NODE_LABELS[id] || id}\n${formatted}${cfg?.unit ? ' ' + cfg.unit : ''}`;
      }
    }

    let nodeStyle = {
      background: colors.bg,
      border: `2px solid ${colors.border}`,
      borderRadius: isOutcome ? '50%' : 8,
      color: colors.text,
      fontWeight: 600,
      fontSize: 12,
      padding: isOutcome ? '16px 12px' : '8px 12px',
      width: isOutcome ? 130 : 160,
      textAlign: 'center',
      boxShadow: isOutcome ? `0 0 16px ${colors.border}` : '0 1px 4px rgba(0,0,0,0.1)',
      transition: 'all 0.3s ease',
      whiteSpace: 'pre-line',
    };

    // Chain highlight
    if (isInChain) {
      nodeStyle.border = `3px solid #7c3aed`;
      nodeStyle.boxShadow = `0 0 12px #7c3aed50`;
    } else if (chainNodes && !isInChain) {
      nodeStyle.opacity = 0.35;
    }

    // Outcome node with prediction
    if (isOutcome && selectedPatient) {
      const probPct = (selectedPatient.prob_cvd * 100).toFixed(1);
      label = `CVD Outcome\nP=${probPct}%`;
      const predColor = selectedPatient.pred_label === 1 ? '#ef4444' : '#22c55e';
      nodeStyle.border = `4px solid ${predColor}`;
      nodeStyle.boxShadow = `0 0 20px ${predColor}60`;
    }

    return { id, data: { label, group }, position: { x: 0, y: 0 }, style: nodeStyle };
  });

  const edges = filteredEdges.map((e, i) => {
    const tier = TIER_STYLES[e.tier] || TIER_STYLES[1];
    const edgeKey = `${e.src}__${e.dst}`;
    const attn = edgeAttention[edgeKey];
    const isInChain = chainEdges?.has(edgeKey);

    let edgeStyle = { stroke: tier.stroke, strokeWidth: tier.width, strokeDasharray: tier.dash };
    let edgeLabel = undefined;
    let animated = !selectedPatient && e.tier === 1;

    if (selectedPatient && attn) {
      const absZ = Math.abs(attn.zscore);
      edgeStyle = {
        stroke: heatColor(attn.zscore),
        strokeWidth: Math.max(1.5, Math.min(8, 1.5 + absZ * 1.5)),
      };
      edgeLabel = `${attn.pct}%`;
      animated = attn.zscore > 1;
    } else if (selectedPatient) {
      edgeStyle = { ...edgeStyle, stroke: '#d1d5db', strokeWidth: 1, opacity: 0.4 };
    }

    // Chain highlight overrides
    if (isInChain) {
      edgeStyle.stroke = '#7c3aed';
      edgeStyle.strokeWidth = Math.max(edgeStyle.strokeWidth || 2.5, 3);
      edgeStyle.strokeDasharray = undefined;
      animated = true;
    } else if (chainEdges) {
      if (!attn) {
        edgeStyle.opacity = 0.2;
        edgeStyle.strokeWidth = 1;
      }
    }

    return {
      id: `e-${i}`,
      source: e.src, target: e.dst, animated,
      label: edgeLabel,
      labelStyle: edgeLabel ? { fontSize: 11, fontWeight: 700, fill: heatColor(attn?.zscore || 0) } : undefined,
      labelBgStyle: edgeLabel ? { fill: 'white', fillOpacity: 0.9 } : undefined,
      labelBgPadding: [4, 2],
      style: edgeStyle,
      markerEnd: { type: 'arrowclosed', color: edgeStyle.stroke || tier.stroke },
      data: { pathway: e.pathway, consensus_freq: e.consensus_freq, algorithms: e.algorithms, tier: e.tier, algo_support: e.algo_support, attention: attn },
    };
  });

  return getLayoutedElements(nodes, edges);
}

// Build ordered patient list with their pathway key
const PATIENT_LIST = (() => {
  const list = [];
  const seen = new Set();
  if (patientData.pathway_cases) {
    for (const [pw, indices] of Object.entries(patientData.pathway_cases)) {
      for (const idx of indices) {
        if (!seen.has(idx)) {
          seen.add(idx);
          const p = patientData.patients.find((pt) => pt.patient_idx === idx);
          if (p) list.push({ ...p, pathwayKey: pw });
        }
      }
    }
  }
  return list;
})();

function App() {
  const [selectedTiers, setSelectedTiers] = useState([1, 2, 3]);
  const [hoveredEdge, setHoveredEdge] = useState(null);
  const [currentIndex, setCurrentIndex] = useState(0);

  const currentEntry = PATIENT_LIST[currentIndex];
  const selectedPatient = currentEntry || null;
  const activeChainKey = currentEntry?.pathwayKey || null;
  const activeChain = activeChainKey ? PATHWAY_CHAINS[activeChainKey] : null;

  const { nodes: layoutedNodes, edges: layoutedEdges } = useMemo(
    () => buildGraph('All', selectedTiers, selectedPatient, activeChain),
    [selectedTiers, selectedPatient, activeChain]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(layoutedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layoutedEdges);

  useEffect(() => {
    setNodes(layoutedNodes);
    setEdges(layoutedEdges);
  }, [layoutedNodes, layoutedEdges, setNodes, setEdges]);

  const toggleTier = useCallback((tier) => {
    setSelectedTiers((prev) => prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]);
  }, []);

  const onEdgeMouseEnter = useCallback((_, edge) => setHoveredEdge(edge), []);
  const onEdgeMouseLeave = useCallback(() => setHoveredEdge(null), []);

  const attentionBars = useMemo(() => {
    if (!selectedPatient) return [];
    const attn = selectedPatient.attention_scores;
    return Object.keys(SEM_TOKEN_MAP)
      .map((token) => ({
        token: token.replace('sem:', '').replace('__outcome_any_cvd', ''),
        label: NODE_LABELS[SEM_TOKEN_MAP[token].src] || SEM_TOKEN_MAP[token].src,
        value: attn[token],
        pct: (attn[token] * 100).toFixed(1),
        zscore: getZScore(attn[token], token),
      }))
      .sort((a, b) => b.value - a.value);
  }, [selectedPatient]);

  const clinicalRows = useMemo(() => {
    if (!selectedPatient?.clinical) return [];
    return CLINICAL_DISPLAY.map((cfg) => {
      const val = selectedPatient.clinical[cfg.key];
      if (val === undefined || val === null) return null;
      let formatted;
      if (cfg.format) formatted = cfg.format(val);
      else if (cfg.decimals !== undefined) formatted = Number(val).toFixed(cfg.decimals);
      else formatted = String(val);
      return { label: cfg.label, value: formatted, unit: cfg.unit || '' };
    }).filter(Boolean);
  }, [selectedPatient]);

  return (
    <div className="app">
      <ReactFlow
        nodes={nodes} edges={edges}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onEdgeMouseEnter={onEdgeMouseEnter} onEdgeMouseLeave={onEdgeMouseLeave}
        fitView fitViewOptions={{ padding: 0.2 }} minZoom={0.3} maxZoom={2}
      >
        <Background color="#e2e8f0" gap={20} />
        <Controls />
        <MiniMap nodeColor={(n) => GROUP_COLORS[n.data?.group]?.border || '#888'} maskColor="rgba(0,0,0,0.1)" />

        {/* Left panel */}
        <Panel position="top-left" className="control-panel">
          <h2>OSA-CVD Causal DAG</h2>
          <p className="subtitle">Causal Graph v2 — 3-algorithm consensus</p>

          <div className="filter-section">
            <label>Patient</label>
            <select
              value={currentIndex}
              onChange={(e) => setCurrentIndex(Number(e.target.value))}
              className="patient-select"
            >
              {PATIENT_LIST.map((p, i) => {
                const lbl = getPatientLabel(p);
                const chain = PATHWAY_CHAINS[p.pathwayKey];
                return (
                  <option key={p.patient_idx} value={i}>
                    [{p.pathwayKey}{chain?.novel ? ' NOVEL' : ''}] #{p.patient_idx} — P(CVD)={(p.prob_cvd * 100).toFixed(0)}% [{lbl}] {chain?.label || ''}
                  </option>
                );
              })}
            </select>
          </div>

          {activeChain && (
            <div className="legend">
              <label>
                Causal Chain ({activeChainKey})
                <span className={`chain-tag ${activeChain.novel ? 'novel' : 'established'}`}>
                  {activeChain.novel ? 'NOVEL' : 'ESTABLISHED'}
                </span>
              </label>
              <div className="chain-display">
                {activeChain.edges.map(([src, dst], i) => (
                  <span key={`${src}-${dst}`}>
                    {i === 0 && <span className="chain-node">{NODE_LABELS[src] || src}</span>}
                    {i > 0 && activeChain.edges[i - 1][1] !== src && (
                      <><br /><span className="chain-node">{NODE_LABELS[src] || src}</span></>
                    )}
                    <span className="chain-arrow"> → </span>
                    <span className="chain-node">{NODE_LABELS[dst] || dst}</span>
                    {i < activeChain.edges.length - 1 && activeChain.edges[i + 1][0] === dst && null}
                  </span>
                ))}
              </div>
              <div className="chain-evidence">{activeChain.evidence}</div>
            </div>
          )}

          <div className="filter-section">
            <label>Evidence Tier</label>
            <div className="tier-buttons">
              {[1, 2, 3].map((tier) => (
                <button key={tier} className={`tier-btn tier-${tier} ${selectedTiers.includes(tier) ? 'active' : ''}`} onClick={() => toggleTier(tier)}>
                  Tier {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="legend">
            <label>Node Groups</label>
            {Object.entries(GROUP_COLORS).map(([group, colors]) => (
              <div key={group} className="legend-item">
                <span className="legend-dot" style={{ background: colors.border }} />
                <span>{group.charAt(0).toUpperCase() + group.slice(1)}</span>
              </div>
            ))}
          </div>

          <div className="stats">
            <span>{nodes.length} nodes</span>
            <span>{edges.length} edges</span>
          </div>
        </Panel>

        {/* Right panel: patient detail */}
        {selectedPatient && (
          <Panel position="top-right" className="patient-panel">
            <div className="patient-header">
              <h3>Patient #{selectedPatient.patient_idx}</h3>
              <span className={`badge badge-${getPatientLabel(selectedPatient).toLowerCase()}`}>
                {getPatientLabel(selectedPatient)}
              </span>
            </div>
            <div className="patient-meta">
              <div><span className="meta-label">P(CVD)</span><span className="meta-value prob">{(selectedPatient.prob_cvd * 100).toFixed(1)}%</span></div>
              <div><span className="meta-label">True</span><span className={`meta-value ${selectedPatient.true_label ? 'cvd-pos' : 'cvd-neg'}`}>{selectedPatient.true_label ? 'CVD+' : 'CVD-'}</span></div>
              <div><span className="meta-label">Pred</span><span className={`meta-value ${selectedPatient.pred_label ? 'cvd-pos' : 'cvd-neg'}`}>{selectedPatient.pred_label ? 'CVD+' : 'CVD-'}</span></div>
              <div><span className="meta-label">Fold</span><span className="meta-value">{selectedPatient.fold}</span></div>
            </div>

            {clinicalRows.length > 0 && (
              <div className="clinical-section">
                <label>Clinical Profile</label>
                <div className="clinical-grid">
                  {clinicalRows.map((row) => (
                    <div key={row.label} className="clinical-item">
                      <span className="clinical-label">{row.label}</span>
                      <span className="clinical-value">{row.value}{row.unit ? <span className="clinical-unit"> {row.unit}</span> : null}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="attn-breakdown">
              <label>Edge Attention → CVD</label>
              {attentionBars.map((bar) => (
                <div key={bar.token} className="attn-row">
                  <span className="attn-token" title={bar.token}>{bar.label}</span>
                  <div className="attn-bar-wrapper">
                    <div className="attn-bar-fill" style={{ width: `${Math.min(100, bar.value / 0.2 * 100)}%`, background: heatColor(bar.zscore) }} />
                  </div>
                  <span className="attn-pct">{bar.pct}%</span>
                  <span className="attn-zscore" style={{ color: heatColor(bar.zscore) }}>
                    {bar.zscore > 0 ? '+' : ''}{bar.zscore.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        )}

        {hoveredEdge && (
          <Panel position="bottom-left" className="tooltip-panel">
            <div className="edge-tooltip">
              <strong>{NODE_LABELS[hoveredEdge.source] || hoveredEdge.source} → {NODE_LABELS[hoveredEdge.target] || hoveredEdge.target}</strong>
              <div>Pathway: {hoveredEdge.data?.pathway}</div>
              <div>Consensus: {(hoveredEdge.data?.consensus_freq * 100).toFixed(1)}%</div>
              <div>Algorithms: {hoveredEdge.data?.algorithms?.replace(/;/g, ', ')}</div>
              <div>Tier: {hoveredEdge.data?.tier} | Support: {hoveredEdge.data?.algo_support} algo(s)</div>
              {hoveredEdge.data?.attention && (
                <><hr /><div className="attn-tooltip"><strong>Attention: {hoveredEdge.data.attention.pct}%</strong><div>Z-score: {hoveredEdge.data.attention.zscore > 0 ? '+' : ''}{hoveredEdge.data.attention.zscore.toFixed(2)}</div></div></>
              )}
            </div>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}

export default App;
