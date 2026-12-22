import type { DayForecast } from './forecast';
import { onshoreComponent, ORIENTATIONS, waveExposure } from './geo';

export type Regime = 'levante' | 'poniente' | 'norte' | 'sur' | 'calma';
/** How the wind meets a stretch of coast: from the land, along it, or from the sea. */
export type Exposure = 'tierra' | 'costado' | 'mar';

export const REGIME_LABEL: Record<Regime, string> = {
  levante: 'Levante (E)', poniente: 'Poniente (O)', norte: 'Viento del norte', sur: 'Viento del sur', calma: 'Calma',
};

/** Bearing the wind blows FROM for each named regime. */
const REGIME_DIR = { levante: 90, poniente: 270 } as const;

export function regimeOf(windFromDeg: number | null | undefined, kmh?: number | null): Regime {
  if (windFromDeg == null || (kmh != null && kmh < 6)) return 'calma';
  const d = ((windFromDeg % 360) + 360) % 360;
  return d >= 45 && d < 135 ? 'levante' : d >= 135 && d < 225 ? 'sur' : d >= 225 && d < 315 ? 'poniente' : 'norte';
}

export function exposureOf(windFromDeg: number | null | undefined, orientation: number | undefined): Exposure | null {
  if (windFromDeg == null || orientation == null) return null;
  const on = onshoreComponent(windFromDeg, orientation);
  return on > 0.5 ? 'mar' : on < -0.5 ? 'tierra' : 'costado';
}

export const EXPOSURE_TEXT: Record<Exposure, string> = {
  tierra: 'viento de tierra: mar más calmado',
  costado: 'viento de costado',
  mar: 'viento de cara al mar: mar picado y agua sucia',
};

/** 0-100: how comfortable this coast is under a steady wind from `fromDeg` (offshore calm sea scores high). */
export function windFit(fromDeg: number, orientation: number): number {
  const onshore = onshoreComponent(fromDeg, orientation);
  const exposure = waveExposure(fromDeg, orientation);
  return Math.round(100 * (0.6 * ((1 - onshore) / 2) + 0.4 * (1 - exposure)));
}

export interface BestRegime {
  better: 'levante' | 'poniente' | 'indiferente';
  levante: { score: number; exposure: Exposure };
  poniente: { score: number; exposure: Exposure };
  /** Short sentence for the UI. */
  text: string;
}

const facing = (o: number) => ORIENTATIONS.reduce((a, b) => (Math.abs(((b.deg - o + 540) % 360) - 180) < Math.abs(((a.deg - o + 540) % 360) - 180) ? b : a)).label;

/** Whether a coast facing `orientation` fishes better with levante (E wind) or poniente (W wind). */
export function bestRegime(orientation: number | undefined): BestRegime | null {
  if (orientation == null) return null;
  const l = windFit(REGIME_DIR.levante, orientation);
  const p = windFit(REGIME_DIR.poniente, orientation);
  const el = exposureOf(REGIME_DIR.levante, orientation) as Exposure;
  const ep = exposureOf(REGIME_DIR.poniente, orientation) as Exposure;
  const better = Math.abs(l - p) < 12 ? 'indiferente' : l > p ? 'levante' : 'poniente';
  const head = `Costa orientada al ${facing(orientation)}. Con levante: ${EXPOSURE_TEXT[el]}. Con poniente: ${EXPOSURE_TEXT[ep]}.`;
  const tail = better === 'indiferente' ? ' Aguanta bien los dos.' : ` Mejor con ${better}.`;
  return { better, levante: { score: l, exposure: el }, poniente: { score: p, exposure: ep }, text: head + tail };
}

export interface DayWind {
  fromDeg: number | null;
  kmh: number | null;
  regime: Regime;
}

/** Prevailing wind of a day (vector mean weighted by speed) over the given hours, or the whole day. */
export function dayWind(day: DayForecast, from = 0, to = 24): DayWind {
  let x = 0, y = 0, sum = 0, n = 0;
  for (const h of day.hours) {
    const { windKmh: k, windDirDeg: d } = h.point;
    if (h.hour < from || h.hour >= to || k == null || d == null) continue;
    const r = (d * Math.PI) / 180;
    x += k * Math.sin(r);
    y += k * Math.cos(r);
    sum += k;
    n++;
  }
  if (!n) return { fromDeg: null, kmh: null, regime: 'calma' };
  const kmh = sum / n;
  const fromDeg = (((Math.atan2(x, y) * 180) / Math.PI) + 360) % 360;
  return { fromDeg, kmh, regime: regimeOf(fromDeg, kmh) };
}
