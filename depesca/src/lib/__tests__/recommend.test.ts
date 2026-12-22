import { describe, expect, it } from 'vitest';
import { buildForecast } from '../forecast';
import { parseNearby } from '../places';
import { candidateFromPlace, candidateFromSpot, rankPlaces } from '../recommend';
import { bestRegime, currentRegime, currentText, dayCurrent, dayWind, exposureOf, regimeOf } from '../regime';
import type { Conditions } from '../conditions';
import { localKey } from '../conditions';
import type { HourPoint, Spot } from '../types';

const OFF = 7200;
function cond(over: Partial<HourPoint> = {}): Conditions {
  const points: HourPoint[] = [];
  for (let i = 0; i < 7 * 24; i++) {
    const d = new Date(Date.UTC(2026, 9, 9) + i * 3_600_000);
    points.push({
      time: localKey(new Date(d.getTime() - OFF * 1000), OFF), waveM: 1, wavePeriodS: 6, waveDirDeg: 90, swellM: 0.5, currentMs: 0.05,
      currentDirDeg: 0, seaTempC: 20, seaLevelM: 0.3 * Math.sin((2 * Math.PI * i) / 12.42), windKmh: 20, windDirDeg: 90, gustKmh: 28,
      airTempC: 20, pressureHpa: 1018, cloudPct: 10, rainMm: 0, rainProbPct: 5, ...over,
    });
  }
  return { points, utcOffsetSec: OFF, timezone: 'Europe/Madrid' };
}
const mk = (id: string, orientation: number | undefined, lat = 36.7): Spot => ({
  id, name: id, lat, lon: -4.4, seabed: 'arena', species: [], techniques: [], notes: '', favorite: false, orientation,
});
const NOW = new Date('2026-10-09T08:00:00Z');

describe('levante / poniente', () => {
  it('names the wind and how it meets the coast', () => {
    expect(regimeOf(90, 15)).toBe('levante');
    expect(regimeOf(270, 15)).toBe('poniente');
    expect(regimeOf(180, 15)).toBe('sur');
    expect(regimeOf(0, 3)).toBe('calma');
    expect(exposureOf(90, 90)).toBe('mar');
    expect(exposureOf(270, 90)).toBe('tierra');
    expect(exposureOf(90, 180)).toBe('costado');
    expect(exposureOf(90, undefined)).toBeNull();
  });
  it('east-facing beaches prefer poniente, west-facing prefer levante, south-facing are indifferent', () => {
    expect(bestRegime(90)?.better).toBe('poniente');
    expect(bestRegime(270)?.better).toBe('levante');
    expect(bestRegime(180)?.better).toBe('indiferente');
    expect(bestRegime(undefined)).toBeNull();
  });
  it('averages the day wind by speed', () => {
    const d = buildForecast(cond(), mk('a', 180), NOW).days[1];
    const w = dayWind(d);
    expect(w.regime).toBe('levante');
    expect(Math.round(w.kmh ?? 0)).toBe(20);
  });
});

describe('corriente', () => {
  it('names the current by where the water comes from', () => {
    expect(currentRegime(270, 0.2)).toBe('levante'); // flows west => comes from the east
    expect(currentRegime(90, 0.2)).toBe('poniente');
    expect(currentRegime(0, 0.2)).toBe('sur');
    expect(currentRegime(90, 0.01)).toBe('calma');
    expect(currentRegime(null)).toBe('calma');
    expect(currentText(270, 0.2)).toBe('Corriente de levante (va hacia el O)');
  });
  it('averages the day current', () => {
    const d = buildForecast(cond({ currentDirDeg: 270, currentMs: 0.2 }), mk('a', 180), NOW).days[1];
    expect(dayCurrent(d).regime).toBe('levante');
  });
});

describe('rankPlaces', () => {
  const c = cond(); // levante, waves from the east
  it('ranks the sheltered coast above the exposed one in levante', () => {
    const r = rankPlaces(c, mk('x', 0), [candidateFromSpot(mk('este', 90)), candidateFromSpot(mk('oeste', 270))], 1, null, NOW);
    expect(r[0].cand.id).toBe('oeste');
    expect(r[0].score).toBeGreaterThan(r[1].score);
    expect(r[0].wind.exposure).toBe('tierra');
    expect(r[1].wind.exposure).toBe('mar');
    expect(r[1].windNote).toContain('Levante');
  });
  it('orders by the chosen species and reports distance', () => {
    const r = rankPlaces(c, mk('x', 0, 36.7), [candidateFromSpot(mk('near', 270, 36.7)), candidateFromSpot(mk('far', 270, 36.9))], 0, 'dorada', NOW);
    expect(r.every((x) => x.score >= 0 && x.score <= 100)).toBe(true);
    expect(r.find((x) => x.cand.id === 'far')!.distanceKm).toBeGreaterThan(15);
  });
});

describe('parseNearby', () => {
  const ways = { type: 'way', id: 1, tags: { natural: 'coastline' }, geometry: [{ lat: 36.69, lon: -4.5 }, { lat: 36.69, lon: -4.4 }] };
  // coastline runs west->east with land on the left (north) => the sea is to the south (bearing 180)
  const el = (id: number, name: string | undefined, lat: number, lon: number, extra = {}) => ({ type: 'way', id, center: { lat, lon }, tags: { natural: 'beach', ...(name ? { name } : {}), ...extra } });
  it('keeps named places, drops near duplicates, sorts by distance and orients them', () => {
    const els = [ways, el(1, 'A', 36.6905, -4.45), el(2, 'A bis', 36.6906, -4.4502), el(3, 'B', 36.7, -4.3), el(4, undefined, 36.69, -4.44),
      el(5, 'C', 36.71, -4.35), el(6, 'D', 36.72, -4.34), el(7, 'E', 36.73, -4.33), { type: 'way', id: 8, center: { lat: 36.69, lon: -4.46 }, tags: { man_made: 'pier', name: 'Pier' } }];
    const out = parseNearby(els as never, 36.69, -4.45);
    expect(out.find((p) => p.name === 'A bis')).toBeUndefined();
    expect(out.find((p) => p.name === 'Playa sin nombre')).toBeUndefined();
    expect(out[0].name).toBe('A');
    expect(out[0].orientation).toBe(180);
    expect(candidateFromPlace(out[0]).kindLabel).toBe('Playa');
  });
});
