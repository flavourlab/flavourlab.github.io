// Flavour Lab · motore del gin distillato
// JavaScript puro, nessuna dipendenza dal browser. Tre parti:
// 1. alcolometria: densità di acqua e alcol a 20 °C (formula internazionale OIML), carica e diluizione in grammi;
// 2. distillazione: resa del cuore e gradazione media stimate con una distillazione semplice (Rayleigh) sulla curva liquido-vapore;
// 3. ricetta: dalle preferenze in parole alle botaniche, alle dosi e al metodo di estrazione.
// Le dosi delle botaniche sono punti di partenza in grammi per litro di gin al 40% vol: si scalano con volume e gradazione.
import GIN from '../../data/gin.json';
import { BYNAME, FAM, FI, NF, W, norm } from './core.js';
import { S as score } from './scoring.js';

// ===================== 1. alcolometria =====================
// densità (kg/m³ = g/L) di una miscela acqua-etanolo a 20 °C in funzione della frazione in massa p (OIML R 22, termini a 20 °C)
const OIML = [998.20123, -192.9769495, 389.1238958, -1668.103923, 13522.15441, -88292.78388, 306287.4042, -613838.1234, 747017.2998, -547846.1354, 223446.0334, -39032.85426];
export function rhoMass(p) { let r = 0, x = 1; for (const a of OIML) { r += a * x; x *= p; } return r; }
export const RHO_W = rhoMass(0);    // 998,20 g/L
export const RHO_E = rhoMass(1);    // 789,24 g/L
export const abvOfMass = p => p * rhoMass(p) / RHO_E * 100;
const memoP = new Map();
export function massOfAbv(abv) {
  const k = Math.round(abv * 1000); if (memoP.has(k)) return memoP.get(k);
  let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (abvOfMass(m) < abv) lo = m; else hi = m; }
  const p = (lo + hi) / 2; memoP.set(k, p); return p;
}
export const densityAt = abv => rhoMass(massOfAbv(abv));

// carica idroalcolica: quanto alcol di partenza e quanta acqua per avere ethanolL litri di etanolo puro alla gradazione della carica
export function chargePlan({ ethanolL, chargeAbv, spiritAbv }) {
  const volL = ethanolL / (chargeAbv / 100);
  const pc = massOfAbv(chargeAbv), massG = volL * rhoMass(pc), ethG = massG * pc;
  const ps = massOfAbv(spiritAbv), spiritG = ethG / ps, waterG = massG - spiritG;
  return { volL, massG, ethG, spiritG, spiritMl: spiritG / rhoMass(ps) * 1000, waterG, waterMl: waterG / RHO_W * 1000, ok: waterG >= -1e-9 };
}

// diluizione: acqua da aggiungere a volMl di distillato al abv% per arrivare a targetAbv%.
// In grammi la contrazione è già compresa; il calcolo a volume (naiveMl) la ignora.
export function dilution({ volMl, abv, targetAbv }) {
  if (!(volMl > 0) || !(abv > 0) || !(targetAbv > 0)) return { ok: false, why: 'dati' };
  if (abv <= targetAbv) return { ok: false, why: 'basso' };
  const p = massOfAbv(abv), m = volMl / 1000 * rhoMass(p), ethG = m * p;
  const pt = massOfAbv(targetAbv), mf = ethG / pt, waterG = mf - m;
  return { ok: true, waterG, waterMl: waterG / RHO_W * 1000, finalMl: mf / rhoMass(pt) * 1000, finalG: mf, naiveMl: volMl * (abv / targetAbv - 1) };
}

