/** Topic 2 — interference. Physics: docs/physics.md §2. */
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '../../platform/i18n';
import { Curve } from '../../platform/ui/charts';
import { ModeBadge, Readout, SeedInput, Slider } from '../../platform/ui/controls';
import { deg, fx, piFrac } from '../../platform/ui/format';
import { useUrlState } from '../../platform/ui/hooks';
import { useSampler } from '../../platform/ui/useSampler';
import {
  type C,
  DEFAULTS,
  ETA_STEP,
  PHI_STEP,
  SHOT_OPTIONS,
  SWEEP_POINTS,
  type Shown,
  TWO_PI,
  coherentProb,
  fringeCurve,
  fringeProbs,
  incoherentProb,
  nearestSweepIndex,
  pathAmplitudes,
  pathOpacity,
  readState,
  shown,
  shownSample,
  sumPaths,
  sweepJobs,
  sweepKey,
  sweepPhis,
  sweepZeros,
} from './logic';

const T = {
  zh: {
    circuit: '電路',
    gateNote: 'p(φ) 是相位閘：經過 |0⟩ 的振幅不變，經過 |1⟩ 的振幅乘上 e^iφ，也就是把那支箭頭轉 φ 角。小寫 p 是閘；大寫 P(0)、P(1) 是量到 0、1 的機率。',
    midMeter: '中間量測',
    phasors: '兩條路徑的振幅（複數平面上的箭頭）',
    out: (k: number) => `輸出 ${k}`,
    via0: '經過 |0⟩ 的路徑：½',
    via1Legend: '經過 |1⟩ 的路徑：±½·e^iφ（輸出 0 取 +，輸出 1 取 −）',
    resultant: '相加後的合振幅',
    sumSq: '|和|²',
    barCoh: '(1−η)·|和|²',
    barInc: 'η·¼ + η·¼',
    roundNote: '顯示的機率與箭頭長度都四捨五入到小數第 3 位，所以拿顯示值重算一次，最後一位可能差 1。',
    explainCoh: (p: string) => `沒有中間量測：兩條路徑分不出來，振幅先相加、再平方。P(0) = |½ + ½e^iφ|² = ${p}。`,
    explainInc: '中間量過了：每一次都已經確定走哪條路，箭頭不能再相加，只能把機率相加。P(0) = ¼ + ¼ = 0.5，與 φ 無關。',
    explainMix: (w: string, eta: string, coh: string, inc: string, p: string, v: string) =>
      `以機率 η 發生中間量測：P(0) = (1−η)·|和|² + η·(¼+¼) = ${w} × ${coh} + ${eta} × ${inc} = ${p}。條紋能見度 V = 1 − η = ${v}。`,
    controls: '參數',
    phi: 'φ（p(φ) 的角度）',
    eta: 'η（中間量測機率）',
    etaNote: 'η = 0：不量。η = 1：每次都量（對照組）。量測結果不看也一樣。',
    result: '輸出機率',
    vis: '能見度 V = 1 − η',
    range: 'P(0) 的範圍',
    fringe: '條紋：P(0) 對 φ',
    curveNow: (eta: string) => `精確，η = ${eta}`,
    curveRef: 'η = 0：cos²(φ/2)',
    mix: '古典混合：P(0) = 0.5（機率相加）',
    dotsLegend: '取樣點',
    xLabel: '相位 φ',
    sampleBtn: (k: number, n: number) => `在 ${k} 個 φ 各取樣 ${n} 次`,
    shotsOption: (n: number) => `${n} 次`,
    shotsLabel: '每個 φ 的取樣次數',
    busy: '取樣中…',
    clear: '清除取樣點',
    sampleError: '取樣沒有完成（取樣參數不合法或計算失敗），所以不顯示任何取樣點。請重新整理頁面後再試。',
    exactNote: '實線：由密度矩陣模擬算出的精確機率（Born rule）。實驗上，曲線上的每一個點都要在那個 φ 重複很多次才量得出來。',
    sampledNote: (n: number) => `圓點：在那個 φ 把「製備、跑完電路、量測」重複 ${n} 次，結果是 0 的次數所佔的比例。`,
    nearest: (phi: string, c: number, n: number, est: string, exact: string, se: string) =>
      `最接近目前 φ 的取樣點 φ = ${phi}：${c} / ${n} = ${est}（精確 ${exact}，標準誤差 ${se}）`,
    ariaCircuit: (phi: string, eta: string) => `電路：|0⟩，H，相位閘 φ = ${phi}，中間量測機率 ${eta}，H，量測`,
    ariaPhasor: '兩個輸出各自的兩條路徑振幅，頭尾相接',
    ariaFringe: 'P(0) 對相位 φ 的條紋圖',
  },
  en: {
    circuit: 'Circuit',
    gateNote: 'p(φ) is the phase gate: the amplitude via |0⟩ is unchanged, the amplitude via |1⟩ is multiplied by e^iφ, which turns its arrow by the angle φ. Lower-case p is the gate; capital P(0), P(1) are the probabilities of measuring 0, 1.',
    midMeter: 'mid measurement',
    phasors: 'Amplitudes of the two paths (arrows in the complex plane)',
    out: (k: number) => `Output ${k}`,
    via0: 'path via |0⟩: ½',
    via1Legend: 'path via |1⟩: ±½·e^iφ (+ for output 0, − for output 1)',
    resultant: 'resultant amplitude (the sum)',
    sumSq: '|sum|²',
    barCoh: '(1−η)·|sum|²',
    barInc: 'η·¼ + η·¼',
    roundNote: 'Printed probabilities and arrow lengths are rounded to 3 decimals, so recomputing from the printed values can differ by 1 in the last digit.',
    explainCoh: (p: string) => `No mid-circuit measurement: the paths cannot be told apart, so amplitudes add first and are squared afterwards. P(0) = |½ + ½e^iφ|² = ${p}.`,
    explainInc: 'Measured in the middle: every run has taken a definite path, so the arrows can no longer be added; only probabilities add. P(0) = ¼ + ¼ = 0.5 for every φ.',
    explainMix: (w: string, eta: string, coh: string, inc: string, p: string, v: string) =>
      `The middle measurement happens with probability η: P(0) = (1−η)·|sum|² + η·(¼+¼) = ${w} × ${coh} + ${eta} × ${inc} = ${p}. Fringe visibility V = 1 − η = ${v}.`,
    controls: 'Parameters',
    phi: 'φ (phase of p(φ))',
    eta: 'η (mid-measurement prob.)',
    etaNote: 'η = 0: never measured. η = 1: measured every run (control group). Nobody needs to look at the result.',
    result: 'Output probabilities',
    vis: 'visibility V = 1 − η',
    range: 'range of P(0)',
    fringe: 'Fringe: P(0) versus φ',
    curveNow: (eta: string) => `exact, η = ${eta}`,
    curveRef: 'η = 0: cos²(φ/2)',
    mix: 'classical mixture: P(0) = 0.5 (probabilities add)',
    dotsLegend: 'sampled points',
    xLabel: 'phase φ',
    sampleBtn: (k: number, n: number) => `Sample ${n} ${n === 1 ? 'shot' : 'shots'} at ${k} values of φ`,
    shotsOption: (n: number) => `${n} shots`,
    shotsLabel: 'Shots per value of φ',
    busy: 'Sampling…',
    clear: 'Clear samples',
    sampleError: 'Sampling did not finish (invalid sampling parameters or a failed computation), so no sampled points are shown. Reload the page and try again.',
    exactNote: 'Solid line: exact probability from the density-matrix simulation (Born rule). In an experiment every single point of this curve takes many repeated runs at that φ.',
    sampledNote: (n: number) => `Dots: at that φ, "prepare, run the circuit, measure" is repeated ${n} times; the dot is the fraction of runs that gave 0.`,
    nearest: (phi: string, c: number, n: number, est: string, exact: string, se: string) =>
      `Sampled point nearest the current φ, φ = ${phi}: ${c} / ${n} = ${est} (exact ${exact}, standard error ${se})`,
    ariaCircuit: (phi: string, eta: string) => `Circuit: |0⟩, H, phase gate φ = ${phi}, mid measurement with probability ${eta}, H, measurement`,
    ariaPhasor: 'The two path amplitudes for each output, drawn head to tail',
    ariaFringe: 'Fringe plot of P(0) versus the phase φ',
  },
} as const;

