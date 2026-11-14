// Flavour Lab · scheda «Gin»
// Dalla descrizione di un gin («agrumato, secco e leggermente terroso») a una ricetta da alambicco:
// carica idroalcolica in grammi, botaniche per testa, cuore e fondo con dose e metodo, passi della cotta
// e diluizione ricalcolata con volume e gradazione misurati. I calcoli stanno in src/domain/gin.js.
import { FAM } from '../domain/core.js';
import { CAT, CATBYID, JUNIPER, METHODS, PREF_FAMS, FAMADJ, FAMNOUN, ROLES, batchPlan, buildGin, dilution, parsePrefs, prefsPhrase, famLabel, famMolecules } from '../domain/gin.js';
import { $, $$, esc, cap, makeCombo, radar, toast, copyText, vOf } from './kit.js';
import { catIcon } from './visual.js';
import { noteAdd } from './tools.js';

// ---------- stato (tutto finisce nell'indirizzo #gin/…, tranne le misure della cotta) ----------
const DEF = { text: '', style: null, level: 'equilibrato', volMl: 1000, abv: 40, spiritAbv: 95, chargeAbv: 45, cut: null, stages: 1, boilerL: 0, basket: false, macerate: true };
const G = { ...DEF, prefs: parsePrefs(''), excluded: [], added: [], overrides: {}, meas: { vol: '', abv: '' }, built: false, ctx: null, done: new Set() };
const LEVELS = [['leggero', 'Leggero'], ['equilibrato', 'Equilibrato'], ['intenso', 'Intenso']];
const ROLEW = { testa: ['Testa', 'note fresche: arrivano per prime'], cuore: ['Cuore', 'note centrali: il corpo del gin'], fondo: ['Fondo', 'note profonde: fissano e allungano'] };
const EXAMPLES = ['agrumato, secco e leggermente terroso', 'floreale e morbido', 'resinoso e pepato, molto secco', 'mediterraneo con un tocco di rosmarino'];
const LVL = [[0.5, 'un po\''], [1, ''], [1.6, 'molto']];

// numeri all'italiana
const n1 = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = v => n1(v, v % 1 ? 1 : 0);
const gfmt = g => g < 1 ? n1(g, 2) : g < 10 ? n1(g, 1) : n1(g, 0);
const pnum = s => { const v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : NaN; };
const clampN = (v, a, b, d) => isFinite(v) ? Math.min(b, Math.max(a, v)) : d;

// ---------- indirizzo ----------
const clean = s => String(s).replace(/[/&=%#]/g, ' ').replace(/\s+/g, ' ').trim();
export function ginHash() {
  const p = [];
  if (G.text) p.push('q=' + clean(G.text));
  if (G.style) p.push('s=' + (G.style === 'classico' ? 'c' : 'm'));
  if (G.level !== DEF.level) p.push('l=' + LEVELS.findIndex(l => l[0] === G.level));
  [['v', 'volMl'], ['a', 'abv'], ['b', 'spiritAbv'], ['c', 'chargeAbv'], ['t', 'cut'], ['k', 'stages'], ['x', 'boilerL']].forEach(([k, f]) => { if (G[f] != null && G[f] !== DEF[f]) p.push(`${k}=${G[f]}`); });
  if (G.basket) p.push('e=1'); if (!G.macerate) p.push('m=0');
  if (G.excluded.length) p.push('r=' + G.excluded.join(','));
  if (G.added.length) p.push('n=' + G.added.join(','));
  const ov = Object.entries(G.overrides); if (ov.length) p.push('o=' + ov.map(([id, r]) => `${id}:${Math.round(r * 1000) / 1000}`).join(','));
  return p.length ? '#gin/' + p.join('&') : '#gin';
}
export function routeGin(rest) {
  const q = {}; String(rest || '').split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = kv.slice(i + 1); });
  const num = (k, a, b, d) => q[k] != null ? clampN(pnum(q[k]), a, b, d) : d;
  G.text = q.q ? q.q : ''; G.prefs = parsePrefs(G.text);
  G.style = q.s === 'c' ? 'classico' : q.s === 'm' ? 'contemporaneo' : null;
  G.level = LEVELS[+q.l]?.[0] || DEF.level;
  G.volMl = num('v', 50, 100000, DEF.volMl); G.abv = num('a', 20, 80, DEF.abv); G.spiritAbv = num('b', 20, 97, DEF.spiritAbv);
  G.chargeAbv = num('c', 20, 70, DEF.chargeAbv); G.cut = q.t != null ? num('t', 40, 85, null) : null; G.stages = q.k === '2' ? 2 : 1; G.boilerL = num('x', 0, 1000, 0);
  G.basket = q.e === '1'; G.macerate = q.m !== '0';
  G.excluded = (q.r || '').split(',').filter(id => CATBYID[id]);
  G.added = (q.n || '').split(',').filter(id => CATBYID[id]);
  G.overrides = {}; (q.o || '').split(',').forEach(s => { const [id, r] = s.split(':'); const v = pnum(r); if (CATBYID[id] && v > 0) G.overrides[id] = v; });
  if (G.built) syncControls();
}
export function initGin(ctx) { G.ctx = ctx; }
const changed = () => G.ctx?.changed?.();