// ===================== 2. distillazione =====================
// equilibrio liquido-vapore acqua-etanolo a 1 atm, frazioni molari (dati classici di letteratura)
const VX = [0, 0.019, 0.0721, 0.0966, 0.1238, 0.1661, 0.2337, 0.2608, 0.3273, 0.3965, 0.5079, 0.5198, 0.5732, 0.6763, 0.7472, 0.8943, 1];
const VY = [0, 0.17, 0.3891, 0.4375, 0.4704, 0.5089, 0.5445, 0.558, 0.5826, 0.6122, 0.6564, 0.6599, 0.6841, 0.7385, 0.7815, 0.8943, 1];
const ME = 46.07, MW = 18.015;
const yOf = x => { if (x <= 0) return 0; if (x >= 1) return 1; let i = 1; while (VX[i] < x) i++; const t = (x - VX[i - 1]) / (VX[i] - VX[i - 1]); return VY[i - 1] + t * (VY[i] - VY[i - 1]); };
const massOfX = x => x * ME / (x * ME + (1 - x) * MW);
const abvOfX = x => abvOfMass(massOfX(x));
function xOfAbv(abv) { let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (abvOfX(m) < abv) lo = m; else hi = m; } return (lo + hi) / 2; }
const yN = (x, n) => { for (let i = 0; i < n; i++) x = yOf(x); return x; };
// stages = 1 alambicco semplice; 2 con colonna o piatti (più riflusso)
const memoRun = new Map();
export function stillRun({ chargeAbv, cutAbv, stages = 1 }) {
  const k = `${chargeAbv}|${cutAbv}|${stages}`; if (memoRun.has(k)) return memoRun.get(k);
  const x0 = xOfAbv(chargeAbv); let L = 1, x = x0, eth = 0, mol = 0; const dx = -5e-5;
  const first = abvOfX(yN(x0, stages));
  while (x > 0.001) {
    const y = yN(x, stages); if (abvOfX(y) < cutAbv) break;
    const dL = L * dx / (y - x); eth -= dL * y; mol -= dL; L += dL; x += dx;
  }
  const r = { recovery: mol ? eth / x0 : 0, heartsAbv: mol ? abvOfX(eth / mol) : 0, firstAbv: first };
  memoRun.set(k, r); return r;
}

// piano della cotta: dall'obiettivo (volume e gradazione del gin) alla carica, alle teste e al cuore atteso
export const HEADS = { fore: 0.004, heads: 0.007 };   // frazioni del volume di carica: prime gocce da scartare, teste da mettere da parte
export function batchPlan({ volMl, abv, spiritAbv, chargeAbv, cutAbv, stages = 1, boilerL = 0 }) {
  const warn = [];
  let cAbv = chargeAbv;
  if (spiritAbv <= chargeAbv) { cAbv = spiritAbv; warn.push({ k: 'spirit', txt: `Con alcol al ${fmtN(spiritAbv)}% la carica non può superare il ${fmtN(spiritAbv)}%: la calcolo così, senza acqua.` }); }
  const run = stillRun({ chargeAbv: cAbv, cutAbv, stages });
  const ethF = volMl / 1000 * abv / 100;      // litri di etanolo puro nel gin finito (= nel cuore)
  // le teste portano via un po' di alcol: si risolve due volte perché hanno un volume minimo
  let ethC = ethF / Math.max(0.05, run.recovery - (HEADS.fore + HEADS.heads) * run.firstAbv / cAbv), foreMl = 0, headsMl = 0;
  for (let i = 0; i < 2; i++) {
    const volC = ethC / (cAbv / 100) * 1000;
    foreMl = Math.max(10, HEADS.fore * volC); headsMl = Math.max(15, HEADS.heads * volC);
    ethC = (ethF + (foreMl + headsMl) / 1000 * run.firstAbv / 100) / Math.max(0.05, run.recovery);
  }
  const charge = chargePlan({ ethanolL: ethC, chargeAbv: cAbv, spiritAbv });
  const heartsMl = ethF / (run.heartsAbv / 100) * 1000;
  const dil = dilution({ volMl: heartsMl, abv: run.heartsAbv, targetAbv: abv });
  const fill = 0.75; let runs = 1;
  if (boilerL > 0) { runs = Math.ceil(charge.volL / (boilerL * fill)); if (runs > 1) warn.push({ k: 'boiler', txt: `La carica (${fmtN(charge.volL, 1)} L) supera i tre quarti della caldaia: dividila in ${runs} cotte uguali.` }); }
  if (cAbv > 60) warn.push({ k: 'charge', txt: 'Sopra il 60% la carica è più infiammabile ed estrae note pesanti: resta tra 40 e 50%.' });
  if (cAbv < 35) warn.push({ k: 'charge', txt: 'Sotto il 35% le botaniche si estraggono meno e la resa cala.' });
  if (abv < 37.5) warn.push({ k: 'abv', txt: 'Sotto il 37,5% vol non si può chiamare gin (Reg. UE 2019/787).' });
  return { charge, chargeAbv: cAbv, run, ethF, foreMl, headsMl, heartsMl, dil, runs, warn };
}
const fmtN = (v, d = 1) => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');

