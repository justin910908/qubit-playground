/** Topic 1 — the qubit and the Bloch sphere. Physics: docs/physics.md §0.3–0.5, §1. */
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { blochState, probabilities } from '../../core';
import type { Lang } from '../../platform/i18n';
import { BlochSphere } from '../../platform/ui/BlochSphere';
import { AmplitudeBars, Bars, PhaseLegend } from '../../platform/ui/charts';
import { ModeBadge, Readout, SeedInput, Slider, Tabs } from '../../platform/ui/controls';
import { deg, fx, pct, piFrac } from '../../platform/ui/format';
import { useTween, useUrlState } from '../../platform/ui/hooks';
import { type Sampler, useSampler } from '../../platform/ui/useSampler';
import { isStateHash } from '../../platform/urlstate';
import {
  ALPHA_SLIDER, type Angles, BASIS_AXIS, BASIS_LABELS, type Basis, DEFAULTS, type GateId, type GateOverlay, PHASE_SLIDER, type Params, SHOT_OPTIONS, type ShotNote, THETA_SLIDER, type Vec3,
  anglesFromVec, degToRad, drawnTrail, drawnVector, liveOverlay, measureProbs, pressGate, pressMeasure, radToDeg, sampleKey, sanitize, stdError, vecFromAngles,
} from './logic';

const T = {
  zh: {
    state: '狀態',
    theta: 'θ（極角）',
    phi: 'φ（相對相位）',
    gamma: 'γ（全域相位）',
    amps: '兩個振幅 c₀、c₁（高度＝大小，顏色與指針＝相位）',
    ampsAria: '振幅的大小與相位',
    zProbs: '沿 z 軸量測',
    gates: '閘＝旋轉',
    angle: 'α（旋轉角）',
    lastGate: (g: string, axis: string, a: string) => `${g}：繞 ${axis} 軸轉 ${a}`,
    measure: '量測',
    basis: '量測基底',
    once: '量測一次（塌縮）',
    sample: '取樣',
    shotsLabel: '取樣次數',
    shots: (n: number) => `${n} 次`,
    outcome: '這次量到',
    collapsed: '，狀態已塌縮到球上對應的點。',
    sampledNote: '取樣＝把同一個狀態重新製備這麼多次，每次量一下。虛線是精確機率，誤差棒是 ±1 個標準誤差。',
    exactNote: '由 Born rule 算出：P(±) = (1 ± r·m)/2。+、− 是量測軸的兩端，r 是 Bloch 向量（球上的箭頭），m 是沿量測軸的單位向量。',
    sampleLine: (label: string, k: number, n: number, est: string, exact: string, se: string) => `${label}：${k} / ${n} = ${est}（精確機率 ${exact}，標準誤差 ${se} 個百分點）`,
    samplerError: '取樣失敗，沒有結果可以顯示。請再按一次「取樣」。',
    probsAria: (basis: string, sampled: boolean) => `${basis} 基底的${sampled ? '取樣頻率' : '精確機率'}`,
    sphereAria: (th: string, ph: string) => `Bloch 球：θ = ${th}，φ = ${ph}`,
    showExact: '回到精確機率',
    anti: '顯示正交態（球的正對面）',
    drag: '拖曳箭頭尖端：移動狀態　拖曳其他地方：旋轉視角（箭頭在球的背面時抓不到，先把球轉過來）',
    globalNote: '拉 γ：兩個指針一起轉，球上的點與所有機率都不變。',
    relPhase: '相對相位 φ',
    busy: '取樣中…',
  },
  en: {
    state: 'State',
    theta: 'θ (polar angle)',
    phi: 'φ (relative phase)',
    gamma: 'γ (global phase)',
    amps: 'The two amplitudes c₀, c₁ (height = magnitude, colour and needle = phase)',
    ampsAria: 'Magnitude and phase of the amplitudes',
    zProbs: 'Measured along z',
    gates: 'Gates are rotations',
    angle: 'α (rotation angle)',
    lastGate: (g: string, axis: string, a: string) => `${g}: rotate about the ${axis} axis by ${a}`,
    measure: 'Measurement',
    basis: 'Basis',
    once: 'Measure once (collapse)',
    sample: 'Sample',
    shotsLabel: 'Number of shots',
    shots: (n: number) => `${n} shots`,
    outcome: 'This shot gave',
    collapsed: '; the state collapsed to that point on the sphere.',
    sampledNote: 'Sampling = prepare the same state that many times and measure each copy. Dashed lines: exact probabilities; error bars: ±1 standard error.',
    exactNote: 'From the Born rule: P(±) = (1 ± r·m)/2. + and − are the two ends of the measurement axis, r is the Bloch vector (the arrow on the sphere) and m the unit vector along the axis.',
    sampleLine: (label: string, k: number, n: number, est: string, exact: string, se: string) => `${label}: ${k} / ${n} = ${est} (exact probability ${exact}, standard error ${se} percentage points)`,
    samplerError: 'Sampling failed, so there is no result to show. Press "Sample" again.',
    probsAria: (basis: string, sampled: boolean) => `${sampled ? 'Sampled frequencies' : 'Exact probabilities'} in the ${basis} basis`,
    sphereAria: (th: string, ph: string) => `Bloch sphere: θ = ${th}, φ = ${ph}`,
    showExact: 'Back to exact probabilities',
    anti: 'Show the orthogonal state (opposite point)',
    drag: 'Drag the arrow tip to move the state; drag elsewhere to rotate the view (an arrow on the far side cannot be grabbed: rotate the view first)',
    globalNote: 'Move γ: both needles turn together; the point on the sphere and every probability stay put.',
    relPhase: 'relative phase φ',
    busy: 'Sampling…',
  },
} as const;