// ---------- calcolo ----------
function compute() {
  const R = buildGin({ prefs: G.prefs, style: G.style, level: G.level, volMl: G.volMl, abv: G.abv, basket: G.basket, macerate: G.macerate, excluded: G.excluded, added: G.added, overrides: G.overrides });
  const cut = G.cut ?? R.cut.abv;
  const B = batchPlan({ volMl: G.volMl, abv: G.abv, spiritAbv: G.spiritAbv, chargeAbv: G.chargeAbv, cutAbv: cut, stages: G.stages, boilerL: G.boilerL });
  return { R, B, cut };
}

// ---------- icona: rametto di ginepro, al tratto come i bicchieri ----------
function sprig(size = 72) {
  return `<svg class="gin-ic" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">
    <path class="s" d="M24 4 L24 24 M24 9 L17 4.5 M24 9 L31 4.5 M24 14 L16 10 M24 14 L32 10 M24 19 L17.5 16 M24 19 L30.5 16"/>
    <circle class="b" cx="17" cy="30" r="6"/><circle class="b" cx="31" cy="30" r="6"/><circle class="b" cx="24" cy="39" r="6"/>
    <path class="s" d="M24 24 L19 25.5 M24 24 L29 25.5 M24 24 L24 33"/></svg>`;
}

// ---------- struttura della sezione (una volta sola) ----------
function build() {
  G.built = true;
  $('#ginBody').innerHTML = `
  <div class="gin-ctl">
    <section class="panel ctl" aria-labelledby="g-h1">
      <h2 id="g-h1" class="ctl-h">Che gin vuoi?</h2>
      <label class="sr" for="ginText">Descrivi il gin che vuoi</label>
      <textarea id="ginText" class="gin-text" rows="2" placeholder="Per esempio: agrumato, secco e leggermente terroso" autocomplete="off" spellcheck="false"></textarea>
      <div class="gin-ex" id="ginEx"><span class="tiny muted">Prova</span>${EXAMPLES.map(e => `<button type="button" class="ex" data-gex="${esc(e)}">${esc(e)}</button>`).join('')}</div>
      <div class="gin-got" id="ginGot" aria-live="polite"></div>
      <div class="gin-row"><span class="gin-lbl" id="g-st">Stile</span><div class="seg" role="group" aria-labelledby="g-st" id="ginStyle">
        <button type="button" data-style="classico">Classico</button><button type="button" data-style="contemporaneo">Contemporaneo</button></div></div>
      <div class="gin-row"><span class="gin-lbl" id="g-lv">Intensità</span><div class="seg" role="group" aria-labelledby="g-lv" id="ginLevel">
        ${LEVELS.map(([k, w]) => `<button type="button" data-level="${k}">${w}</button>`).join('')}</div></div>
      <a class="link tiny gin-jump" href="#ginOut" data-jump>Vai alla ricetta ↓</a>
    </section>
    <section class="panel ctl" aria-labelledby="g-h2">
      <h2 id="g-h2" class="ctl-h">Quanto gin</h2>
      ${numField('ginVol', 'Gin finito', 'ml', [[500, '50 cl'], [700, '70 cl'], [1000, '1 L'], [2000, '2 L']], 'volMl')}
      ${numField('ginAbv', 'Gradazione del gin', '% vol', [[37.5, '37,5'], [40, '40'], [43, '43'], [47, '47']], 'abv')}
      ${numField('ginSp', 'Alcol di partenza', '% vol', [[95, '95'], [96, '96']], 'spiritAbv', 'L\'alcol neutro che compri: di solito 95 o 96%.')}
    </section>
    <section class="panel ctl" aria-labelledby="g-h3">
      <h2 id="g-h3" class="ctl-h">Attrezzatura</h2>
      <div class="seg gin-seg2" role="group" aria-label="Alambicco" id="ginStill">
        <button type="button" data-basket="0">Alambicco</button><button type="button" data-basket="1">Con cesto per i vapori</button></div>
      <label class="gin-chk"><input type="checkbox" id="ginMac"> <span>Posso macerare la sera prima <small>12–18 ore, per semi e radici</small></span></label>
      <details class="more-d gin-adv" id="ginAdv"><summary>Parametri della distillazione</summary>
        <div class="gin-advb">
          ${numField('ginCh', 'Gradazione della carica', '% vol', [[40, '40'], [45, '45'], [50, '50']], 'chargeAbv', 'Tra 40 e 50% le botaniche si estraggono bene e la carica resta gestibile.')}
          ${numField('ginCut', 'Fine del cuore', '% vol', [], 'cut', '', true)}
          <div class="gin-row"><span class="gin-lbl" id="g-col">Colonna</span><div class="seg" role="group" aria-labelledby="g-col" id="ginStages">
            <button type="button" data-stages="1">Senza</button><button type="button" data-stages="2">Con piatti o riflusso</button></div></div>
          ${numField('ginBoil', 'Capacità della caldaia', 'L', [], 'boilerL', 'Facoltativa: ti dico se serve più di una cotta.')}
        </div></details>
    </section>
  </div>
  <div class="gin-out" id="ginOut" aria-live="polite"></div>`;
  bind();
}
function numField(id, label, unit, presets, key, hint = '', auto = false) {
  return `<div class="gin-num" data-key="${key}">
    <label for="${id}">${label}</label>
    <div class="gin-in"><input id="${id}" type="text" inputmode="decimal" autocomplete="off" data-num="${key}"${hint ? ` aria-describedby="${id}-h"` : ''}><span class="u">${unit}</span>${auto ? `<button type="button" class="link tiny" data-auto="${key}" hidden>Consigliato</button>` : ''}</div>
    ${presets.length ? `<div class="gin-pre" role="group" aria-label="${esc(label)}: valori rapidi">${presets.map(([v, w]) => `<button type="button" data-pre="${key}" data-v="${v}">${w}</button>`).join('')}</div>` : ''}
    ${hint || auto ? `<p class="tiny muted" id="${id}-h"${auto ? ' data-cut-why' : ''}>${esc(hint)}</p>` : ''}
  </div>`;
}