// ===================== 3. ricetta =====================
export const ROLES = ['testa', 'cuore', 'fondo'];
export const CAT = GIN.botaniche.map(b => { const I = BYNAME[b.nome]; return I ? { ...b, I, id: I.id, mid: (b.dose[0] + b.dose[1]) / 2 } : null; }).filter(Boolean);
export const CATBYID = Object.fromEntries(CAT.map(c => [c.id, c]));
export const JUNIPER = CAT.find(c => c.nome === 'Ginepro');
export const CORIANDER = CAT.find(c => c.nome === 'Coriandolo (semi)');
export const LEVELS = GIN.dosi;            // g/L di gin al 40%
export const STYLES = GIN.ginepro;         // quota del ginepro sul peso delle botaniche

// parole per ogni famiglia di profumo che il catalogo sa coprire
export const FAMADJ = { ag: 'agrumato', fl: 'floreale', er: 'erbaceo', ve: 'verde', sp: 'pepato', sd: 'speziato', re: 'resinoso', te: 'terroso', ff: 'fruttato', mi: 'marino', af: 'affumicato', ox: 'nocciolato' };
export const FAMNOUN = { ag: 'agrumate', fl: 'floreali', er: 'erbacee', ve: 'verdi', sp: 'pepate', sd: 'speziate', re: 'resinose', te: 'terrose', ff: 'fruttate', mi: 'marine', af: 'affumicate', ox: 'nocciolate' };
export const PREF_FAMS = Object.keys(FAMADJ);

