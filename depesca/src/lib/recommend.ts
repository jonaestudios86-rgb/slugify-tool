import type { Conditions } from './conditions';
import { buildForecast } from './forecast';
import { distanceKm, placeDefaults, type NearbyPlace } from './places';
import { exposureOf, EXPOSURE_TEXT, bestRegime, dayWind, REGIME_LABEL, type BestRegime, type Exposure, type Regime } from './regime';
import { scoreLevel, type ScoreLevel } from './score';
import type { Seabed, Spot } from './types';

export interface Candidate {
  id: string;
  name: string;
  lat: number;
  lon: number;
  orientation?: number;
  seabed: Seabed;
  species: string[];
  /** 'mine' = already saved as a spot. */
  source: 'mine' | 'osm';
  kindLabel: string;
  surface?: string;
}

const KIND_LABEL = { beach: 'Playa', pier: 'Espigón', breakwater: 'Escollera' } as const;

export function candidateFromSpot(s: Spot): Candidate {
  return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, orientation: s.orientation, seabed: s.seabed, species: s.species, source: 'mine', kindLabel: 'Tu spot' };
}

export function candidateFromPlace(p: NearbyPlace): Candidate {
  const d = placeDefaults(p.kind, p.surface);
  return {
    id: p.id, name: p.name, lat: p.lat, lon: p.lon, orientation: p.orientation, seabed: d.seabed,
    species: d.species.split(',').map((s) => s.trim()), source: 'osm', kindLabel: KIND_LABEL[p.kind], surface: p.surface,
  };
}

export interface Ranked {
  cand: Candidate;
  score: number;
  level: ScoreLevel;
  start: number | null;
  end: number | null;
  distanceKm: number;
  regime: BestRegime | null;
  wind: { regime: Regime; kmh: number | null; exposure: Exposure | null };
  /** One line on how the day's wind suits this coast. */
  windNote: string;
}

const asSpot = (c: Candidate): Spot => ({
  id: c.id, name: c.name, lat: c.lat, lon: c.lon, seabed: c.seabed, species: c.species, techniques: [], notes: '', favorite: false, orientation: c.orientation,
});

/**
 * Ranks places for one day. The sea and weather come from a single forecast for the area (the models are too coarse to
 * tell neighbouring beaches apart), so what separates places is their coast orientation (surf and onshore/offshore wind),
 * their own sunrise/sunset and the species they hold.
 */
export function rankPlaces(cond: Conditions, anchor: Pick<Spot, 'lat' | 'lon'>, cands: Candidate[], dayIndex: number, speciesId: string | null, now = new Date()): Ranked[] {
  const out = cands.map((cand): Ranked => {
    const f = buildForecast(cond, asSpot(cand), now);
    const day = f.days[Math.min(dayIndex, f.days.length - 1)];
    const sp = speciesId ? day.species.find((s) => s.id === speciesId) : undefined;
    const score = sp ? sp.score : day.dayScore;
    const start = sp ? sp.start : (day.bestStretch?.start ?? null);
    const end = sp ? sp.end : (day.bestStretch?.end ?? null);
    const w = dayWind(day, start ?? 0, end ?? 24);
    const exposure = exposureOf(w.fromDeg, cand.orientation);
    const kmh = w.kmh == null ? null : Math.round(w.kmh);
    const windNote =
      w.regime === 'calma' ? 'Casi sin viento.'
      : exposure ? `${REGIME_LABEL[w.regime]} ${kmh ?? '–'} km/h: ${EXPOSURE_TEXT[exposure]}.`
      : `${REGIME_LABEL[w.regime]} ${kmh ?? '–'} km/h (sin orientación del spot, no sé si es de cara o de tierra).`;
    return {
      cand, score, level: scoreLevel(score), start, end,
      distanceKm: distanceKm(anchor.lat, anchor.lon, cand.lat, cand.lon),
      regime: bestRegime(cand.orientation), wind: { regime: w.regime, kmh, exposure }, windNote,
    };
  });
  return out.sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm);
}