const COL_P0 = 'var(--c0)';
const COL_P1 = 'var(--c1)';
const COL_SUM = 'var(--accent)';
const COL_DOTS = 'var(--c2)';

function Arrow(p: { x1: number; y1: number; x2: number; y2: number; color: string; width?: number; opacity?: number }): JSX.Element {
  const dx = p.x2 - p.x1;
  const dy = p.y2 - p.y1;
  const len = Math.hypot(dx, dy);
  const w = p.width ?? 3;
  if (len < 1.5) return <circle cx={p.x1} cy={p.y1} r={w + 1} fill={p.color} opacity={p.opacity} />;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(11, len * 0.6);
  const bx = p.x2 - ux * head;
  const by = p.y2 - uy * head;
  const hw = head * 0.42;
  return (
    <g opacity={p.opacity}>
      <line x1={p.x1} y1={p.y1} x2={bx} y2={by} stroke={p.color} stroke-width={w} stroke-linecap="round" />
      <polygon points={`${p.x2},${p.y2} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}`} fill={p.color} />
    </g>
  );
}

function Meter(p: { x: number; y: number; size: number; label?: string }): JSX.Element {
  const h = p.size / 2;
  return (
    <g>
      <rect x={p.x - h} y={p.y - h} width={p.size} height={p.size} rx="4" style="fill:var(--surface)" stroke="var(--ink)" stroke-width="1.5" />
      <path d={`M ${p.x - h * 0.62} ${p.y + h * 0.35} A ${h * 0.62} ${h * 0.62} 0 0 1 ${p.x + h * 0.62} ${p.y + h * 0.35}`} fill="none" stroke="var(--ink)" stroke-width="1.5" />
      <line x1={p.x} y1={p.y + h * 0.35} x2={p.x + h * 0.5} y2={p.y - h * 0.5} stroke="var(--ink)" stroke-width="1.5" />
      {p.label && <text x={p.x} y={p.y + h + 15} text-anchor="middle" font-size="12">{p.label}</text>}
    </g>
  );
}