// ---------- controlli ----------
function syncControls() {
  const t = $('#ginText'); if (document.activeElement !== t) t.value = G.text;
  $$('#ginStyle [data-style]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === (G.style || autoStyle()))));
  $$('#ginLevel [data-level]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === G.level)));
  $$('#ginStill [data-basket]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.basket === '1') === G.basket)));
  $$('#ginStages [data-stages]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.stages === G.stages)));
  $('#ginMac').checked = G.macerate;
  $$('#ginBody [data-num]').forEach(inp => { if (document.activeElement === inp) return; const v = G[inp.dataset.num]; inp.value = v == null ? '' : v === 0 && inp.dataset.num === 'boilerL' ? '' : n1(v, v % 1 ? 1 : 0).replace(/\./g, ''); });
  $$('#ginBody [data-pre]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === G[b.dataset.pre])));
  renderGot();
}
const autoStyle = () => G.prefs.style || 'classico';
function renderGot() {
  const p = G.prefs, chips = [];
  Object.entries(p.fams).filter(([f]) => FAMADJ[f]).sort((a, b) => b[1] - a[1]).forEach(([f, v]) => {
    if (v < 0) { chips.push(chip(`Senza note ${FAMNOUN[f]}`, `fam:${f}`)); return; }
    const k = LVL.findIndex(l => l[0] === v); const w = LVL[Math.max(0, k)][1];
    chips.push(`<span class="gchip"><button type="button" class="gc-b" data-cycle="${f}" aria-label="${esc(cap(FAMADJ[f]))}, ${w || 'presente'}: cambia intensità">${esc(cap(FAMADJ[f]))}<i class="lv" aria-hidden="true">${[0, 1, 2].map(i => `<b${i <= k ? ' class="on"' : ''}></b>`).join('')}</i></button><button type="button" class="x" data-rmp="fam:${f}" aria-label="Togli ${esc(FAMADJ[f])}">×</button></span>`);
  });
  if (p.dry > 0) chips.push(chip('Secco', 'dry')); if (p.dry < 0) chips.push(chip('Morbido', 'dry'));
  if (p.juniper > 0) chips.push(chip('Molto ginepro', 'jun')); if (p.juniper < 0) chips.push(chip('Poco ginepro', 'jun'));
  Object.keys(p.named || {}).forEach(id => chips.push(chip(CATBYID[id].nome, `nm:${id}`, true)));
  (p.banned || []).forEach(id => chips.push(chip(`Senza ${CATBYID[id].nome.toLowerCase()}`, `bn:${id}`)));
  const have = new Set(Object.keys(p.fams));
  const add = `<label class="sr" for="ginAddNote">Aggiungi una nota</label><select id="ginAddNote" class="gc-add"><option value="">+ Aggiungi</option>${PREF_FAMS.filter(f => !have.has(f)).map(f => `<option value="fam:${f}">${cap(FAMADJ[f])}</option>`).join('')}${p.dry ? '' : '<option value="dry:1">Secco</option><option value="dry:-1">Morbido</option>'}</select>`;
  const miss = (p.missing || []).length ? `<p class="tiny muted">Non ho nel catalogo del gin: ${esc(p.missing.join(', '))}.</p>` : '';
  $('#ginGot').innerHTML = `<div class="gc-h"><span class="tiny muted">${G.text.trim() ? 'Ho capito così' : 'Senza descrizione parto da un classico'}</span></div><div class="gc-list">${chips.join('')}${add}</div>${miss}`;
}
function chip(label, key, isBot) { return `<span class="gchip${isBot ? ' bot' : ''}"><span class="gc-b">${esc(label)}</span><button type="button" class="x" data-rmp="${key}" aria-label="Togli ${esc(label.toLowerCase())}">×</button></span>`; }

// i chip modificano le preferenze; la frase nel campo si riscrive di conseguenza
function setPrefs(p, { fromText = false } = {}) {
  G.prefs = p; if (!fromText) G.text = prefsPhrase(p);
  G.overrides = {};   // le dosi personalizzate valgono per una proposta: cambiandola si riparte
  syncControls(); renderOut(); changed();
}

function bind() {
  let tT = null;
  $('#ginText').addEventListener('input', e => { clearTimeout(tT); tT = setTimeout(() => { G.text = e.target.value; setPrefs(parsePrefs(G.text), { fromText: true }); }, 300); });
  $('#ginText').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); clearTimeout(tT); G.text = e.target.value; setPrefs(parsePrefs(G.text), { fromText: true }); $('#ginOut').scrollIntoView({ block: 'start', behavior: 'smooth' }); } });
  $('#ginEx').addEventListener('click', e => { const b = e.target.closest('[data-gex]'); if (!b) return; G.text = b.dataset.gex; $('#ginText').value = G.text; setPrefs(parsePrefs(G.text), { fromText: true }); });
  $('#ginGot').addEventListener('click', e => {
    const c = e.target.closest('[data-cycle]');
    if (c) { const p = clonePrefs(); const f = c.dataset.cycle; const k = LVL.findIndex(l => l[0] === p.fams[f]); p.fams[f] = LVL[(k + 1) % LVL.length][0]; setPrefs(p); $(`#ginGot [data-cycle="${f}"]`)?.focus(); return; }
    const r = e.target.closest('[data-rmp]'); if (!r) return;
    const p = clonePrefs(); const [k, v] = r.dataset.rmp.split(':');
    if (k === 'fam') delete p.fams[v]; if (k === 'dry') p.dry = 0; if (k === 'jun') p.juniper = 0;
    if (k === 'nm') delete p.named[v]; if (k === 'bn') p.banned = p.banned.filter(x => x !== v);
    setPrefs(p); $('#ginText').focus();
  });
  $('#ginGot').addEventListener('change', e => { if (e.target.id !== 'ginAddNote' || !e.target.value) return; const p = clonePrefs(); const [k, v] = e.target.value.split(':');
    if (k === 'fam') p.fams[v] = 1; if (k === 'dry') p.dry = +v; setPrefs(p); $('#ginAddNote')?.focus(); });
  $('#ginStyle').addEventListener('click', e => { const b = e.target.closest('[data-style]'); if (!b) return; G.style = b.dataset.style === autoStyle() && !G.style ? null : b.dataset.style; G.overrides = {}; update(); });
  $('#ginLevel').addEventListener('click', e => { const b = e.target.closest('[data-level]'); if (!b) return; G.level = b.dataset.level; G.overrides = {}; update(); });
  $('#ginStill').addEventListener('click', e => { const b = e.target.closest('[data-basket]'); if (!b) return; G.basket = b.dataset.basket === '1'; update(); });
  $('#ginStages').addEventListener('click', e => { const b = e.target.closest('[data-stages]'); if (!b) return; G.stages = +b.dataset.stages; update(); });
  $('#ginMac').addEventListener('change', e => { G.macerate = e.target.checked; update(); });
  const LIM = { volMl: [50, 100000], abv: [20, 80], spiritAbv: [20, 97], chargeAbv: [20, 70], cut: [40, 85], boilerL: [0, 1000] };
  $('#ginBody').addEventListener('input', e => { const k = e.target.dataset?.num; if (!k) return; const v = pnum(e.target.value);
    if (k === 'boilerL' && !e.target.value.trim()) { G.boilerL = 0; update(false); return; }
    if (k === 'cut' && !e.target.value.trim()) { G.cut = null; update(false); return; }
    if (isFinite(v) && v >= LIM[k][0] && v <= LIM[k][1]) { G[k] = v; update(false); } });
  $('#ginBody').addEventListener('focusout', e => { if (e.target.dataset?.num) syncControls(); });
  $('#ginBody').addEventListener('click', e => {
    const p = e.target.closest('[data-pre]'); if (p) { G[p.dataset.pre] = +p.dataset.v; update(); return; }
    const a = e.target.closest('[data-auto]'); if (a) { G[a.dataset.auto] = null; update(); return; }
    // salto alla ricetta senza cambiare l'indirizzo #gin/…
    if (e.target.closest('[data-jump]')) { e.preventDefault(); $('#ginOut').scrollIntoView({ block: 'start' }); $('#ginName')?.setAttribute('tabindex', '-1'); $('#ginName')?.focus({ preventScroll: true }); }
  });
  // ricetta
  const out = $('#ginOut');
  out.addEventListener('change', e => {
    const g = e.target.closest('[data-grams]');
    if (g) { const id = g.dataset.grams, v = pnum(g.value), R = last.R; if (isFinite(v) && v >= 0) { if (v === 0) exclude(id); else G.overrides[id] = v / R.scale; renderOut(); changed(); $(`#ginOut [data-grams="${id}"]`)?.focus(); } else g.value = gfmt(R.rows.find(r => r.id === id)?.grams || 0); return; }
  });
  out.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('[data-grams]')) { e.preventDefault(); e.target.blur(); } });
  out.addEventListener('input', e => { const m = e.target.closest('[data-meas]'); if (!m) return; G.meas[m.dataset.meas] = m.value; renderDil(); });
  out.addEventListener('click', e => {
    const x = e.target.closest('[data-rmb]'); if (x) { exclude(x.dataset.rmb); renderOut(); changed(); return; }
    if (e.target.closest('[data-reset]')) { G.overrides = {}; G.excluded = []; G.added = []; renderOut(); changed(); return; }
    const st = e.target.closest('[data-step]'); if (st) { const k = st.dataset.step; G.done.has(k) ? G.done.delete(k) : G.done.add(k); st.setAttribute('aria-pressed', String(G.done.has(k))); return; }
    if (e.target.closest('[data-use-est]')) { G.meas = { vol: String(Math.round(last.B.heartsMl)), abv: n1(last.B.run.heartsAbv, 1) }; $$('#ginOut [data-meas]').forEach(i => { i.value = G.meas[i.dataset.meas]; }); renderDil(); return; }
    if (e.target.closest('[data-gin-save]')) { const { R } = last; noteAdd({ kind: 'gin', title: R.name, sub: `Gin · ${volTxt(G.volMl)} a ${pct(G.abv)}%`, hash: ginHash() }); return; }
    if (e.target.closest('[data-gin-copy]')) { copyText(recipeText(), 'Ricetta copiata'); return; }
    if (e.target.closest('[data-gin-link]')) { copyText(location.href, 'Link copiato'); }
  });
}
function exclude(id) { if (CATBYID[id] === JUNIPER) { toast('Senza ginepro non è gin'); return; } G.added = G.added.filter(x => x !== id); if (!G.excluded.includes(id)) G.excluded.push(id); delete G.overrides[id]; }
function clonePrefs() { const p = G.prefs; return { ...p, fams: { ...p.fams }, named: { ...(p.named || {}) }, banned: [...(p.banned || [])], words: [] }; }
function update(full = true) { if (full) syncControls(); else { $$('#ginBody [data-pre]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === G[b.dataset.pre]))); } renderOut(); changed(); }

// ---------- ricetta ----------
let last = null, addCombo = null;
function renderOut() {
  const { R, B, cut } = last = compute();
  // fine del cuore: valore consigliato visibile nel campo vuoto
  const ci = $('#ginCut'); if (ci) { ci.placeholder = n1(R.cut.abv); const why = $('#ginBody [data-cut-why]'); if (why) why.textContent = G.cut == null ? `Consigliato ${n1(R.cut.abv)}%: ${R.cut.why}.` : `Consigliato ${n1(R.cut.abv)}% per questo profilo.`; const a = $('#ginBody [data-auto="cut"]'); if (a) a.hidden = G.cut == null; }
  const modified = Object.keys(G.overrides).length || G.excluded.length || G.added.length;
  const warns = [...B.warn, ...R.warn].map(w => w.txt);
  const C = B.charge;
  const byRole = ROLES.map(k => [k, R.rows.filter(r => r.role === k)]).filter(([, rs]) => rs.length);
  const share = k => R.total ? R.byRole[k] / R.total * 100 : 0;
  $('#ginOut').innerHTML = `<article class="sheet gin-sheet" aria-labelledby="ginName">
    <div class="sheet-hero">${sprig(84)}<div><h2 class="dname" id="ginName">${esc(R.name)}</h2>
      <p class="dmeta">${esc(volTxt(G.volMl))} a ${n1(G.abv, G.abv % 1 ? 1 : 0)}% · ${gfmt(R.total)} g di botaniche · ${G.basket ? 'con cesto per i vapori' : 'in caldaia'}</p></div>
      <div class="sheet-acts"><button type="button" class="btn sm primary" data-gin-save>Salva nel quaderno</button><button type="button" class="btn sm" data-gin-copy>Copia la ricetta</button><button type="button" class="btn sm ghost" data-gin-link>Copia il link</button></div></div>
    <dl class="rstats gin-stats">
      <div><dt>Carica</dt><dd>${n1(C.volL, 2)} L a ${n1(B.chargeAbv, B.chargeAbv % 1 ? 1 : 0)}%</dd></div>
      <div><dt>Botaniche</dt><dd>${gfmt(R.total)} g</dd></div>
      <div><dt>Cuore atteso</dt><dd>~${n1(B.heartsMl, 0)} ml a ~${n1(B.run.heartsAbv, 0)}%</dd></div>
      <div><dt>Fine del cuore</dt><dd>${n1(cut, cut % 1 ? 1 : 0)}%</dd></div></dl>
    ${warns.length ? `<div class="gin-warn"><p class="safety">${warns.map(esc).join(' ')}</p></div>` : ''}
    <div class="gin-b">
      <section aria-labelledby="gs1"><h3 id="gs1"><span class="gn">1</span>La carica</h3>
        <ul class="spec gin-spec">
          <li><span class="q">${n1(C.spiritG)}<em> g</em></span><span>Alcol al ${n1(G.spiritAbv, G.spiritAbv % 1 ? 1 : 0)}%<small>circa ${n1(C.spiritMl)} ml</small></span></li>
          <li><span class="q">${n1(Math.max(0, C.waterG))}<em> g</em></span><span>Acqua demineralizzata<small>circa ${n1(Math.max(0, C.waterMl))} ml</small></span></li>
          <li class="tot"><span class="q">${n1(C.massG)}<em> g</em></span><span>Carica a ${n1(B.chargeAbv, B.chargeAbv % 1 ? 1 : 0)}%<small>${n1(C.volL * 1000)} ml: pesa invece di misurare, la miscela si contrae</small></span></li>
        </ul>
        ${B.runs > 1 ? `<p class="tiny">Per cotta: ${n1(C.spiritG / B.runs)} g di alcol e ${n1(C.waterG / B.runs)} g d'acqua, botaniche divise in ${B.runs}.</p>` : ''}
        <details class="more-d"><summary>Come lo calcolo</summary><p class="tiny">Nel gin finito servono ${n1(B.ethF * 1000)} ml di alcol puro. Un alambicco ${G.stages === 2 ? 'con colonna' : 'semplice'} caricato al ${n1(B.chargeAbv)}% e fermato al ${n1(cut)}% porta nel cuore circa il ${n1(B.run.recovery * 100)}% dell'alcol: il resto resta in caldaia e nelle code, e un poco va con le teste. Le masse vengono dalle densità ufficiali di alcol e acqua a 20 °C. La resa è una stima: la cotta vera la correggi qui sotto, al passo 4.</p></details>
      </section>
      <section aria-labelledby="gs2"><div class="gin-sh"><h3 id="gs2"><span class="gn">2</span>Le botaniche</h3>${modified ? '<button type="button" class="link tiny" data-reset>Torna alla proposta</button>' : ''}</div>
        <div class="pyr" aria-hidden="true">${ROLES.map(k => share(k) ? `<span class="pyr-${k}" style="flex:${share(k).toFixed(2)}"></span>` : '').join('')}</div>
        <p class="pyr-l"><span class="sr">Peso delle botaniche: </span>${ROLES.map(k => `<span><i class="sw pyr-${k}" aria-hidden="true"></i>${ROLEW[k][0]} <b class="num">${n1(share(k))}%</b></span>`).join('')}</p>
        ${byRole.map(([k, rs]) => `<div class="role"><h4>${ROLEW[k][0]} <span class="muted">· ${ROLEW[k][1]}</span></h4><ul class="bots">${rs.map(botRow).join('')}</ul></div>`).join('')}
        <div class="gin-add"><div class="combo" id="ginAddBot"></div></div>
        <p class="tiny muted">Dosi da bilancia: sotto il grammo serve una bilancia da 0,01 g. Nel cesto le dosi sono già aumentate del 30% per la minore estrazione.</p>
      </section>
      <section aria-labelledby="gs-why"><h3 id="gs-why">Perché stanno insieme</h3><ul class="why">${whyHTML(R)}</ul></section>
      <section aria-labelledby="gs3"><h3 id="gs3"><span class="gn">3</span>In alambicco</h3><ol class="gsteps">${stepsHTML(R, B, cut).map(([k, h]) => `<li><button type="button" class="gstep" data-step="${k}" aria-pressed="${G.done.has(k)}"><span class="ck" aria-hidden="true"></span><span>${h}</span></button></li>`).join('')}</ol>
        <p class="tiny muted">Tocca un passo per segnarlo come fatto.</p></section>
      <section aria-labelledby="gs4"><h3 id="gs4"><span class="gn">4</span>Diluizione con le tue misure</h3>
        <p class="tiny muted">Misura il cuore a 20 °C (o correggi con la tabella del tuo alcolometro) dopo averlo lasciato riposare.</p>
        <div class="dil-in">
          <div class="gin-num"><label for="ginMv">Cuore raccolto</label><div class="gin-in"><input id="ginMv" type="text" inputmode="decimal" autocomplete="off" data-meas="vol" placeholder="${n1(B.heartsMl)}" value="${esc(G.meas.vol)}"><span class="u">ml</span></div></div>
          <div class="gin-num"><label for="ginMa">Gradazione misurata</label><div class="gin-in"><input id="ginMa" type="text" inputmode="decimal" autocomplete="off" data-meas="abv" placeholder="${n1(B.run.heartsAbv, 1)}" value="${esc(G.meas.abv)}"><span class="u">% vol</span></div></div>
        </div>
        <div id="ginDil" class="dil-out" aria-live="polite"></div>
      </section>
      <details class="more-d gin-prof"><summary>Profilo aromatico previsto</summary>${profileHTML(R)}</details>
      <p class="safety gin-legal">Distillare alcol in Italia richiede l'autorizzazione dell'Agenzia delle Dogane e dei Monopoli; altrove le regole cambiano. Alambicco elettrico, mai a fiamma libera, caldaia piena al massimo per tre quarti, locale aerato: i vapori d'alcol sono infiammabili.</p>
    </div></article>`;
  renderDil();
  addCombo = makeCombo($('#ginAddBot'), { id: 'ginAddQ', label: 'Aggiungi una botanica', placeholder: 'Aggiungi una botanica…',
    source: () => CAT.map(c => c.I).filter(I => !last.R.rows.some(r => r.I === I)),
    onPick: I => { G.excluded = G.excluded.filter(x => x !== I.id); if (!G.added.includes(I.id)) G.added.push(I.id); renderOut(); changed(); setTimeout(() => $(`#ginOut [data-grams="${I.id}"]`)?.focus(), 0); } });
}
const volTxt = ml => ml >= 1000 ? `${n1(ml / 1000, ml % 1000 ? (ml % 100 ? 2 : 1) : 0)} L` : `${n1(ml)} ml`;
function botRow(r) {
  const c = r.c, isJ = c === JUNIPER, m = METHODS[r.method];
  const tag = r.method === 'macera' ? 'Macera 12–18 h' : m.w;
  return `<li class="bot${r.user ? ' user' : ''}">
    <span class="bi">${catIcon(r.I, 16)}<span><a class="bn" href="#esplora/${r.id}" title="Apri ${esc(c.nome)} in Esplora">${esc(c.nome)}</a><small>${esc(c.parte)} · ${esc(c.prep)}${c.nota || r.I.note ? ` · <span class="bw">${esc(c.nota || r.I.note)}</span>` : ''}</small></span></span>
    <span class="mt mt-${r.method}" title="${esc(cap(m.d))}">${tag}</span>
    <span class="gq"><label class="sr" for="gq-${r.id}">Grammi di ${esc(c.nome)}</label><input id="gq-${r.id}" type="text" inputmode="decimal" data-grams="${r.id}" value="${gfmt(r.grams)}"><em>g</em></span>
    <button type="button" class="x" data-rmb="${r.id}" aria-label="Togli ${esc(c.nome)}"${isJ ? ' disabled title="Senza ginepro non è gin"' : ''}>×</button>
  </li>`;
}
function whyHTML(R) {
  const H = R.harmony, L = [];
  const fam = i => `<b>${esc(famLabel(i))}</b>`;
  const seen = new Set();
  H.links.filter(l => { const k = [l.A.id, l.B.id].sort().join('|'); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6).forEach(l => {
    if (!l.link) { L.push(`<b>${esc(l.A.name)}</b> lega poco con le altre: dosala bassa o toglila.`); return; }
    const w = vOf(l.total).w.toLowerCase();
    const how = l.link.kind === 'shared' ? `condivide le note ${fam(l.link.i)} (${esc(famMolecules(l.link.i))})` : `porta ${fam(l.link.i)} che si lega a ${fam(l.link.j)}`;
    L.push(`<b>${esc(l.A.name)}</b> con <b>${esc(l.B.name)}</b>: ${how}. Abbinamento ${esc(w)}.`);
  });
  const lv = { testa: 'fresche', cuore: 'centrali', fondo: 'profonde' };
  if (H.roles.length === 3) L.push(`Copre note ${H.roles.map(k => lv[k]).join(', ')}: il profumo ha un attacco, un corpo e una coda.`);
  else L.push(`Mancano le note ${ROLES.filter(k => !H.roles.includes(k)).map(k => lv[k]).join(' e ')}: il profumo resta più corto.`);
  if (R.prefs.dry > 0) L.push(H.tondi.length ? `Per restare secco tieni bassa ${H.tondi.map(I => esc(I.name.toLowerCase())).join(' e ')}: dà rotondità.` : 'Nessuna botanica che arrotonda (liquirizia, vaniglia, iris): resta secco.');
  if (R.prefs.dry < 0 && H.tondi.length) L.push(`${H.tondi.map(I => esc(I.name)).join(' e ')} ${H.tondi.length > 1 ? 'danno' : 'dà'} la rotondità che hai chiesto.`);
  if (H.weak && H.weak.t < 14) L.push(`L'anello debole è <b>${esc(H.weak.A.name)}</b> con <b>${esc(H.weak.B.name)}</b>: tieni basse le loro dosi.`);
  return L.map(s => `<li>${s}</li>`).join('');
}
const listY = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];
function stepsHTML(R, B, cut) {
  const by = m => R.rows.filter(r => r.method === m);
  const names = rs => listY(rs.map(r => `${esc(r.c.nome.toLowerCase())} <span class="num">${gfmt(r.grams)} g</span>`));
  const mac = by('macera'), pot = by('caldaia'), bas = by('cesto');
  const S = [];
  S.push(['pesa', `Pesa ${n1(B.charge.spiritG)} g di alcol e ${n1(Math.max(0, B.charge.waterG))} g d'acqua e mescolali: è la carica.`]);
  if (mac.length) S.push(['macera', `La sera prima metti nella carica ${names(mac)}. Chiudi e lascia al buio 12–18 ore.`]);
  const load = [];
  if (pot.length) load.push(`aggiungi ${names(pot)} appena prima di scaldare`);
  if (bas.length) load.push(`riempi il cesto con ${names(bas)}, senza pressare`);
  S.push(['carica', `Versa la carica in caldaia${mac.length ? ' con le botaniche in macerazione' : ''}${load.length ? '; ' + load.join('; ') : ''}.`]);
  S.push(['teste', `Scalda piano. Scarta i primi ${n1(B.foreMl)} ml e metti da parte i successivi ${n1(B.headsMl)} ml (teste): non vanno nel gin.`]);
  S.push(['cuore', `Raccogli il cuore in vasetti numerati finché il distillato in uscita scende al ${n1(cut, cut % 1 ? 1 : 0)}%. Ti aspetti circa ${n1(B.heartsMl)} ml a ${n1(B.run.heartsAbv)}%.`]);
  S.push(['code', 'Il resto sono code: tienile a parte, puoi aggiungerle alla carica della prossima cotta.']);
  S.push(['riposo', 'Annusa i vasetti dell\'ultimo tratto e unisci solo quelli che ti piacciono. Lascia riposare il cuore un giorno, poi misura e diluisci qui sotto.']);
  return S;
}
function renderDil() {
  const host = $('#ginDil'); if (!host || !last) return;
  const B = last.B, mv = pnum(G.meas.vol), ma = pnum(G.meas.abv);
  const est = !(mv > 0) || !(ma > 0);
  const vol = est ? B.heartsMl : mv, abv = est ? B.run.heartsAbv : ma;
  const d = dilution({ volMl: vol, abv, targetAbv: G.abv });
  if (!d.ok) { host.innerHTML = `<p class="safety">${d.why === 'basso' ? `Il cuore è già al ${n1(abv, 1)}%, sotto il ${n1(G.abv, 1)}% che vuoi: non va diluito. Imbottiglialo così o abbassa la gradazione del gin.` : 'Inserisci volume e gradazione misurati.'}</p>`; return; }
  const bott = d.finalMl / 700;
  host.innerHTML = `<div class="dil-big"><span class="tiny muted">${est ? 'Con i valori attesi' : 'Con le tue misure'}</span>
      <p><b>Aggiungi ${n1(d.waterG)} g d'acqua</b> <span class="muted">(circa ${n1(d.waterMl)} ml)</span></p>
      <p>Ottieni ${n1(d.finalMl)} ml al ${n1(G.abv, G.abv % 1 ? 1 : 0)}%${bott >= 0.5 ? ` · ${n1(bott, 1)} bottiglie da 70 cl` : ''}.</p></div>
    ${est ? `<p class="tiny muted">Sono stime: scrivi sopra le tue misure${G.meas.vol || G.meas.abv ? '' : ''}. <button type="button" class="link tiny" data-use-est>Parti dai valori attesi</button></p>` : ''}
    <details class="more-d"><summary>Perché non basta un calcolo a volume</summary><p class="tiny">A volume verrebbero ${n1(d.naiveMl)} ml d'acqua: acqua e alcol mescolati occupano meno della somma dei due volumi, quindi ne servono ${n1(d.waterMl - d.naiveMl)} ml in più. Pesando non sbagli. Aggiungi l'acqua poco alla volta mescolando: se il gin si vela, le botaniche oleose (agrumi, ginepro) sono tante per una diluizione così bassa. Dopo 2–3 giorni rimisura e correggi.</p></details>`;
}
function profileHTML(R) {
  const labels = FAM.map(f => ({ t: f[2] }));
  const tgt = R.target.some(Boolean) ? [{ v: R.target.map(v => Math.min(5, v)), c: 'var(--muted)', fo: 0, dash: '4 3' }] : [];
  return `<div class="mixradar" style="--rfs:11px">${radar(labels, [{ v: R.profile, c: 'var(--ink)', fo: 0.12 }, ...tgt], 112, 76)}</div>
    <p class="tiny muted">La forma piena è una stima del gin dalle botaniche e dalle loro dosi${tgt.length ? '; il tratteggio è quello che hai chiesto' : ''}. Il ginepro tira sempre verso il resinoso.</p>`;
}
function recipeText() {
  const { R, B, cut } = last; const C = B.charge;
  const L = [R.name, `${volTxt(G.volMl)} a ${pct(G.abv)}% vol`, '',
    'Carica', `  ${n1(C.spiritG)} g alcol al ${pct(G.spiritAbv)}% (circa ${n1(C.spiritMl)} ml)`, `  ${n1(C.waterG)} g acqua (circa ${n1(C.waterMl)} ml)`, `  = ${n1(C.volL * 1000)} ml a ${pct(B.chargeAbv)}%`, '',
    'Botaniche', ...R.rows.map(r => `  ${gfmt(r.grams)} g  ${r.c.nome} (${r.role}, ${METHODS[r.method].w.toLowerCase()})`), '',
    'In alambicco', ...stepsHTML(R, B, cut).map(([, h], i) => `${i + 1}. ${h.replace(/<[^>]+>/g, '')}`), '',
    `Cuore atteso: ~${n1(B.heartsMl)} ml a ~${n1(B.run.heartsAbv, 1)}%; acqua per diluire: ~${n1(B.dil.waterG)} g.`, '', location.href];
  return L.join('\n');
}

// ---------- ingresso ----------
export function renderGin() {
  if (!G.built) build();
  syncControls(); renderOut();
}
