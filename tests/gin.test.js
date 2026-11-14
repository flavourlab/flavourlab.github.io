// Test del motore del gin: valori alcolometrici di riferimento, piano della cotta, preferenze e ricette sensate.
import { describe, it, expect } from 'vitest';
import GIN from '../data/gin.json';
import { RHO_W, RHO_E, densityAt, massOfAbv, chargePlan, dilution, stillRun, batchPlan, parsePrefs, prefsPhrase, buildGin, CAT, JUNIPER, BASKET_X } from '../src/domain/gin.js';

describe('alcolometria a 20 °C', () => {
  it('acqua ed etanolo puri', () => {
    expect(RHO_W).toBeCloseTo(998.20, 1);
    expect(RHO_E).toBeCloseTo(789.24, 1);
  });
  it('valori delle tavole OIML', () => {
    expect(densityAt(40)).toBeCloseTo(948.05, 1);       // 40 % vol
    expect(massOfAbv(40) * 100).toBeCloseTo(33.30, 1);
    expect(massOfAbv(96) * 100).toBeCloseTo(93.84, 1);
  });
  it('la diluizione in grammi tiene conto della contrazione', () => {
    const d = dilution({ volMl: 500, abv: 70, targetAbv: 40 });
    expect(d.ok).toBe(true);
    expect(d.finalMl).toBeCloseTo(875, 0);               // l'alcol puro si conserva: 500 × 70 / 40
    expect(d.waterG).toBeCloseTo(386.8, 0);
    expect(d.waterMl).toBeGreaterThan(d.naiveMl);        // il calcolo a volume sottostima l'acqua
  });
  it('non diluisce verso una gradazione più alta', () => {
    expect(dilution({ volMl: 500, abv: 38, targetAbv: 40 }).ok).toBe(false);
  });
  it('la carica conserva massa e alcol', () => {
    const c = chargePlan({ ethanolL: 0.5, chargeAbv: 45, spiritAbv: 96 });
    expect(c.spiritG + c.waterG).toBeCloseTo(c.massG, 6);
    expect(c.spiritG * massOfAbv(96)).toBeCloseTo(c.ethG, 6);
    expect(c.volL).toBeCloseTo(0.5 / 0.45, 6);
    expect(chargePlan({ ethanolL: 0.5, chargeAbv: 45, spiritAbv: 40 }).ok).toBe(false);
  });
});

describe('distillazione', () => {
  it('resa del cuore plausibile per un alambicco semplice', () => {
    const r = stillRun({ chargeAbv: 45, cutAbv: 65 });
    expect(r.recovery).toBeGreaterThan(0.7);
    expect(r.recovery).toBeLessThan(0.9);
    expect(r.heartsAbv).toBeGreaterThan(70);
    expect(r.heartsAbv).toBeLessThan(82);
  });
  it('più riflusso o un taglio più basso danno più resa', () => {
    const base = stillRun({ chargeAbv: 45, cutAbv: 65 });
    expect(stillRun({ chargeAbv: 45, cutAbv: 65, stages: 2 }).recovery).toBeGreaterThan(base.recovery);
    expect(stillRun({ chargeAbv: 45, cutAbv: 60 }).recovery).toBeGreaterThan(base.recovery);
  });
  it('la cotta prevista porta al gin richiesto', () => {
    const p = batchPlan({ volMl: 1000, abv: 40, spiritAbv: 95, chargeAbv: 45, cutAbv: 65 });
    expect(p.charge.ok).toBe(true);
    expect(p.dil.finalMl).toBeCloseTo(1000, 0);
    expect(p.heartsMl * p.run.heartsAbv / 100).toBeCloseTo(400, 0);
    expect(p.charge.ethG / RHO_E).toBeGreaterThan(0.4);   // in caldaia più alcol di quanto ne finisce nel gin
  });
  it('avvisa sotto il 37,5% e con alcol di partenza troppo debole', () => {
    expect(batchPlan({ volMl: 700, abv: 35, spiritAbv: 95, chargeAbv: 45, cutAbv: 65 }).warn.some(w => w.k === 'abv')).toBe(true);
    expect(batchPlan({ volMl: 700, abv: 40, spiritAbv: 40, chargeAbv: 45, cutAbv: 65 }).warn.some(w => w.k === 'spirit')).toBe(true);
  });
});