function Circuit(p: { phi: number; eta: number; t: (typeof T)[Lang] }): JSX.Element {
  const y = 58;
  const box = (x: number, w: number, label: string, sub?: string): JSX.Element => (
    <g>
      <rect x={x - w / 2} y={y - 19} width={w} height="38" rx="4" style="fill:var(--surface)" stroke="var(--ink)" stroke-width="1.5" />
      <text x={x} y={y + 6} text-anchor="middle" font-size="17" font-weight="700">{label}</text>
      {sub && <text x={x} y={y + 37} text-anchor="middle" font-size="12">{sub}</text>}
    </g>
  );
  return (
    <svg viewBox="0 0 460 110" role="img" aria-label={p.t.ariaCircuit(piFrac(p.phi, 3), fx(p.eta, 2))}>
      <text x="6" y={y + 6} font-size="17">|0⟩</text>
      <line x1="44" x2="398" y1={y} y2={y} stroke="var(--ink)" stroke-width="1.5" />
      <line x1="398" x2="452" y1={y - 2.5} y2={y - 2.5} stroke="var(--ink)" stroke-width="1.2" />
      <line x1="398" x2="452" y1={y + 2.5} y2={y + 2.5} stroke="var(--ink)" stroke-width="1.2" />
      {box(84, 38, 'H')}
      {box(170, 62, 'p(φ)', `φ = ${piFrac(p.phi, 3)}`)}
      {p.eta > 0 && (
        <g opacity={0.3 + 0.7 * p.eta}>
          <Meter x={252} y={y} size={38} />
          <text x={252} y={y - 31} text-anchor="middle" font-size="12" style="fill:var(--warn)">{p.t.midMeter} η = {fx(p.eta, 2)}</text>
          <rect x={229} y={y - 23} width="46" height="46" rx="6" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray={p.eta >= 1 ? undefined : '5 4'} />
        </g>
      )}
      {box(330, 38, 'H')}
      <Meter x={398} y={y} size={38} label="0 / 1" />
    </svg>
  );
}