const AXIS_NAME: Record<GateId, string> = { X: 'x', Y: 'y', Z: 'z', H: '(x+z)/√2', S: 'z', T: 'z', Rx: 'x', Ry: 'y', Rz: 'z' };
const FIXED_GATES: readonly GateId[] = ['X', 'Y', 'Z', 'H', 'S', 'T'];
const ANGLE_GATES: readonly GateId[] = ['Rx', 'Ry', 'Rz'];
const BASIS_TABS: ReadonlyArray<{ value: Basis; label: string }> = [{ value: 'z', label: 'Z' }, { value: 'x', label: 'X' }, { value: 'y', label: 'Y' }];
/** Duration of the rotation animation after a gate button. */
const GATE_MS = 650;

/** Angle as "0.500π = 90.0°". */
const angleText = (rad: number): string => `${piFrac(rad, 3)} = ${deg(rad)}`;

/**
 * The line under the sampled bars: count, relative frequency, exact probability and standard error,
 * e.g. "|0⟩: 47 / 100 = 47.00% (exact probability 50.00%, standard error 5.00 percentage points)".
 */
export function sampleLineText(lang: Lang, label: string, count: number, shots: number, exact: number): string {
  return T[lang].sampleLine(label, count, shots, pct(count / shots, 2), pct(exact, 2), fx(stdError(exact, shots) * 100, 2));
}

type UrlState = typeof DEFAULTS;

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const [s, set] = useUrlState(DEFAULTS);
  return <BlochView lang={lang} s={s} set={set} />;
}

/**
 * The widget for a given URL state (separate from the hook so that tests can render any state).
 * `sampler` and `sampledFor` exist for tests only: a stand-in for the sampling worker, and the
 * sampleKey() its counts belong to. The page never passes them.
 */