// ---------- dalle parole alle preferenze ----------
// «agrumato, secco e leggermente terroso» → {fams:{ag:1, te:.5}, dry:1}
const P = GIN.parole;
const hit = (tok, stems) => stems.some(s => s.length <= 2 ? tok === s : tok.startsWith(s));
// botaniche chiamate per nome («un tocco di lavanda», «senza cardamomo»): le parole più lunghe prima
const NAMED = () => CAT.filter(c => c !== JUNIPER).map(c => ({ c, n: norm(c.nome).replace(/\s*\(.*\)/, '').replace(/[’']/g, ' ') })).sort((a, b) => b.n.length - a.n.length);
const sameWord = (t, n) => t === n || (n.length >= 4 && t.length >= 4 && t.length <= n.length + 1 && t.slice(0, -1) === n.slice(0, -1));
const FOODWORD = () => { const m = new Map(); Object.keys(BYNAME).forEach(n => { const k = norm(n); if (!/[^a-z]/.test(k)) m.set(k, n); }); return m; };
export function parsePrefs(text) {
  const out = { fams: {}, dry: 0, style: null, juniper: 0, words: [], named: {}, banned: [], missing: [] };
  const fw = FOODWORD();
  const clauses = norm(String(text || '')).replace(/[’']/g, ' ').split(/[,;.!?\n]+|\s+(?:e|ed|ma|con|pero|oppure|o)\s+/);
  const names = NAMED();
  for (const cl of clauses) {
    const toks = cl.split(/[^a-z]+/).filter(Boolean);
    let lvl = 1, neg = false;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      // prima i nomi delle botaniche, anche di più parole («pepe rosa», «fiori di sambuco»)
      const nm = names.find(({ n }) => { const w = n.split(' '); return w.every((x, k) => toks[i + k] && sameWord(toks[i + k], x)); });
      if (nm) {
        if (neg) { out.banned.push(nm.c.id); delete out.named[nm.c.id]; } else out.named[nm.c.id] = lvl;
        out.words.push(nm.n); i += nm.n.split(' ').length - 1; neg = false; lvl = 1; continue;
      }
      if (hit(t, P.no)) { if (toks[i + 1] && toks[i + 1].startsWith('tropp')) { lvl = 0.5; i++; } else neg = true; continue; }
      if (hit(t, P.meno)) { lvl = 0.5; continue; }
      if (hit(t, P.piu)) { lvl = 1.6; continue; }
      if (hit(t, P.secco)) { out.dry = neg ? -1 : 1; out.words.push(t); neg = false; lvl = 1; continue; }
      if (hit(t, P.morbido)) { out.dry = neg ? 1 : -1; out.words.push(t); neg = false; lvl = 1; continue; }
      if (hit(t, P.classico)) { out.style = 'classico'; out.words.push(t); continue; }
      if (hit(t, P.contemporaneo)) { out.style = 'contemporaneo'; out.words.push(t); continue; }
      if (hit(t, P.ginepro)) { out.juniper = neg || lvl < 1 ? -1 : 1; out.words.push(t); neg = false; lvl = 1; continue; }
      let any = false;
      for (const e of GIN.lessico) {
        if (!hit(t, e.w)) continue; any = true;
        for (const [f, w] of Object.entries(e.f)) {
          const v = neg ? -1 : Math.round(w * lvl * 10) / 10;
          const cur = out.fams[f];
          if (cur === undefined || v < 0 || (cur > 0 && v > cur)) out.fams[f] = cur < 0 && v > 0 ? cur : v;
        }
      }
      if (any) { out.words.push(t); neg = false; lvl = 1; continue; }
      // un alimento che conosco ma che non sta nel catalogo del gin: lo dico invece di ignorarlo
      if (fw.has(t) && !out.missing.includes(fw.get(t))) out.missing.push(fw.get(t));
    }
  }
  // livelli leggibili: un po' (0,5) · sì (1) · molto (1,6)
  for (const f of Object.keys(out.fams)) { const v = out.fams[f]; if (v > 0) out.fams[f] = v < 0.75 ? 0.5 : v < 1.3 ? 1 : 1.6; }
  return out;
}
// e ritorno: dalle preferenze a una frase che si può correggere
const LVLW = v => v < 0 ? null : v < 0.75 ? 'leggermente ' : v > 1.3 ? 'molto ' : '';
export function prefsPhrase(pr) {
  const parts = [];
  if (pr.style === 'classico') parts.push('classico');
  if (pr.style === 'contemporaneo') parts.push('contemporaneo');
  if (pr.juniper > 0) parts.push('con molto ginepro');
  Object.entries(pr.fams).filter(([f, v]) => v > 0 && FAMADJ[f]).sort((a, b) => b[1] - a[1]).forEach(([f, v]) => parts.push(LVLW(v) + FAMADJ[f]));
  if (pr.dry > 0) parts.push('secco'); if (pr.dry < 0) parts.push('morbido');
  Object.entries(pr.fams).filter(([f, v]) => v < 0 && FAMNOUN[f]).forEach(([f]) => parts.push('senza note ' + FAMNOUN[f]));
  if (pr.juniper < 0) parts.push('con poco ginepro');
  Object.entries(pr.named || {}).forEach(([id, v]) => { const c = CATBYID[id]; if (c) parts.push((v < 0.75 ? 'un tocco di ' : v > 1.3 ? 'tanto ' : 'con ') + c.nome.toLowerCase().replace(/\s*\(.*\)/, '')); });
  (pr.banned || []).forEach(id => { const c = CATBYID[id]; if (c) parts.push('senza ' + c.nome.toLowerCase().replace(/\s*\(.*\)/, '')); });
  return parts.length <= 1 ? parts.join('') : parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1];
}

// ---------- scelta delle botaniche ----------
function dotW(a, b) { let s = 0; for (let i = 0; i < NF; i++) { if (!a[i]) continue; for (let j = 0; j < NF; j++) if (b[j] && W[i][j]) s += a[i] * b[j] * W[i][j]; } return s; }
const nW = a => Math.sqrt(dotW(a, a)) || 1;
const simV = (a, b) => dotW(a, b) / (nW(a) * nW(b));
export const DEFAULT_PREFS = { fams: { ag: 1, te: 0.5 }, dry: 1, style: 'classico', juniper: 0, words: [] };
export function targetVec(pr) { const v = new Array(NF).fill(0); for (const [f, w] of Object.entries(pr.fams)) if (w > 0 && f in FI) v[FI[f]] = w * 5; return v; }

function scoreOf(c, T, pr) {
  const neg = Object.entries(pr.fams).filter(([, w]) => w < 0).map(([f]) => FI[f]);
  let s = (T.some(Boolean) ? simV(c.I.ar, T) : 0) - neg.reduce((a, i) => a + c.I.ar[i] / 5 * 0.9, 0);
  if (pr.dry > 0 && c.tondo) s -= 0.5;
  if (pr.dry < 0 && c.tondo) s += 0.25;
  if (c.classico) s += 0.1;   // a parità di profilo, le botaniche collaudate dalla tradizione
  return s;
}
const prefSum = (pr, fs) => fs.reduce((a, f) => a + Math.max(0, pr.fams[f] || 0), 0);
// preferenze senza nessuna nota: si parte da un classico agrumato con un fondo di radici
export function withDefaults(pr) {
  if (!pr) return DEFAULT_PREFS;
  if (Object.values(pr.fams || {}).some(v => v > 0) || Object.keys(pr.named || {}).length) return pr;
  return { ...pr, fams: { ...DEFAULT_PREFS.fams, ...(pr.fams || {}) }, dry: pr.dry || (pr.style === 'contemporaneo' ? 0 : DEFAULT_PREFS.dry), style: pr.style };
}

export function pickBotanicals(pr, { excluded = [], added = [] } = {}) {
  const T = targetVec(pr), ex = new Set([...excluded, ...(pr.banned || [])]);
  const named = Object.keys(pr.named || {}).map(id => CATBYID[id]).filter(c => c && !ex.has(c.id));
  const pool = CAT.filter(c => c !== JUNIPER && c !== CORIANDER && !ex.has(c.id)).map(c => ({ c, s: scoreOf(c, T, pr) }));
  const chosen = [JUNIPER];
  const corS = scoreOf(CORIANDER, T, pr);
  if (!ex.has(CORIANDER.id) && (corS > -0.15 || named.includes(CORIANDER))) chosen.push(CORIANDER);
  const rnd = v => Math.round(v);
  const fresh = prefSum(pr, ['ag', 'fl', 'er', 've', 'ff', 'mi']);
  const slots = {
    testa: Math.min(3, 1 + (fresh >= 1 ? 1 : 0) + (fresh >= 2.2 ? 1 : 0)),
    cuore: Math.max(1, Math.min(3, rnd(prefSum(pr, ['sp', 'sd', 're', 'af', 'mi']) + 0.5 * prefSum(pr, ['fl', 'er'])))),
    fondo: 1 + ((pr.fams.te || 0) >= 1 || (pr.fams.sd || 0) >= 1 || (pr.fams.ox || 0) >= 1 || pr.dry < 0 ? 1 : 0),
  };
  // le botaniche chiamate per nome entrano per prime e occupano il posto del loro ruolo
  const others = named.filter(c => c !== CORIANDER);
  others.forEach(c => { slots[c.ruolo] = Math.max(0, slots[c.ruolo] - 1); });
  for (const role of ['fondo', 'testa', 'cuore']) {
    let n = slots[role];
    // senza richieste di freschezza la testa resta una scorza d'agrume: apre il profumo senza cambiarne il carattere
    const cand = pool.filter(o => o.c.ruolo === role && (role !== 'testa' || fresh > 0 || o.c.I.cat === 'agr'));
    while (n > 0 && cand.length) {
      let best = null, bv = -Infinity;
      for (const o of cand) {
        if (chosen.includes(o.c) || others.includes(o.c)) continue;
        const red = Math.max(0, ...others.concat(chosen.slice(1)).map(x => simV(x.I.ar, o.c.I.ar)));
        // nel fondo l'angelica fissa senza addolcire: è la radice di partenza se le preferenze non dicono altro
        const v = o.s - 0.5 * red + (o.c.nome === 'Angelica' && pr.dry >= 0 ? 0.2 : 0);
        if (v > bv) { bv = v; best = o; }
      }
      if (!best) break;
      const mandatory = (role === 'fondo' || role === 'testa') && !others.some(x => x.ruolo === role);
      if (!mandatory && best.s < 0.12) break;
      others.push(best.c); n--;
    }
  }
  const all = chosen.concat(others.slice(0, Math.max(7, named.length)));
  added.map(id => CATBYID[id]).filter(c => c && !all.includes(c) && !ex.has(c.id)).forEach(c => all.push(c));
  const sOf = new Map(pool.map(o => [o.c, o.s])); sOf.set(CORIANDER, corS); sOf.set(JUNIPER, 1);
  return all.map(c => ({ c, s: sOf.get(c) ?? 0.3 }));
}

// ---------- metodo di estrazione ----------
export const METHODS = {
  macera: { w: 'Macera', d: 'nella carica, coperto, a temperatura ambiente' },
  caldaia: { w: 'In caldaia', d: 'nella carica solo al momento di accendere: niente macerazione' },
  cesto: { w: 'Nel cesto', d: 'nel cesto dei vapori, sopra la carica' },
};
export function methodFor(c, { basket, macerate }) {
  if (basket && (c.metodo === 'vap' || c.ruolo === 'testa')) return 'cesto';
  if (c.metodo === 'mac' && macerate) return 'macera';
  return 'caldaia';
}

// ---------- dosi ----------
export const BASKET_X = 1.3;   // nel cesto l'estrazione è meno completa: si parte da un 30% in più
function allocate(items, budget) {
  // distribuisce budget tra items in proporzione ai pesi, dentro [min,max]
  let free = items.slice(), left = budget;
  for (let it = 0; it < 6 && free.length; it++) {
    const sw = free.reduce((a, o) => a + o.w, 0) || 1; let fixed = false;
    for (const o of free) { o.rate = left * o.w / sw; }
    for (const o of free.slice()) {
      const [lo, hi] = o.c.dose;
      if (o.rate < lo || o.rate > hi) { o.rate = Math.min(hi, Math.max(lo, o.rate)); left -= o.rate; free.splice(free.indexOf(o), 1); fixed = true; }
    }
    if (!fixed) break;
  }
}
export function buildGin(o) {
  const pr = withDefaults(o.prefs), own = o.prefs || DEFAULT_PREFS;
  const style = o.style || pr.style || 'classico', level = o.level || 'equilibrato';
  const G = LEVELS[level] || LEVELS.equilibrato;
  const scale = (o.volMl / 1000) * (o.abv / 40);
  // togliere una botanica dalla proposta non rimescola le altre: si sceglie senza esclusioni e poi si toglie
  const ex = new Set(o.excluded || []); ex.delete(JUNIPER.id);
  const picks = pickBotanicals(pr, { added: o.added }).filter(x => !ex.has(x.c.id));
  const T = targetVec(pr);
  let j = (STYLES[style] || 0.5) + (pr.juniper > 0 ? 0.08 : pr.juniper < 0 ? -0.08 : 0) + ((pr.fams.re || 0) > 0 ? 0.04 : 0);
  j = Math.max(0.3, Math.min(0.6, j));
  const rows = picks.map(({ c, s }) => ({ c, s, rate: 0, w: 0 }));
  const jr = rows.find(r => r.c === JUNIPER); jr.rate = Math.min(JUNIPER.dose[1], Math.max(JUNIPER.dose[0], j * G));
  const cr = rows.find(r => r.c === CORIANDER);
  if (cr) { const f = (style === 'classico' ? 0.45 : 0.3) * (1 + ((pr.fams.ag || 0) > 0 ? 0.25 : 0) + ((pr.fams.fl || 0) > 0 ? 0.15 : 0) + ((pr.fams.sp || 0) > 0 ? 0.15 : 0)); cr.rate = Math.min(CORIANDER.dose[1], Math.max(CORIANDER.dose[0], jr.rate * f)); }
  const rest = rows.filter(r => r !== jr && r !== cr);
  const smax = Math.max(0.2, ...rest.map(r => r.s));
  const nm = pr.named || {};
  rest.forEach(r => { const m = Math.max(0, Math.min(1, r.s / smax)); r.w = r.c.mid * (0.6 + 0.8 * m) * (r.c.ruolo === 'fondo' && (pr.fams.te || 0) >= 1 ? 1.3 : 1) * (nm[r.c.id] ? nm[r.c.id] : 1); });
  const budget = Math.max(0, G - jr.rate - (cr ? cr.rate : 0));
  allocate(rest, budget);
  // se le altre botaniche hanno toccato il massimo, il resto va al ginepro (fino alla sua dose massima)
  const left = budget - rest.reduce((a, r) => a + r.rate, 0);
  if (left > 0.2) jr.rate = Math.min(JUNIPER.dose[1], jr.rate + left);
  const ov = o.overrides || {};
  const out = rows.map(r => {
    const method = methodFor(r.c, o);
    let rate = r.rate * (method === 'cesto' ? BASKET_X : 1);
    const user = ov[r.c.id] != null && isFinite(ov[r.c.id]);
    if (user) rate = +ov[r.c.id];
    return { id: r.c.id, c: r.c, I: r.c.I, role: r.c.ruolo, method, rate, grams: rate * scale, user, added: (o.added || []).includes(r.c.id), match: r.s };
  });
  const order = { testa: 0, cuore: 1, fondo: 2 };
  out.sort((a, b) => order[a.role] - order[b.role] || (a.c === JUNIPER ? -1 : b.c === JUNIPER ? 1 : b.grams - a.grams));
  const total = out.reduce((a, r) => a + r.grams, 0);
  const byRole = Object.fromEntries(ROLES.map(k => [k, out.filter(r => r.role === k).reduce((a, r) => a + r.grams, 0)]));
  return { prefs: pr, style, level, scale, rows: out, total, byRole, cut: suggestCut(pr), profile: profileOf(out), target: T, warn: recipeWarnings(out), harmony: harmony(out), name: ginName(own, style) };
}

// taglio di coda consigliato: più alto per un gin fresco e floreale, più basso se lo vuoi terroso
export function suggestCut(pr) {
  const f = pr.fams; let c = 65, why = 'punto di partenza per un gin pulito';
  if ((f.te || 0) >= 1 || (f.sp || 0) >= 1.3) { c = 62; why = 'un po\' più basso: le note di radici e spezie arrivano verso la fine'; }
  else if ((f.fl || 0) >= 1 || (f.ag || 0) >= 1.3 || (f.er || 0) >= 1.3) { c = 67; why = 'un po\' più alto: tiene il gin fresco e pulito'; }
  return { abv: c, why };
}
// profilo previsto: ogni botanica pesa per quanto è dosata rispetto alla sua dose tipica e per la sua intensità
export function profileOf(rows) {
  const v = new Array(NF).fill(0);
  rows.forEach(r => { const k = Math.sqrt(Math.max(0, r.rate) / r.c.mid) * r.I.int / 4 * (r.c === JUNIPER ? 1.6 : 1); r.I.ar.forEach((a, i) => { v[i] += a * k; }); });
  const m = Math.max(...v) || 1; return v.map(x => Math.round(x / m * 50) / 10);
}
export function recipeWarnings(rows) {
  const w = [];
  const j = rows.find(r => r.c === JUNIPER);
  if (!j) w.push({ k: 'gin', txt: 'Senza ginepro non è gin.' });
  else if (rows.some(r => r !== j && r.grams > j.grams)) w.push({ k: 'gin', txt: 'Il ginepro non è più la botanica principale: per legge il suo gusto deve prevalere.' });
  rows.forEach(r => { if (r.rate > r.c.dose[1] * BASKET_X * 1.01) w.push({ k: 'dose', id: r.id, txt: `${r.c.nome}: oltre la dose consueta, rischia di coprire il resto.` }); });
  return w;
}

// ---------- perché stanno insieme ----------
// per ogni botanica: il legame più forte con il ginepro o con un'altra botanica scelta (famiglie in comune o famiglie affini)
export function linkOf(A, B) {
  let best = null;
  for (let i = 0; i < NF; i++) { const m = Math.min(A.ar[i], B.ar[i]); if (m >= 2 && (!best || m * 2 > best.v)) best = { kind: 'shared', i, j: i, v: m * 2 }; }
  for (let i = 0; i < NF; i++) { if (A.ar[i] < 2) continue; for (let j = 0; j < NF; j++) { if (i === j || B.ar[j] < 2 || !W[i][j]) continue; const v = A.ar[i] * B.ar[j] * W[i][j] / 2.5; if (!best || v > best.v) best = { kind: 'bridge', i, j, v }; } }
  return best;
}
export function harmony(rows) {
  const items = rows.map(r => r.I);
  const J = JUNIPER.I;
  const links = rows.filter(r => r.c !== JUNIPER).map(r => {
    const withJ = { B: J, l: linkOf(r.I, J), t: score(r.I, J).total };
    let best = withJ;
    rows.forEach(o => { if (o === r || o.c === JUNIPER) return; const l = linkOf(r.I, o.I); if (!l) return; const t = score(r.I, o.I).total; if (!best.l || (l.v > best.l.v + 1 && t >= best.t - 1)) best = { B: o.I, l, t }; });
    return { A: r.I, B: best.B, link: best.l, total: best.t, withJ: withJ.t, role: r.role };
  });
  let weak = null;
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) { const t = score(items[a], items[b]).total; if (!weak || t < weak.t) weak = { A: items[a], B: items[b], t }; }
  const roles = ROLES.filter(k => rows.some(r => r.role === k));
  return { links, weak, roles, tondi: rows.filter(r => r.c.tondo).map(r => r.I) };
}

// nome di lavoro: le due note più forti e il carattere
export function ginName(pr, style) {
  const top = Object.entries(pr.fams).filter(([f, v]) => v > 0 && FAMADJ[f]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([f]) => FAMADJ[f]);
  let n = 'Gin ' + (top.length ? top.join(' e ') : style === 'classico' ? 'classico' : 'contemporaneo');
  if (pr.dry > 0) n += ', secco'; else if (pr.dry < 0) n += ', morbido';
  return n;
}
export const famLabel = i => FAM[i][1].toLowerCase();
export const famMolecules = i => FAM[i][4];