/** One output's phasor diagram plus the bar that adds up its probability. */
function PhasorPanel(p: { k: 0 | 1; ox: number; paths: readonly [C, C]; eta: number; nums: Shown; t: (typeof T)[Lang] }): JSX.Element {
  const S = 180; // viewBox units per unit amplitude
  const oy = 126;
  const { ox, paths, eta, nums } = p;
  const a = paths[0];
  const sum = sumPaths(paths);
  const px = (c: C): number => ox + c[0] * S;
  const py = (c: C): number => oy - c[1] * S;
  // Bar segments: the two parts of weightedProb(), i.e. (1−η)·|sum|² and η·(¼+¼).
  const wCoh = (1 - eta) * coherentProb(paths);
  const wInc = eta * incoherentProb(paths);
  const by = 266;
  return (
    <g>
      <text x={ox} y="14" font-size="13" font-weight="700">{p.t.out(p.k)}: (1 {p.k === 0 ? '+' : '−'} e^iφ) / 2</text>
      {/* axes */}
      <line x1={ox - 10} x2={ox + S + 14} y1={oy} y2={oy} stroke="var(--line)" />
      <line x1={ox} x2={ox} y1={oy - S / 2 - 10} y2={oy + S / 2 + 10} stroke="var(--line)" />
      <text x={ox + S + 16} y={oy + 4} font-size="13" style="fill:var(--ink-2)">Re</text>
      <text x={ox + 5} y={oy - S / 2 - 2} font-size="13" style="fill:var(--ink-2)">Im</text>
      {[0.5, 1].map((v) => (
        <line key={v} x1={ox + v * S} x2={ox + v * S} y1={oy - 4} y2={oy + 4} stroke="var(--ink-2)" />
      ))}
      {/* every possible tip of the second arrow */}
      <circle cx={ox + S / 2} cy={oy} r={S / 2} fill="none" stroke="var(--grid)" stroke-width="1.5" stroke-dasharray="4 4" />
      {/* resultant under the two path arrows */}
      <Arrow x1={ox} y1={oy} x2={px(sum)} y2={py(sum)} color={COL_SUM} width={8} opacity={0.55 * (1 - eta)} />
      <g opacity={pathOpacity(eta)}>
        <Arrow x1={ox} y1={oy} x2={px(a)} y2={py(a)} color={COL_P0} width={5} />
        <Arrow x1={px(a)} y1={py(a)} x2={px(sum)} y2={py(sum)} color={COL_P1} />
      </g>
      {/* After the circle and the arrows, which cross these labels; on a plate, because the outline alone
          leaves a bit of the arrow above the decimal point ("0:5"). */}
      {['0.5', '1'].map((label) => (
        <g key={label}>
          <rect x={ox + Number(label) * S - label.length * 4} y={oy + 8} width={label.length * 8} height="12" style="fill:var(--surface)" />
          <text class="halo" x={ox + Number(label) * S} y={oy + 19} text-anchor="middle" font-size="13" style="fill:var(--ink-2)">{label}</text>
        </g>
      ))}
      <text x={ox + S / 2} y={oy + S / 2 + 18} text-anchor="middle" font-size="13" style={`fill:${eta > 0 ? 'var(--ink-2)' : 'var(--ink)'}`}>
        {p.t.sumSq} = {nums.length[p.k]}² = {nums.coherent[p.k]}
      </text>
      {/* probability bar: coherent part + the two incoherent quarters */}
      <rect x={ox} y={by} width={S} height="16" fill="none" stroke="var(--line)" />
      <rect x={ox} y={by} width={wCoh * S} height="16" fill={COL_SUM} />
      <rect x={ox + wCoh * S} y={by} width={(wInc / 2) * S} height="16" fill={COL_P0} />
      <rect x={ox + (wCoh + wInc / 2) * S} y={by} width={(wInc / 2) * S} height="16" fill={COL_P1} />
      {[0, 0.5, 1].map((v) => (
        <text key={v} x={ox + v * S} y={by + 31} text-anchor="middle" font-size="13" style="fill:var(--ink-2)">{v}</text>
      ))}
      <text x={ox + S / 2} y={by - 6} text-anchor="middle" font-size="14" font-weight="700">P({p.k}) = {nums.p[p.k]}</text>
      <text x={ox} y={by + 50} font-size="13" style="fill:var(--ink-2)">
        = {nums.wCoh}×{nums.coherent[p.k]} + {nums.wInc}×{nums.incoherent}
      </text>
    </g>
  );
}

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const t = T[lang];
  const [s, set] = useUrlState(DEFAULTS);
  const sampler = useSampler();
  // The URL can carry anything: only the validated values are used, for computing and for display alike.
  const { phi, eta, shots, seed } = readState(s);
  /** Parameters of the samples asked for last; null before the first run. */
  const [sampledFor, setSampledFor] = useState<string | null>(null);

  const probs = fringeProbs(phi, eta);
  const nums = shown(phi, eta); // every printed number comes from here
  const paths = useMemo(() => pathAmplitudes(phi), [phi]);
  const curve = useMemo(() => fringeCurve(eta), [eta]);
  const reference = useMemo(() => fringeCurve(0), []);
  const phis = useMemo(() => sweepPhis(), []);

  // Samples belong to one (η, shots, seed); φ is the x axis of the plot, so moving it keeps them.
  // The effect frees the worker; `sampledFor` keeps old counts off the screen in the render before it runs.
  const key = sweepKey(eta, shots, seed);
  /** The key of the last run asked for. */
  const runKey = useRef('');
  const clearSamples = sampler.clear;
  useEffect(() => {
    // This effect can run after the click that follows a change (a tap is that fast): a run that was
    // already started for the new key must not be cancelled.
    if (runKey.current !== key) clearSamples();
  }, [key, clearSamples]);

  const zeros = sampledFor === key ? sweepZeros(sampler.counts, shots) : null;
  const dots = zeros ? phis.map((x, i) => [x, zeros[i]! / shots] as const) : [];
  const near = nearestSweepIndex(phi);
  const nearNums = zeros ? shownSample(zeros[near]!, shots, phis[near]!, eta) : null;

  const explain =
    eta <= 0
      ? t.explainCoh(nums.p[0])
      : eta >= 1
        ? t.explainInc
        : t.explainMix(nums.wCoh, nums.wInc, nums.coherent[0], nums.incoherent, nums.p[0], nums.visibility);

  return (
    <div class="w w-grid">
      <div class="w-col">
        <div class="w-panel">
          <h3>{t.circuit}</h3>
          <Circuit phi={phi} eta={eta} t={t} />
          <p class="w-note">{t.gateNote}</p>
        </div>
        <div class="w-panel">
          <h3>{t.phasors}</h3>
          <svg viewBox="0 0 490 322" role="img" aria-label={`${t.ariaPhasor}: P(0) = ${nums.p[0]}, P(1) = ${nums.p[1]}`}>
            <PhasorPanel k={0} ox={22} paths={paths.out0} eta={eta} nums={nums} t={t} />
            <PhasorPanel k={1} ox={270} paths={paths.out1} eta={eta} nums={nums} t={t} />
          </svg>
          <div class="w-row" style="font-size:0.82em;gap:0.4em 1.2em;margin-top:0.3em">
            <span><span style={`color:${COL_P0}`}>━▶</span> {t.via0}</span>
            <span><span style={`color:${COL_P1}`}>━▶</span> {t.via1Legend}</span>
            <span><span style={`color:${COL_SUM}`}>━▶</span> {t.resultant}</span>
          </div>
          <div class="w-row" style="font-size:0.82em;gap:0.4em 1.2em">
            <span><span style={`color:${COL_SUM}`}>■</span> {t.barCoh}</span>
            <span><span style={`color:${COL_P0}`}>■</span><span style={`color:${COL_P1}`}>■</span> {t.barInc}</span>
          </div>
          <p class="w-note">{t.roundNote}</p>
        </div>
        <div class="w-explain">{explain}</div>
      </div>

      <div class="w-col">
        <div class="w-panel">
          <h3>{t.controls}</h3>
          <Slider label={t.phi} value={phi} min={0} max={TWO_PI} step={PHI_STEP} format={(v) => `${piFrac(v, 3)} = ${deg(v)}`} onChange={(v) => set({ phi: v })} />
          <Slider label={t.eta} value={eta} min={0} max={1} step={ETA_STEP} format={(v) => fx(v, 2)} onChange={(v) => set({ eta: v })} />
          <p class="w-note">{t.etaNote}</p>
        </div>

        {/* Directly under the sliders: the tasks sweep φ while watching this plot, also in lecture mode. */}
        <div class="w-panel">
          {/* The line is exact, the dots are sampled: one badge for each. */}
          <h3>{t.fringe} <ModeBadge sampled={false} lang={lang} /> {zeros && <ModeBadge sampled lang={lang} shots={shots} />}</h3>
          <Curve
            series={[
              { points: reference, color: 'var(--ink-2)', dashed: true, label: t.curveRef },
              { points: curve, color: COL_SUM, label: t.curveNow(nums.wInc) },
              ...(zeros ? [{ points: dots, color: COL_DOTS, dots: true }] : []),
            ]}
            xRange={[0, TWO_PI]}
            yRange={[-0.06, 1.3]}
            xTicks={[[0, '0'], [Math.PI / 2, 'π/2'], [Math.PI, 'π'], [(3 * Math.PI) / 2, '3π/2'], [TWO_PI, '2π']]}
            yTicks={[[0, '0'], [0.25, '0.25'], [0.5, '0.5'], [0.75, '0.75'], [1, '1']]}
            hLines={[{ y: 0.5, color: 'var(--warn)', label: '' }]}
            markers={[{ x: phi, y: probs[0], color: COL_SUM, label: nums.p[0] }]}
            xLabel={t.xLabel}
            yLabel="P(0)"
            height={250}
            ariaLabel={`${t.ariaFringe}, ${t.mix}`}
          />
          {/* The 0.5 line is named here, not on the plot, where the marker's value would be printed over it. */}
          <div class="w-row" style="font-size:0.82em;gap:0.4em 1.2em;margin-top:0.3em">
            <span><span style="display:inline-block;width:1.6em;border-top:0.14em dashed var(--warn);vertical-align:middle" aria-hidden="true" /> {t.mix}</span>
            {zeros && <span><span style={`color:${COL_DOTS}`}>●</span> {t.dotsLegend}</span>}
          </div>
          <p class="w-note">{t.exactNote}</p>
          {zeros && <p class="w-note">{t.sampledNote(shots)}</p>}
          {zeros && nearNums && (
            <p class="w-note mono">
              {t.nearest(piFrac(phis[near]!, 3), zeros[near]!, shots, nearNums.estimate, nearNums.exact, nearNums.stdErr)}
            </p>
          )}
          {sampler.error && <p class="w-note" role="alert" style="color:var(--warn)">{t.sampleError}</p>}
          <div class="w-row" style="margin-top:0.5em">
            <button
              type="button"
              class="btn primary"
              disabled={sampler.busy}
              onClick={() => {
                runKey.current = key;
                setSampledFor(key);
                sampler.run(sweepJobs(eta, shots, seed));
              }}
            >
              {sampler.busy ? t.busy : t.sampleBtn(SWEEP_POINTS, shots)}
            </button>
            <select value={shots} onChange={(e) => set({ shots: Number((e.currentTarget as HTMLSelectElement).value) })} aria-label={t.shotsLabel}>
              {SHOT_OPTIONS.map((n) => <option value={n} key={n}>{t.shotsOption(n)}</option>)}
            </select>
            <SeedInput value={seed} onChange={(v) => set({ seed: v })} lang={lang} />
            {zeros && <button type="button" class="btn" onClick={clearSamples}>{t.clear}</button>}
          </div>
        </div>

        <div class="w-panel">
          <h3>{t.result} <ModeBadge sampled={false} lang={lang} /></h3>
          <div class="w-row" style="gap:0.4em 2em">
            <span class="w-big">P(0) = {nums.p[0]}</span>
            <span class="w-big" style="color:var(--ink-2)">P(1) = {nums.p[1]}</span>
          </div>
          <Readout
            rows={[
              [t.vis, nums.visibility],
              [t.range, `${nums.lo} … ${nums.hi}`],
            ]}
          />
        </div>
      </div>
    </div>
  );
}