export function BlochView(props: { lang: Lang; s: Readonly<UrlState>; set: (patch: Partial<UrlState>) => void; sampler?: Sampler; sampledFor?: string }): JSX.Element {
  const { lang, s, set } = props;
  const t = T[lang];
  // The URL is user input: from here on only the checked values are used, for display AND computation.
  const p = sanitize(s);
  const tween = useTween();
  const ownSampler = useSampler();
  const sampler = props.sampler ?? ownSampler;
  const [gate, setGate] = useState<GateOverlay | null>(null);
  const [shot, setShot] = useState<ShotNote | null>(null);
  const [sampledKey, setSampledKey] = useState(props.sampledFor ?? '');
  const shotCounter = useRef(0);
  // What the next button press acts on: refreshed on every render and written by `commit`,
  // so presses that arrive before the next render still build on each other.
  const current = useRef<Params>(p);
  current.current = p;

  const state = useMemo(() => blochState(p.th, p.ph, p.g), [p.th, p.ph, p.g]);
  const amplitudeProbs = probabilities(state);
  const r = vecFromAngles(p.th, p.ph);
  const probs = measureProbs(r, p.basis);
  const m = BASIS_AXIS[p.basis];

  // Overlays (the last gate's rotation, the last single shot) are shown only while the widget is
  // still in the state they belong to; see liveOverlay() in logic.ts.
  const liveGate = liveOverlay(gate, p);
  const liveShot = liveOverlay(shot, p);
  const shown = drawnVector(gate, p);
  const trail = drawnTrail(gate, p);

  // Samples belong to one (state, basis, shots, seed). They are shown only while the widget is
  // still there; everything else on screen is exact.
  const key = sampleKey(p);
  const counts = sampledKey === key ? sampler.counts?.[0] : undefined;
  const est: readonly [number, number] = counts ? [counts[0]! / p.shots, counts[1]! / p.shots] : probs;
  const stderr = stdError(probs[0], p.shots);
  const clearSamples = sampler.clear;
  /** The key of the last run asked for. */
  const runKey = useRef('');
  useEffect(() => {
    // This effect can run after the click that follows a change (a tap is that fast): a run that was
    // already started for the new key must not be cancelled.
    if (runKey.current !== key) clearSamples();
  }, [key, clearSamples]);

  // A preset link, Reset or Back replaced the state from outside: nothing of the old state may stay on screen.
  useEffect(() => {
    const onHash = (): void => {
      if (!isStateHash(location.hash)) return;
      tween.cancel();
      setGate(null);
      setShot(null);
      clearSamples();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [tween, clearSamples]);

  /** The URL state is the single source of truth: every change goes through here, at once. */
  const commit = (patch: Partial<Params>): void => {
    current.current = { ...current.current, ...patch };
    set(patch);
  };

  /** A gate button: the new state is committed immediately; the animation only draws the way there. */
  const apply = (id: GateId): void => {
    const cur = current.current;
    const { next, overlay } = pressGate(cur, id, cur.ang);
    tween.cancel();
    setShot(null);
    commit(next);
    setGate(overlay);
    tween(GATE_MS, (q) => setGate((o) => (o && o.target === overlay.target ? { ...o, progress: q } : o)));
  };

  /** Sliders and dragging: the state is set by hand, so the last gate's rotation and the last shot no longer apply. */
  const moveTo = (patch: Partial<Angles>): void => {
    tween.cancel();
    setGate(null);
    setShot(null);
    commit(patch);
  };

  const measureOnce = (): void => {
    const cur = current.current;
    shotCounter.current += 1;
    const { next, note } = pressMeasure(cur, cur.basis, cur.seed, shotCounter.current);
    tween.cancel();
    setGate(null);
    commit(next);
    setShot(note);
  };

  const runSample = (): void => {
    runKey.current = key;
    setSampledKey(key);
    sampler.run([{ probs: [probs[0], probs[1]], shots: p.shots, seed: p.seed }]);
  };

  return (
    <div class="w w-grid">
      <div class="w-col sticky">
        <BlochSphere
          vectors={[
            { v: shown, label: '|ψ⟩' },
            ...(p.anti ? [{ v: [-shown[0], -shown[1], -shown[2]] as Vec3, color: 'var(--c2)', label: '⟂', ghost: true }] : []),
          ]}
          axis={liveGate ? { n: liveGate.axis, label: AXIS_NAME[liveGate.id] } : undefined}
          trail={trail}
          measureAxis={m}
          onDrag={(v) => moveTo(anglesFromVec(v))}
          ariaLabel={t.sphereAria(deg(p.th), deg(p.ph))}
        />
        <p class="w-note" style="text-align:center">{t.drag}</p>
        <label class="w-row" style="justify-content:center;font-size:0.9em">
          <input type="checkbox" checked={p.anti} onChange={(e) => commit({ anti: (e.currentTarget as HTMLInputElement).checked })} />
          {t.anti}
        </label>
        {liveGate && (
          <div class="w-explain">
            {t.lastGate(liveGate.id, AXIS_NAME[liveGate.id], ANGLE_GATES.includes(liveGate.id) ? angleText(liveGate.angle) : deg(liveGate.angle))}
          </div>
        )}
      </div>

      <div class="w-col">
        <div class="w-panel">
          <h3>{t.state}</h3>
          <Slider label={t.theta} value={radToDeg(p.th)} {...THETA_SLIDER} format={() => angleText(p.th)} onChange={(d) => moveTo({ th: degToRad(d) })} />
          <Slider label={t.phi} value={radToDeg(p.ph)} {...PHASE_SLIDER} format={() => angleText(p.ph)} onChange={(d) => moveTo({ ph: degToRad(d) })} />
          <Slider label={t.gamma} value={radToDeg(p.g)} {...PHASE_SLIDER} format={() => angleText(p.g)} onChange={(d) => moveTo({ g: degToRad(d) })} />
          <p class="w-note">{t.globalNote}</p>
        </div>

        {/* Directly under the sliders: Task 2 moves φ while watching these bars, also in lecture mode. */}
        <div class="w-panel">
          <h3>{t.measure} <ModeBadge sampled={counts !== undefined} lang={lang} shots={p.shots} /></h3>
          <div class="w-row">
            <span>{t.basis}</span>
            <Tabs value={p.basis} onChange={(b) => commit({ basis: b })} options={BASIS_TABS} label={t.basis} />
          </div>
          <Bars
            values={est}
            labels={BASIS_LABELS[p.basis]}
            max={1}
            width={300}
            height={125}
            color={counts ? 'var(--c1)' : 'var(--c0)'}
            reference={counts ? probs : undefined}
            errors={counts ? [stderr, stderr] : undefined}
            showValues
            valueDigits={counts ? Math.max(3, Math.round(Math.log10(p.shots))) : 3}
            yLabel="P"
            ariaLabel={t.probsAria(p.basis.toUpperCase(), counts !== undefined)}
          />
          <p class="w-note">{counts ? t.sampledNote : t.exactNote}</p>
          {counts && (
            <p class="w-note mono">
              {sampleLineText(lang, BASIS_LABELS[p.basis][0], counts[0]!, p.shots, probs[0])}
            </p>
          )}
          {sampler.error && <p class="w-note" role="alert">{t.samplerError}</p>}
          <div class="w-row" style="margin-top:0.5em">
            <button type="button" class="btn" onClick={measureOnce}>{t.once}</button>
            <button type="button" class="btn primary" disabled={sampler.busy} onClick={runSample}>
              {sampler.busy ? t.busy : t.sample}
            </button>
            <select value={p.shots} aria-label={t.shotsLabel} onChange={(e) => commit({ shots: Number((e.currentTarget as HTMLSelectElement).value) })}>
              {SHOT_OPTIONS.map((n) => <option value={n} key={n}>{t.shots(n)}</option>)}
            </select>
            <SeedInput value={p.seed} onChange={(v) => commit({ seed: v })} lang={lang} />
            {counts && <button type="button" class="btn" onClick={clearSamples}>{t.showExact}</button>}
          </div>
          {liveShot && <div class="w-explain" style="margin-top:0.6em">{t.outcome} <strong class="mono">{liveShot.label}</strong>{t.collapsed}</div>}
        </div>

        <div class="w-panel">
          <h3>{t.amps}</h3>
          <AmplitudeBars re={state.re} im={state.im} labels={['|0⟩', '|1⟩']} width={300} height={150} ariaLabel={t.ampsAria} />
          <PhaseLegend lang={lang} />
          {/* The badge belongs to these two numbers only: the bars above are amplitudes, not probabilities. */}
          <div class="w-h" style="margin:0.6em 0 0.2em">{t.zProbs} <ModeBadge sampled={false} lang={lang} /></div>
          <Readout
            rows={[
              ['P(0) = |c₀|²', fx(amplitudeProbs[0]!, 4)],
              ['P(1) = |c₁|²', fx(amplitudeProbs[1]!, 4)],
            ]}
          />
          <hr style="border:0;border-top:1px solid var(--line);margin:0.5em 0" />
          <Readout
            rows={[
              [t.relPhase, angleText(p.ph)],
              ['r = (x, y, z)', `(${fx(r[0], 3)}, ${fx(r[1], 3)}, ${fx(r[2], 3)})`],
            ]}
          />
        </div>

        <div class="w-panel">
          <h3>{t.gates}</h3>
          <div class="w-row">
            {FIXED_GATES.map((g) => (
              <button type="button" class="btn gate" key={g} onClick={() => apply(g)}>{g}</button>
            ))}
          </div>
          <div class="w-row" style="margin-top:0.5em">
            {ANGLE_GATES.map((g) => (
              <button type="button" class="btn gate" key={g} onClick={() => apply(g)}>{g}(α)</button>
            ))}
          </div>
          <Slider label={t.angle} value={radToDeg(p.ang)} {...ALPHA_SLIDER} format={() => angleText(p.ang)} onChange={(d) => commit({ ang: degToRad(d) })} />
        </div>
      </div>
    </div>
  );
}
