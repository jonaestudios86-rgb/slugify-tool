import type { Spot } from './types';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

interface PlanOption {
  when: TimeOfDay[];
  technique: string;
  lure: string;
}

export interface Species {
  id: string;
  name: string;
  tempMin: number;
  tempMax: number;
  /** Peak season months (1-12), inclusive; may wrap the year end. */
  seasonFrom: number;
  seasonTo: number;
  peak: TimeOfDay[];
  /** Typical casting distance from shore, metres. */
  castM: [number, number];
  /** Nearshore wave height range (m) the species is happiest in. */
  waveM: [number, number];
  options: PlanOption[];
}

/** Rule-of-thumb data for common Spanish coastal species. Tune freely: it is a guide, not science. */
export const SPECIES: Species[] = [
  {
    id: 'lubina', name: 'Lubina', tempMin: 11, tempMax: 23, seasonFrom: 10, seasonTo: 4,
    peak: ['dawn', 'dusk', 'night'], castM: [20, 50], waveM: [0.3, 1.4],
    options: [
      { when: ['dawn', 'dusk', 'night'], technique: 'Corcheo (flotador deslizante)', lure: 'Paseante (stickbait)' },
      { when: ['day'], technique: 'Spinning desde costa', lure: 'Vinilo (shad/paddle tail)' },
    ],
  },
  {
    id: 'dorada', name: 'Dorada', tempMin: 15, tempMax: 26, seasonFrom: 6, seasonTo: 11,
    peak: ['dawn', 'dusk', 'night'], castM: [40, 80], waveM: [0.2, 1.0],
    options: [{ when: ['dawn', 'day', 'dusk', 'night'], technique: 'Fondo (surfcasting)', lure: 'Gamba, coquina o mejillón' }],
  },
  {
    id: 'sargo', name: 'Sargo', tempMin: 14, tempMax: 24, seasonFrom: 4, seasonTo: 11,
    peak: ['dawn', 'day', 'dusk'], castM: [10, 30], waveM: [0, 0.8],
    options: [{ when: ['dawn', 'day', 'dusk', 'night'], technique: 'Lance con boya', lure: 'Pan, gamba o coquina' }],
  },
  {
    id: 'palometa', name: 'Palometa', tempMin: 18, tempMax: 27, seasonFrom: 6, seasonTo: 10,
    peak: ['dawn', 'dusk'], castM: [30, 60], waveM: [0, 0.6],
    options: [{ when: ['dawn', 'day', 'dusk', 'night'], technique: 'Spinning ligero', lure: 'Cucharilla o jig' }],
  },
  {
    id: 'calamar', name: 'Calamar', tempMin: 13, tempMax: 22, seasonFrom: 10, seasonTo: 3,
    peak: ['dusk', 'night'], castM: [15, 40], waveM: [0, 0.5],
    options: [{ when: ['dawn', 'day', 'dusk', 'night'], technique: 'Eging desde costa', lure: 'Jibia (egi)' }],
  },
  {
    id: 'caballa', name: 'Caballa', tempMin: 14, tempMax: 22, seasonFrom: 3, seasonTo: 6,
    peak: ['dawn', 'dusk', 'day'], castM: [20, 50], waveM: [0, 0.8],
    options: [{ when: ['dawn', 'day', 'dusk', 'night'], technique: 'Spinning ligero o sabiki', lure: 'Plumas o cucharilla' }],
  },
];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const inSeason = (sp: Species, month: number) =>
  sp.seasonFrom <= sp.seasonTo ? month >= sp.seasonFrom && month <= sp.seasonTo : month >= sp.seasonFrom || month <= sp.seasonTo;

export interface Suitability {
  total: number;
  temp: number;
  season: number;
  tod: number;
}

export function suitability(sp: Species, waterTempC: number | null, month: number, tod: TimeOfDay): Suitability {
  let temp = 0.7;
  if (waterTempC != null) {
    const d = waterTempC < sp.tempMin ? sp.tempMin - waterTempC : waterTempC > sp.tempMax ? waterTempC - sp.tempMax : 0;
    temp = Math.max(0, 1 - d / 6);
  }
  const season = inSeason(sp, month) ? 1 : 0.4;
  const todFit = sp.peak.includes(tod) ? 1 : 0.5;
  return { total: 0.4 * temp + 0.3 * season + 0.3 * todFit, temp, season, tod: todFit };
}

/** Species to consider for a spot: those the user listed that we know, otherwise all. */
export function candidateSpecies(spot: Pick<Spot, 'species'>): Species[] {
  const wanted = spot.species.map(norm);
  const known = SPECIES.filter((s) => wanted.some((w) => w.includes(norm(s.name)) || norm(s.name).includes(w)));
  return known.length ? known : SPECIES;
}