describe('preferenze in parole', () => {
  it('agrumato, secco e leggermente terroso', () => {
    const p = parsePrefs('voglio un gin agrumato, secco e leggermente terroso');
    expect(p.fams).toEqual({ ag: 1, te: 0.5 });
    expect(p.dry).toBe(1);
    expect(prefsPhrase(p)).toBe('agrumato, leggermente terroso e secco');
  });
  it('negazioni, intensità e botaniche per nome', () => {
    expect(parsePrefs('molto resinoso, senza note floreali').fams).toEqual({ re: 1.6, fl: -1 });
    const p = parsePrefs('agrumato con un tocco di lavanda, senza cardamomo');
    expect(p.named.lavanda).toBe(0.5);
    expect(p.banned).toContain('cardamomo');
    expect(parsePrefs('morbido').dry).toBe(-1);
    expect(parsePrefs('non troppo floreale').fams.fl).toBe(0.5);
  });
});

describe('ricette', () => {
  const PHRASES = ['agrumato, secco e leggermente terroso', 'floreale e morbido', 'molto resinoso e speziato, senza note floreali',
    'classico', 'mediterraneo, fresco, un tocco di lavanda', 'marino', 'affumicato e terroso', 'speziato e caldo', ''];
  it('ogni botanica del catalogo esiste in foods.json', () => {
    expect(CAT.length).toBe(GIN.botaniche.length);
  });
  it.each(PHRASES)('«%s»: il ginepro prevale e le dosi restano nei limiti', (q) => {
    for (const basket of [false, true]) {
      const R = buildGin({ prefs: parsePrefs(q), volMl: 1000, abv: 40, basket, macerate: true });
      const j = R.rows.find(r => r.c === JUNIPER);
      expect(j).toBeTruthy();
      R.rows.forEach(r => { if (r !== j) expect(r.grams).toBeLessThan(j.grams); });
      R.rows.forEach(r => { expect(r.rate).toBeGreaterThanOrEqual(r.c.dose[0] - 1e-9); expect(r.rate).toBeLessThanOrEqual(r.c.dose[1] * BASKET_X + 1e-9); });
      expect(R.rows.length).toBeGreaterThanOrEqual(4);
      expect(R.rows.length).toBeLessThanOrEqual(9);
      expect(['testa', 'cuore', 'fondo'].every(k => R.rows.some(r => r.role === k))).toBe(true);
      expect(R.warn).toEqual([]);
    }
  });
  it('le dosi scalano con volume e gradazione', () => {
    const p = parsePrefs('agrumato');
    const a = buildGin({ prefs: p, volMl: 1000, abv: 40 }), b = buildGin({ prefs: p, volMl: 2000, abv: 40 }), c = buildGin({ prefs: p, volMl: 1000, abv: 47 });
    expect(b.total).toBeCloseTo(2 * a.total, 6);
    expect(c.total).toBeCloseTo(a.total * 47 / 40, 6);
  });
  it('con il cesto le note fresche vanno nei vapori, le radici macerano', () => {
    const R = buildGin({ prefs: parsePrefs('agrumato e terroso'), volMl: 1000, abv: 40, basket: true, macerate: true });
    R.rows.filter(r => r.role === 'testa').forEach(r => expect(r.method).toBe('cesto'));
    R.rows.filter(r => r.role === 'fondo').forEach(r => expect(r.method).toBe('macera'));
    const N = buildGin({ prefs: parsePrefs('agrumato e terroso'), volMl: 1000, abv: 40, basket: false, macerate: false });
    N.rows.forEach(r => expect(r.method).toBe('caldaia'));
  });
  it('togliere una botanica non cambia le altre', () => {
    const p = parsePrefs('agrumato, secco e terroso');
    const A = buildGin({ prefs: p, volMl: 1000, abv: 40 });
    const out = A.rows.find(r => r.role === 'fondo').id;
    const B = buildGin({ prefs: p, volMl: 1000, abv: 40, excluded: [out, 'ginepro'] });
    expect(B.rows.map(r => r.id)).toEqual(A.rows.map(r => r.id).filter(id => id !== out));
  });
  it('se il ginepro scende sotto un\'altra botanica lo segnala', () => {
    const p = parsePrefs('agrumato');
    const R0 = buildGin({ prefs: p, volMl: 1000, abv: 40 });
    const R = buildGin({ prefs: p, volMl: 1000, abv: 40, overrides: { ginepro: 1 } });
    expect(R0.warn).toEqual([]);
    expect(R.warn.some(w => w.k === 'gin')).toBe(true);
  });
});