export interface PlanWindow {
  role: 'Ventana principal' | 'Alternativa' | 'Plan B';
  startHour: number;
  /** Exclusive end hour. */
  endHour: number;
  species: string;
  technique: string;
  lure: string;
  reason: string;
}

export interface WindowInput {
  startHour: number;
  endHour: number;
  tod: TimeOfDay;
}

export function reasonFor(s: Suitability): string {
  const parts: string[] = [];
  if (s.temp >= 0.99) parts.push('la temperatura del agua está dentro del rango que favorece a la especie');
  if (s.tod >= 0.99) parts.push('la hora coincide con el pico de actividad de la especie');
  if (s.season >= 0.99) parts.push('el mes está dentro de la temporada alta de la especie');
  if (!parts.length) return 'Es la opción menos desfavorable con las condiciones previstas.';
  const text = parts.slice(0, 2).join(', y ');
  return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}

const ROLES: PlanWindow['role'][] = ['Ventana principal', 'Alternativa', 'Plan B'];

export function buildPlan(windows: WindowInput[], spot: Pick<Spot, 'species'>, waterTempC: number | null, month: number): PlanWindow[] {
  const pool = candidateSpecies(spot);
  const out: PlanWindow[] = [];
  windows.slice(0, 3).forEach((w, i) => {
    const ranked = pool
      .map((sp) => ({ sp, s: suitability(sp, waterTempC, month, w.tod) }))
      .sort((a, b) => b.s.total - a.s.total);
    const best = ranked[0];
    if (!best || best.s.total < 0.35) return;
    const opt = best.sp.options.find((o) => o.when.includes(w.tod)) ?? best.sp.options[0];
    out.push({
      role: ROLES[i], startHour: w.startHour, endHour: w.endHour, species: best.sp.name,
      technique: opt.technique, lure: opt.lure, reason: reasonFor(best.s),
    });
  });
  return out;
}

/** Recommended cast range (m): calm, clear water lets fish sit further out; surf pushes them in. */
export function castDistance(sp: Species, nearshoreWaveM: number): [number, number] {
  const f = nearshoreWaveM <= 0.3 ? 1 : nearshoreWaveM <= 0.8 ? 0.8 : 0.6;
  const r = (n: number) => Math.max(5, Math.round((n * f) / 5) * 5);
  return [r(sp.castM[0]), r(sp.castM[1])];
}

export interface SpeciesFit extends Suitability {
  wave: number;
  /** 0..1 multiplier applied to the general conditions score. */
  fit: number;
}

/** How well the hour suits one species: water temperature, season, time of day and surf. */
export function speciesFit(sp: Species, waterTempC: number | null, month: number, tod: TimeOfDay, nearshoreWaveM: number): SpeciesFit {
  const s = suitability(sp, waterTempC, month, tod);
  const [lo, hi] = sp.waveM;
  const d = nearshoreWaveM < lo ? lo - nearshoreWaveM : nearshoreWaveM > hi ? nearshoreWaveM - hi : 0;
  const wave = Math.max(0.55, 1 - 0.45 * d);
  const fit = 0.7 * (0.5 * s.temp + 0.25 * s.season + 0.25 * s.tod) + 0.3 * wave;
  return { ...s, wave, fit: Math.max(0, Math.min(1, fit)) };
}

/** Species score 0-100: the general score scaled by how well conditions suit the species. */
export const speciesScore = (base: number, f: SpeciesFit) => Math.round(base * (0.3 + 0.7 * f.fit));

/** One short sentence on what helps or hurts this species. */
export function speciesNote(sp: Species, f: SpeciesFit, waterTempC: number | null): string {
  const t = waterTempC == null ? null : Math.round(waterTempC);
  if (f.temp < 0.5 && t != null) return t < sp.tempMin ? `Agua fría (${t}°): prefiere ${sp.tempMin}–${sp.tempMax}°.` : `Agua caliente (${t}°): prefiere ${sp.tempMin}–${sp.tempMax}°.`;
  if (f.season < 1) return 'Fuera de su temporada alta.';
  if (f.wave < 0.8) return nearshoreText(sp);
  if (f.tod < 1) return 'La hora no es su pico de actividad.';
  return 'Condiciones favorables para la especie.';
}

const nearshoreText = (sp: Species) => (sp.waveM[1] <= 0.6 ? 'Prefiere el mar más calmado.' : 'El oleaje no es el que prefiere.');
