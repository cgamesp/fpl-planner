/* Motor do planeador: odds -> golos esperados -> pontos esperados -> plano de transferências e chips.
   Funciona no browser (window.FPLEngine) e em Node (module.exports). */
(function (root) {
'use strict';
const G_PTS = [0, 10, 6, 5, 4], CS_PTS = [0, 4, 4, 1, 0], NEED = [0, 2, 5, 5, 3], MINP = [0, 1, 3, 2, 1], MAXP = [0, 1, 5, 5, 3];
const H = {gw:0, n:1, min:2, g:3, a:4, cs:5, gc:6, sv:7, bon:8, yc:9, rc:10, xg:11, xa:12, dc:13, pts:14, st:15};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sum = a => a.reduce((x, y) => x + y, 0);
const pois = (l, n) => { const o = [Math.exp(-l)]; for (let i = 1; i <= n; i++) o.push(o[i - 1] * l / i); return o; };
const eFloor = (l, k) => { const p = pois(l, 14); let s = 0; for (let i = k; i <= 14; i++) s += Math.floor(i / k) * p[i]; return s; };

/* ---------- 1. Odds -> golos esperados por equipa ---------- */
function scoreProbs(lh, la) { // Poisson com correção de Dixon-Coles nos resultados baixos
  const A = pois(lh, 10), B = pois(la, 10), rho = -0.06, over = {1.5: 0, 2.5: 0, 3.5: 0};
  let h = 0, d = 0, a = 0, bt = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    let p = A[i] * B[j];
    if (i < 2 && j < 2) p *= i + j === 0 ? 1 - lh * la * rho : i === 0 ? 1 + lh * rho : j === 0 ? 1 + la * rho : 1 - rho;
    if (i > j) h += p; else if (i === j) d += p; else a += p;
    if (i && j) bt += p;
    for (const k in over) if (i + j > k) over[k] += p;
  }
  return {h, d, a, bt, over};
}
const devig = o => { const s = sum(o.map(x => 1 / x)); return o.map(x => 1 / x / s); };
function solveOdds(o) {
  const [ph, pd, pa] = devig(o.x), T = [];
  for (const k in o.ou || {}) if (o.ou[k] && o.ou[k].length === 2) T.push([k, devig(o.ou[k])[0]]);
  const bt = o.bt && o.bt.length === 2 ? devig(o.bt)[0] : null;
  const err = (h, a) => {
    const s = scoreProbs(h, a);
    let e = 2 * (s.h - ph) ** 2 + (s.d - pd) ** 2 + 2 * (s.a - pa) ** 2;
    for (const [k, p] of T) e += 1.5 / T.length * (s.over[k] - p) ** 2;
    return bt === null ? e : e + .7 * (s.bt - bt) ** 2;
  };
  let b = [1.4, 1.2], e = err(1.4, 1.2);
  for (let step = .4; step > .004; step /= 2) for (let imp = true; imp;) {
    imp = false;
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const c = [b[0] + x * step, b[1] + y * step];
      if (c[0] < .1 || c[1] < .1) continue;
      const q = err(c[0], c[1]);
      if (q < e - 1e-12) { e = q; b = c; imp = true; }
    }
  }
  return b;
}

/* ---------- 2. Força das equipas (xG da época + odds) ---------- */
function teamModel(d, odds, asOf) {
  const nT = d.teams.length, xg = {};
  for (const p of d.players) for (const r of p.h) if (r[0] < asOf && r[H.n] === 1) xg[p.t + '_' + r[0]] = (xg[p.t + '_' + r[0]] || 0) + r[H.xg];
  const obs = [];
  for (const f of d.fixtures) {
    if (!f.fin || f.gw >= asOf) continue;
    const m = (t, g) => { const x = xg[t + '_' + f.gw]; return x === undefined ? g : .75 * x + .25 * g; };
    obs.push([f.h, f.a, m(f.h, f.hs), m(f.a, f.as_), .96 ** (asOf - 1 - f.gw)]);
  }
  for (const k in odds) { const [h, a] = k.split('_').map(Number); obs.push([h, a, odds[k][0], odds[k][1], 6]); }
  const att = Array(nT + 1).fill(1), def = Array(nT + 1).fill(1);
  let home = 1.35, away = 1.15; const K = 3;
  if (obs.length) for (let it = 0; it < 80; it++) {
    const an = att.map(() => K * 1.25), ad = att.map(() => K * 1.25), dn = an.slice(), dd = an.slice();
    let hn = 0, hd = 0, wn = 0, wd = 0;
    for (const [h, a, y, z, w] of obs) {
      an[h] += w * y; ad[h] += w * home * def[a]; an[a] += w * z; ad[a] += w * away * def[h];
      dn[a] += w * y; dd[a] += w * home * att[h]; dn[h] += w * z; dd[h] += w * away * att[a];
      hn += w * y; hd += w * att[h] * def[a]; wn += w * z; wd += w * att[a] * def[h];
    }
    for (let i = 1; i <= nT; i++) { att[i] = (att[i] + an[i] / ad[i]) / 2; def[i] = (def[i] + dn[i] / dd[i]) / 2; }
    home = hn / hd; away = wn / wd;
  }
  return {att, def, home, away, lam: (h, a) => [home * att[h] * def[a], away * att[a] * def[h]]};
}

/* ---------- 3. Taxas por jogador ---------- */
function lstsq(X, y, ridge) {
  const n = X[0].length, A = Array.from({length: n}, (_, i) => Array.from({length: n + 1}, (_, j) => j < n ? (i === j ? ridge : 0) : 0));
  X.forEach((r, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; A[i][n] += r[i] * y[k]; } });
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) if (k !== i) { const f = A[k][i] / A[i][i]; for (let j = i; j <= n; j++) A[k][j] -= f * A[i][j]; }
  return A.map((r, i) => r[n] / r[i]);
}
function playerModel(d, tm, asOf) {
  const lamOf = {}; // equipa_jornada -> [golos esperados a favor, contra]
  for (const f of d.fixtures) if (f.gw < asOf) {
    const l = tm.lam(f.h, f.a);
    for (const [t, x, y] of [[f.h, l[0], l[1]], [f.a, l[1], l[0]]]) { const q = lamOf[t + '_' + f.gw] = lamOf[t + '_' + f.gw] || [0, 0]; q[0] += x; q[1] += y; }
  }
  const R = {}, tot = {a: 0, xa: 0, g: 0, xg: 0};
  for (const p of d.players) {
    const r = R[p.id] = {e: 0, ec: 0, m: 0, xg: 0, xa: 0, dc: 0, sv: 0, yc: 0, rc: 0};
    for (const h of p.h) {
      if (h[0] >= asOf || !h[H.min]) continue;
      const w = .95 ** (asOf - 1 - h[0]), L = lamOf[p.t + '_' + h[0]] || [1.3, 1.3], f = h[H.min] / 90;
      r.m += w * f; r.e += w * f * L[0] / h[H.n]; r.ec += w * f * L[1] / h[H.n];
      r.xg += w * (.85 * h[H.xg] + .15 * h[H.g]); r.xa += w * (.85 * h[H.xa] + .15 * h[H.a]);
      r.dc += w * h[H.dc]; r.sv += w * h[H.sv]; r.yc += w * h[H.yc]; r.rc += w * h[H.rc];
      tot.a += h[H.a]; tot.xa += h[H.xa]; tot.g += h[H.g]; tot.xg += h[H.xg];
    }
  }
  const aAdj = tot.xa ? clamp(tot.a / tot.xa, 1, 1.5) : 1.2, gAdj = tot.xg ? clamp(tot.g / tot.xg, .9, 1.1) : 1;
  // médias por posição (com efeito do preço) para estabilizar amostras pequenas
  const prior = {};
  for (let pos = 1; pos <= 4; pos++) {
    const q = d.players.filter(p => p.p === pos && R[p.id].m > 4), mean = (a, b) => sum(q.map(p => R[p.id][a])) / Math.max(1e-6, sum(q.map(p => R[p.id][b])));
    const fit = k => q.length > 8 && pos > 1 ? lstsq(q.map(p => [1, p.c / 10 - 5]), q.map(p => R[p.id][k] / R[p.id].e), .5) : [0, 0];
    prior[pos] = {xg: fit('xg'), xa: fit('xa'), dc: mean('dc', 'm'), sv: mean('sv', 'ec'), yc: mean('yc', 'm'), rc: mean('rc', 'm')};
  }
  // bónus ~ posição + golos + assistências + baliza inviolada
  const bon = {};
  for (let pos = 1; pos <= 4; pos++) {
    const X = [], y = [];
    for (const p of d.players) if (p.p === pos) for (const h of p.h) if (h[0] < asOf && h[H.min] >= 45 && h[H.n] === 1) { X.push([1, h[H.g], h[H.a], h[H.cs]]); y.push(h[H.bon]); }
    bon[pos] = X.length > 30 ? lstsq(X, y, 1) : [.1, 1, .5, .3];
  }
  for (const p of d.players) {
    const r = R[p.id], P = prior[p.p], pr = c => Math.max(.002, c[0] + c[1] * (p.c / 10 - 5));
    const KE = 4.5, KM = 4;
    r.shG = (r.xg + KE * pr(P.xg)) / (r.e + KE) * gAdj;
    r.shA = (r.xa + KE * pr(P.xa)) / (r.e + KE) * aAdj;
    if (p.p === 1) { r.shG = 0; r.shA = .004; }
    r.dc90 = (r.dc + KM * P.dc) / (r.m + KM); r.svR = (r.sv + 5 * P.sv) / (r.ec + 5);
    r.yc90 = (r.yc + 6 * P.yc) / (r.m + 6); r.rc90 = (r.rc + 30 * P.rc) / (r.m + 30);
    let res = 0, n = 0;
    const st = [], sub = [], rows = p.h.filter(h => h[0] < asOf).slice(-12);
    for (const h of p.h) if (h[0] < asOf && h[H.min] >= 45 && h[H.n] === 1) { const b = bon[p.p]; res += h[H.bon] - b[0] - b[1] * h[H.g] - b[2] * h[H.a] - b[3] * h[H.cs]; n++; }
    r.bon = bon[p.p]; r.bonRes = res / (n + 10);
    // minutos: jogos recentes pesam mais; se um titular habitual falhou jogos e já voltou, a ausência quase não conta
    // (foi lesão ou castigo); se continua sem jogar, conta parcialmente (pode ter perdido o lugar)
    const pl = rows.filter(h => h[H.min] > 0), reg = pl.length && pl.filter(h => h[H.st] > 0).length / pl.length > .6;
    // paragem longa (3+ jogos a zero) já terminada: quase não conta, e a entrada como suplente no regresso conta pouco
    let lastOn = -1, run = 0; const rw = rows.map(() => 1);
    rows.forEach((h, i) => { if (h[H.min] > 0) { lastOn = i; if (run >= 3 && reg) { for (let j = i - run; j < i; j++) rw[j] = .15; if (!h[H.st]) rw[i] = .3; } run = 0; } else run++; });
    let W = .35, S = .35 * .15, B = .35 * .15, ms = 81 * 1.5, mw = 1.5, l60 = .92 * 2, lw = 2, bs = 20, bw = 1;
    let age = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const h = rows[i], f = h[H.min] === 0 && reg ? (i < lastOn ? .2 : .35) * rw[i] : rw[i], w = .82 ** age * f, k = h[H.n];
      age += f;
      W += w;
      if (h[H.st] > 0) { S += w * Math.min(1, h[H.st] / k); ms += w * h[H.min] / Math.max(1, h[H.st]); mw += w; l60 += w * (h[H.min] / Math.max(1, h[H.st]) >= 60 ? 1 : 0); lw += w; }
      else if (h[H.min] > 0) { B += w; bs += w * h[H.min] / k; bw += w; }
    }
    r.pS = S / W; r.pB = B / W; r.mS = ms / mw; r.q60 = l60 / lw; r.mB = bs / bw;
  }
  Object.defineProperty(R, '_ar', {value: tot.g ? clamp(tot.a / tot.g, .7, 1) : .85, enumerable: false}); // assistências FPL por golo
  return R;
}

/* ---------- 4. Disponibilidade ---------- */
const MON = {jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11};
function avail(p, ko, k) { // k = nº de jornadas a partir da próxima
  if (p.st === 'a') return 1;
  if (p.st === 'u') return 0;
  const m = /(?:back|until) (\d+) (\w{3})/.exec(p.nw || '');
  if (m && MON[m[2].toLowerCase()] !== undefined) {
    const K = new Date(ko); let D = new Date(Date.UTC(K.getUTCFullYear(), MON[m[2].toLowerCase()], +m[1]));
    if (D - K > 200 * 864e5) D.setUTCFullYear(D.getUTCFullYear() - 1); else if (K - D > 200 * 864e5) D.setUTCFullYear(D.getUTCFullYear() + 1);
    if (K < D) return 0;
    return p.st === 'i' ? (K - D > 7 * 864e5 ? .9 : .7) : 1;
  }
  if (p.st === 'd') { const c = (p.ch === null ? 50 : p.ch) / 100; return Math.min(1, c + (1 - c) * (k <= 0 ? 0 : k === 1 ? .6 : .9)); }
  return k < 2 ? 0 : k < 4 ? .25 : .5;
}

/* ---------- 5. Pontos esperados ---------- */
function pDC(mu, thr) { // binomial negativa (r = 9) para as ações defensivas
  const r = 9, q = r / (r + mu); let p = q ** r, s = 0;
  for (let i = 0; i < thr; i++) { s += p; p *= (i + r) / (i + 1) * (1 - q); }
  return Math.max(0, 1 - s);
}
const W_G = .85, W_A = .8; // peso das odds de jogador (marcar, assistir); o resto vem das estatísticas da época
/* A odd de marcador é devolvida se o jogador não entrar em campo, por isso a probabilidade de jogar aplica-se sempre à parte.
   A dúvida é entre titular e suplente. Por omissão, lê-se a odd como a de um titular: nas odds de 27-29/12/2026, os suplentes têm
   odds de titular (1,26 vezes o ritmo da época, contra 1,22 nos titulares), e a margem das casas fica em 22%, contra 62% na outra leitura.
   Com opt.oddsPlay, a odd já inclui essa dúvida e só se multiplica pela probabilidade de entrar em campo. */
const minApp = r => (r.pS * r.mS + r.pB * r.mB) / Math.max(.01, r.pS + r.pB) / 90;
function points(p, r, lt, lo, av, agL, asL, o, play) {
  const pS = o && o.start !== undefined ? o.start * (av ? 1 : 0) : r.pS * av, pB = o && o.start !== undefined ? (1 - o.start) * .5 * (av ? 1 : 0) : Math.min(r.pB * av, 1 - pS);
  const xM = (pS * r.mS + pB * r.mB) / 90, p60 = pS * r.q60, ps = p.p;
  const mix = pS + pB * r.mB / r.mS; // exposição em «jogos de titular»
  const pl = pS + pB, use = !play ? mix : o && o.start !== undefined ? xM / Math.max(.05, minApp(r)) : pl;
  let lg = r.shG * lt * xM, la = r.shA * lt * xM; const lg0 = lg, la0 = la;
  if (agL !== undefined) lg = (1 - W_G) * lg + W_G * agL * use;
  if (asL !== undefined) la = (1 - W_A) * la + W_A * asL * use;
  const svL = ps === 1 ? r.svR * (.5 * lo + .75) : 0, dcP = ps > 1 ? pDC(r.dc90 * r.mS / 90, ps === 2 ? 10 : 12) : 0, cs = Math.exp(-lo * .95), b = r.bon;
  const c = {
    app: 2 * p60 + (pS + pB - p60), gol: lg * G_PTS[ps], ast: la * 3, cs: p60 * cs * CS_PTS[ps],
    gc: ps <= 2 ? -pS * eFloor(lo * r.mS / 90, 2) : 0, sv: ps === 1 ? pS * eFloor(svL, 3) : 0,
    dc: ps > 1 ? 2 * pS * dcP : 0,
    bon: Math.max(0, pS * (b[0] + r.bonRes) + b[1] * lg + b[2] * la + b[3] * p60 * cs), crt: -(r.yc90 + 3 * r.rc90) * xM};
  let t = 0; for (const k in c) t += c[k];
  // probabilidades para mostrar: média entre jogar de início e sair do banco
  const at1 = l => { if (play) return pl ? pl * (1 - Math.exp(-l / pl)) : 0; const x = mix ? l / mix : 0; return pS * (1 - Math.exp(-x)) + pB * (1 - Math.exp(-x * r.mB / r.mS)); };
  const at2 = l => { const h = x => 1 - Math.exp(-x) * (1 + x); if (play) return pl ? pl * h(l / pl) : 0; const x = mix ? l / mix : 0; return pS * h(x) + pB * h(x * r.mB / r.mS); };
  return {t: Math.max(0, t), c, lg, la, pG: at1(lg), pG2: at2(lg), pA: at1(la), pGA: at1(lg + la), cs, pS, pB, p60, svL, dcP, pY: 1 - Math.exp(-r.yc90 * xM), xM: xM * 90};
}

function project(d, opt) {
  opt = opt || {};
  const from = opt.from || d.next, to = Math.min(38, from + (opt.horizon || 8) - 1), oddsL = {}, oddsBy = {};
  for (const o of opt.noOdds ? [] : d.odds || []) { oddsL[o.h + '_' + o.a] = solveOdds(o); oddsBy[o.h + '_' + o.a] = o; }
  const asOf = opt.asOf || from, tm = teamModel(d, oddsL, asOf), R = playerModel(d, tm, asOf), byT = {};
  for (const p of d.players) (byT[p.t] = byT[p.t] || []).push(p);
  const X = {}, fixtures = [], ov = opt.over || {};
  for (const p of d.players) X[p.id] = {gw: {}, det: {}};
  // odds de marcar e de assistir: retira a margem para que a soma dos jogadores bata certo com os golos esperados da equipa
  const fx = d.fixtures.filter(f => f.gw >= from && f.gw <= to && (opt.asOf || !f.fin)), L1 = {ag: {}, as: {}}, corr = {ag: {}, as: {}}, ref = i => opt.oddsPlay ? Math.max(.15, minApp(R[i])) : R[i].mS / 90;
  for (const f of fx) {
    const k = f.h + '_' + f.a, m = tm.lam(f.h, f.a), o = oddsL[k];
    f._l = o ? o : m; fixtures.push({...f, lh: f._l[0], la: f._l[1], src: o ? oddsBy[k].src : null, pr: scoreProbs(f._l[0], f._l[1])});
    for (const mk of o ? ['ag', 'as'] : []) for (const [t, l] of [[f.h, f._l[0]], [f.a, f._l[1]]]) {
      const od = oddsBy[k][mk] || {}, tg = l * (mk === 'ag' ? .95 : .93 * R._ar);
      const L = byT[t].filter(p => od[p.id]).map(p => { const r = R[p.id], a = avail(p, f.ko, f.gw - d.next); return [p, 1 / od[p.id], opt.oddsPlay ? (r.pS + r.pB) * a : r.pS * a + r.pB * a * r.mB / r.mS]; });
      if (L.length < 6) continue;
      const S = q => sum(L.map(([, x, w]) => -Math.log(1 - Math.min(.95, x * q)) * w));
      let a = .45, b = 1.05; for (let i = 0; i < 25; i++) { const c = (a + b) / 2; if (S(c) > tg) b = c; else a = c; }
      for (const [p, x] of L) {
        const v = L1[mk][p.id + '_' + f.id] = -Math.log(1 - Math.min(.95, x * a));
        (corr[mk][p.id] = corr[mk][p.id] || []).push(v / l / ref(p.id));
      }
    }
  }
  const agL = L1.ag, asL = L1.as, P0 = {};
  for (const p of d.players) P0[p.id] = [R[p.id].shG, R[p.id].shA]; // quotas só com estatísticas, para mostrar ao lado das odds
  // as odds de jogador também corrigem as quotas usadas nas jornadas ainda sem odds
  for (const [mk, q, w] of [['ag', 'shG', .7], ['as', 'shA', .6]]) for (const id in corr[mk]) { const r = R[id]; r[q] = (1 - w) * r[q] + w * sum(corr[mk][id]) / corr[mk][id].length; }
  for (const f of fx) for (const [t, u, lt, lo, home] of [[f.h, f.a, f._l[0], f._l[1], 1], [f.a, f.h, f._l[1], f._l[0], 0]])
    for (const p of byT[t] || []) {
      const a = opt.asOf ? 1 : avail(p, f.ko, f.gw - d.next), q = points(p, R[p.id], lt, lo, a, agL[p.id + '_' + f.id], asL[p.id + '_' + f.id], ov[p.id], opt.oddsPlay);
      const x = X[p.id];
      x.gw[f.gw] = (x.gw[f.gw] || 0) + q.t; (x.det[f.gw] = x.det[f.gw] || []).push({...q, opp: u, home, lt, lo, od: f._l && oddsL[f.h + '_' + f.a] ? {
        g: agL[p.id + '_' + f.id] === undefined ? null : [oddsBy[f.h + '_' + f.a].ag[p.id], 1 - Math.exp(-agL[p.id + '_' + f.id]), 1 - Math.exp(-P0[p.id][0] * lt * ref(p.id))],
        a: asL[p.id + '_' + f.id] === undefined ? null : [oddsBy[f.h + '_' + f.a].as[p.id], 1 - Math.exp(-asL[p.id + '_' + f.id]), 1 - Math.exp(-P0[p.id][1] * lt * ref(p.id))]} : null});
    }
  return {from, to, X, R, tm, fixtures};
}

/* ---------- 6. Otimizador ---------- */
const BENCH = [.02, .18, .08, .03];
function ctxOf(d, pr, opt) {
  const gws = []; for (let g = pr.from; g <= pr.to; g++) gws.push(g);
  const P = {}, disc = gws.map((_, i) => (opt.decay || .95) ** i);
  for (const p of d.players) { const v = gws.map(g => pr.X[p.id].gw[g] || 0); P[p.id] = {id: p.id, p: p.p, t: p.t, c: p.c, v, s: sum(v.map((x, i) => x * disc[i]))}; }
  return {gws, disc, P, ban: new Set(opt.ban || []), lock: new Set(opt.lock || []), chips: gws.map(g => (opt.chips || {})[g] || null), opt};
}
function lineup(C, ids, k) { // melhor onze, capitão e ordem do banco para a jornada k
  const S = [[], [], [], [], []];
  for (const i of ids) S[C.P[i].p].push(C.P[i]);
  for (let q = 1; q < 5; q++) S[q].sort((a, b) => b.v[k] - a.v[k]);
  const xi = [], rest = [];
  for (let q = 1; q < 5; q++) S[q].forEach((x, i) => (i < MINP[q] ? xi : rest).push(x));
  rest.sort((a, b) => b.v[k] - a.v[k]);
  const n = [0, 1, 3, 2, 1], bench = [];
  for (const x of rest) if (x.p > 1 && xi.length < 11 && n[x.p] < MAXP[x.p]) { xi.push(x); n[x.p]++; } else bench.push(x);
  bench.sort((a, b) => (a.p === 1 ? -1 : 0) - (b.p === 1 ? -1 : 0) || b.v[k] - a.v[k]);
  let cap = xi[0], vc = null;
  for (const x of xi) if (x.v[k] > cap.v[k]) cap = x;
  for (const x of xi) if (x !== cap && (!vc || x.v[k] > vc.v[k])) vc = x;
  return {xi, bench, cap, vc, base: sum(xi.map(x => x.v[k])) + cap.v[k], bs: sum(bench.map(x => x.v[k]))};
}
// versão rápida, só o valor
const _q = [[], new Float64Array(3), new Float64Array(8), new Float64Array(8), new Float64Array(5)];
function val(C, ids, k, chip) {
  const n = [0, 0, 0, 0, 0];
  for (const i of ids) { const x = C.P[i], a = _q[x.p], v = x.v[k]; let j = n[x.p]++; while (j > 0 && a[j - 1] < v) { a[j] = a[j - 1]; j--; } a[j] = v; }
  const [, g, D, M, F] = _q; let s = g[0] + D[0] + D[1] + D[2] + M[0] + M[1] + F[0], b = 0;
  let i = 3, j = 2, l = 1;
  for (let c = 0; c < 7; c++) {
    const x = i < n[2] ? D[i] : -1, y = j < n[3] ? M[j] : -1, z = l < n[4] ? F[l] : -1, m = Math.max(x, y, z);
    if (m === x) i++; else if (m === y) j++; else l++;
    if (c < 4) s += m; else b += chip === 'bboost' ? m : m * BENCH[c - 3];
  }
  b += g[1] * (chip === 'bboost' ? 1 : BENCH[0]);
  return s + b + Math.max(D[0], M[0], F[0]) * (chip === '3xc' ? 2 : 1);
}
// valor futuro de uma equipa, já a contar com os chips marcados: o Free Hit salta a jornada e o Wildcard refaz a equipa
const fut = (C, ids, k0) => { let s = 0; for (let k = k0; k < C.gws.length; k++) { const c = C.chips[k]; if (c === 'wildcard' && k > k0) break; if (c !== 'freehit') s += C.disc[k] * val(C, ids, k, c); } return s; };
const sell = (now, buy) => now > buy ? buy + Math.floor((now - buy) / 2) : now;

function pool(C, k0, per, extra) {
  const L = [[], [], [], [], []], ks = C.gws.map((_, k) => k).filter(k => k >= k0);
  for (const i in C.P) { const x = C.P[i]; if (C.ban.has(x.id)) continue; const s = sum(ks.map(k => x.v[k] * C.disc[k])); if (s > .5 * ks.length || x.c <= 45) L[x.p].push([x, s]); }
  const out = [[], [], [], [], []];
  for (let q = 1; q < 5; q++) {
    const S = new Set(), n = q === 1 ? Math.ceil(per / 2) : q === 4 ? Math.ceil(per * .8) : per, add = (f, m) => { L[q].sort((a, b) => f(b) - f(a)); for (const z of L[q].slice(0, m)) S.add(z[0].id); };
    add(z => z[1], n); add(z => z[1] - ks.length * .35 * (z[0].c - 40) / 10, Math.ceil(n * .7)); add(z => z[0].v[k0], Math.ceil(n * .4)); add(z => -z[0].c + z[1] / 1000 * 40, 2);
    for (const i of extra || []) if (C.P[i].p === q) S.add(i);
    out[q] = [...S];
  }
  return out;
}

/* Equipa ideal (Wildcard: todo o horizonte; Free Hit: uma jornada) por arrefecimento simulado */
function bestSquad(C, squad, budget, cost, k0, k1, iters) {
  const pl = pool(C, k0, 26, squad.concat([...C.lock])), rnd = (s => () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 3266489917 | 0, (s >>> 0) / 4294967296))(12345 + k0);
  const f = ids => { let s = 0; for (let k = k0; k < k1; k++) if (k === k0 || C.chips[k] !== 'freehit') s += C.disc[k] / C.disc[k0] * val(C, ids, k, k > k0 ? C.chips[k] : null); return s; };
  let best = null, bv = -1;
  for (let rs = 0; rs < 3; rs++) {
    let cur = squad.slice(), cst = sum(cur.map(cost)), tc = {}; cur.forEach(i => tc[C.P[i].t] = (tc[C.P[i].t] || 0) + 1);
    let cv = f(cur), T0 = 4 * (k1 - k0) ** .6;
    if (cv > bv) { bv = cv; best = cur.slice(); }
    for (let it = 0; it < iters; it++) {
      const T = T0 * (1 - it / iters) ** 2 + .02, n = rnd() < .45 ? 1 : rnd() < .8 ? 2 : 3, nx = cur.slice(), t2 = {...tc}; let c2 = cst, ok = true;
      for (let q = 0; q < n && ok; q++) {
        const j = rnd() * 15 | 0, o = nx[j], P = pl[C.P[o].p], i = P[rnd() * P.length | 0];
        if (nx.includes(i) || C.lock.has(o)) { ok = false; break; }
        nx[j] = i; c2 += cost(i) - cost(o); t2[C.P[o].t]--; t2[C.P[i].t] = (t2[C.P[i].t] || 0) + 1;
      }
      if (!ok || c2 > budget) continue;
      for (const t in t2) if (t2[t] > 3) { ok = false; break; }
      if (!ok) continue;
      const v = f(nx);
      if (v > cv || rnd() < Math.exp((v - cv) / T)) { cur = nx; cv = v; cst = c2; tc = t2; if (v > bv) { bv = v; best = nx.slice(); } }
    }
    squad = best;
  }
  return {ids: best, v: bv};
}

function transfersFrom(C, st, k, maxN, wide) { // melhores conjuntos de 0..maxN transferências para o estado
  const P = C.P, pl = C.pools[wide ? 'w' + k : 'n' + k], res = [[{ids: st.ids, bank: st.bank, tr: [], v: fut(C, st.ids, k)}]];
  const keep = wide ? [0, 26, 16, 10, 8] : [0, 8, 5, 4, 3];
  for (let n = 1; n <= maxN; n++) {
    const seen = new Set(), out = [];
    for (const s of res[n - 1]) {
      const tc = {}; for (const i of s.ids) tc[P[i].t] = (tc[P[i].t] || 0) + 1;
      for (let j = 0; j < 15; j++) {
        const o = s.ids[j]; if (C.lock.has(o) || s.tr.some(x => x[1] === o)) continue;
        const money = s.bank + sell(P[o].c, st.buy[o] !== undefined ? st.buy[o] : P[o].c);
        for (const i of pl[P[o].p]) {
          const x = P[i];
          if (x.c > money || s.ids.includes(i) || s.tr.some(q => q[0] === i) || (tc[x.t] || 0) - (P[o].t === x.t ? 1 : 0) >= 3) continue;
          const ids = s.ids.slice(); ids[j] = i;
          const key = ids.slice().sort((a, b) => a - b).join(); if (seen.has(key)) continue; seen.add(key);
          out.push({ids, bank: money - x.c, tr: s.tr.concat([[o, i]]), v: fut(C, ids, k)});
        }
      }
    }
    out.sort((a, b) => b.v - a.v); res.push(out.slice(0, keep[Math.min(n, 4)]));
  }
  return res;
}

function plan(d, pr, opt) {
  /* opt: chips {jornada: chip}, hit (custo por transferência extra), ftv (valor de guardar uma transferência), ban, lock, maxHits */
  opt = Object.assign({hit: 4, ftv: 1.3, maxHits: 1, width: 10, chips: {}}, opt || {});
  const C = opt.ctx || ctxOf(d, pr, opt), N = C.gws.length, e = d.entry;
  const buy0 = {}; e.squad.forEach(x => buy0[x.id] = x.buy);
  const own = e.squad.map(x => x.id);
  C.pools = {}; for (let k = 0; k < N; k++) { if (!k) C.pools.w0 = pool(C, 0, 24, []); C.pools['n' + k] = pool(C, k, 11, []); }
  let beam = [{ids: own, buy: buy0, bank: e.bank, ft: e.ft, sc: 0, path: [], n0: 0}];
  for (let k = 0; k < N; k++) {
    const g = C.gws[k], chip = opt.chips[g], next = [];
    for (const st of beam) {
      const cost = i => st.buy[i] !== undefined && st.ids.includes(i) ? sell(C.P[i].c, st.buy[i]) : C.P[i].c;
      const push = (ids, bank, tr, hits, ft, gain, buy, shown) => {
        const s2 = {ids, buy, bank, ft, n0: k ? st.n0 : tr.length, sc: st.sc + C.disc[k] * gain, path: st.path.concat([{gw: g, k, ids: shown || ids, tr, hits, chip: chip || null, bank, ftBefore: st.ft}])};
        s2.h = s2.sc + fut(C, ids, k + 1) + opt.ftv * Math.min(ft, 5) ** .8; next.push(s2);
      };
      const budget = st.bank + sum(st.ids.map(cost));
      if (chip === 'freehit') {
        const b = bestSquad(C, st.ids, budget, cost, k, k + 1, 9000);
        push(st.ids, st.bank, [], 0, st.ft, val(C, b.ids, k), st.buy, b.ids);
      } else if (chip === 'wildcard') {
        const b = bestSquad(C, st.ids, budget, cost, k, N, opt.wcIters || 9000), out = st.ids.filter(i => !b.ids.includes(i)), inn = b.ids.filter(i => !st.ids.includes(i)), buy = {...st.buy};
        inn.forEach(i => buy[i] = C.P[i].c);
        out.sort((x, y) => C.P[x].p - C.P[y].p || C.P[y].c - C.P[x].c); inn.sort((x, y) => C.P[x].p - C.P[y].p || C.P[y].c - C.P[x].c);
        push(b.ids, budget - sum(b.ids.map(cost)), out.map((o, i) => [o, inn[i]]), 0, st.ft, val(C, b.ids, k), buy);
      } else {
        const mx = Math.min(4, st.ft + opt.maxHits, opt.maxT || 4), R = transfersFrom(C, st, k, Math.max(1, k ? Math.min(mx, 3) : mx), k === 0 && !opt.maxT);
        R.forEach((L, n) => {
          const hits = Math.max(0, n - st.ft); if (hits > opt.maxHits) return;
          for (const r of L.slice(0, k ? 4 : 8)) {
            const buy = {...st.buy}; r.tr.forEach(([, i]) => buy[i] = C.P[i].c);
            push(r.ids, r.bank, r.tr, hits, Math.min(5, st.ft - n + hits + 1), val(C, r.ids, k, chip) - opt.hit * hits, buy);
          }
        });
      }
    }
    next.sort((a, b) => b.h - a.h);
    const seen = new Set(), cnt = {}; beam = [];
    for (const s of next) { // mantém alternativas com diferentes nºs de transferências na 1.ª jornada
      const key = s.ids.slice().sort((a, b) => a - b).join() + s.ft; if (seen.has(key)) continue;
      cnt[s.n0] = cnt[s.n0] || 0;
      if (beam.length < opt.width || cnt[s.n0] < 2) { seen.add(key); cnt[s.n0]++; beam.push(s); }
    }
  }
  const alts = {}; for (const s of beam) if (!alts[s.n0] || s.h > alts[s.n0].h) alts[s.n0] = s;
  return {best: beam[0], alts: Object.values(alts).sort((a, b) => b.h - a.h), C, weeks: beam[0].path.map(w => describe(C, w))};
}
function describe(C, w) {
  const L = lineup(C, w.ids, w.k), x = L.base + (w.chip === '3xc' ? L.cap.v[w.k] : 0) + (w.chip === 'bboost' ? L.bs : 0) - 4 * w.hits;
  return {...w, xi: L.xi.map(p => p.id), bench: L.bench.map(p => p.id), cap: L.cap.id, vc: L.vc.id, pts: x, bs: L.bs, capPts: L.cap.v[w.k]};
}

/* ---------- 7. Taças e plano de chips até ao fim da época ---------- */
/* Os jogos de quem chega à final da Taça da Liga ou às meias-finais da FA Cup são adiados: jornada em branco e, mais tarde, dupla.
   Enquanto a FPL não os marca, usa-se uma hipótese {cc: [finalistas], fa: [semifinalistas]}, que a pessoa pode mudar. */
function cupDefault(d) {
  if (!d.cups) return null;
  const tm = teamModel(d, {}, d.next), str = {};
  for (const t of d.teams) str[t.id] = sum(d.teams.filter(u => u.id !== t.id).map(u => { const a = tm.lam(t.id, u.id), b = tm.lam(u.id, t.id); return a[0] - a[1] + b[1] - b[0]; }));
  return {cc: d.cups.cc.ties.map(t => t.slice().sort((a, b) => str[b] - str[a])[0]), fa: d.teams.map(t => t.id).sort((a, b) => str[b] - str[a]).slice(0, 4)};
}
function applyCups(d, sc) {
  if (!d.cups || !sc) return d;
  const mv = [[d.cups.cc, sc.cc], [d.cups.fa, sc.fa]];
  return {...d, fixtures: d.fixtures.map(f => { for (const [c, t] of mv) if (!f.fin && f.gw === c.gw && c.gw >= d.next && (t.includes(f.h) || t.includes(f.a))) return {...f, gw: c.to, hyp: 1}; return f; })};
}
/* Escolhe em conjunto a jornada de cada chip, refazendo o plano de transferências para cada calendário testado.
   Gerador: cada yield é um passo, para a página não bloquear. opt.pin = {chip: jornada ou 0 (não usar)} */
function* chipPlan(d, opt) {
  opt = opt || {};
  const pr = project(d, {horizon: 38 - d.next + 1, over: opt.over, oddsPlay: opt.oddsPlay}), pin = opt.pin || {}, g0 = Math.max(20, pr.from), log = {};
  const names = d.entry.chips2.filter(c => pin[c] !== 0), gws = []; for (let g = g0; g <= 38; g++) gws.push(g);
  const key = s => names.map(c => c + s[c]).join();
  const run = s => {
    const k = key(s); if (log[k]) return log[k];
    const chips = {}; for (const c in s) if (s[c]) chips[s[c]] = c;
    const L = plan(d, pr, {ban: opt.ban, lock: opt.lock, decay: .98, chips, width: 2, maxHits: 0, maxT: 2, wcIters: 3500});
    return log[k] = {s: {...s}, L, tot: sum(L.weeks.map(w => val(L.C, w.ids, w.k, w.chip) - 4 * w.hits))};
  };
  if (!names.length || !gws.length) return null;
  const none = {}; const base = run(none); yield 0;
  // ganho isolado de cada chip em cada jornada
  const solo = {}; for (const c of names) solo[c] = {};
  for (const w of base.L.weeks) if (w.gw >= g0) {
    solo.bboost && (solo.bboost[w.gw] = w.bs); solo['3xc'] && (solo['3xc'][w.gw] = w.capPts);
    if (solo.freehit) {
      const C = base.L.C, b = bestSquad(C, w.ids, w.bank + sum(w.ids.map(i => C.P[i].c)) - 5, i => C.P[i].c, w.k, w.k + 1, 2500);
      solo.freehit[w.gw] = val(C, b.ids, w.k) - val(C, w.ids, w.k);
    }
    if (w.gw % 5 === 0) yield 0;
  }
  const rank = c => gws.slice().sort((a, b) => solo[c][b] - solo[c][a]);
  // pontos de partida: chips nas melhores jornadas isoladas, ou Bench Boost numa jornada dupla com Wildcard logo antes
  const dbl = gws.filter(g => pr.fixtures.filter(f => f.gw === g).length > 10), starts = [null, ...dbl].map(D => {
    const cur = {}, used = g => Object.values(cur).includes(g);
    for (const c of names) if (pin[c]) cur[c] = pin[c];
    if (D && names.includes('bboost') && !cur.bboost && !used(D)) cur.bboost = D;
    for (const c of ['freehit', D ? '3xc' : 'bboost', D ? 'bboost' : '3xc']) if (names.includes(c) && !cur[c]) cur[c] = rank(c).find(g => !used(g));
    if (names.includes('wildcard') && !cur.wildcard) { const t = cur.bboost || 30; cur.wildcard = gws.filter(g => g < t && !used(g)).pop() || gws.find(g => !used(g)); }
    return cur;
  });
  let best = null; for (const s of starts) { const q = run(s); if (!best || q.tot > best.tot) best = q; yield .08; }
  const free = names.filter(c => !pin[c]), order = ['wildcard', 'bboost', 'freehit', '3xc'].filter(c => free.includes(c));
  for (let r = 0, n = 0; r < 2; r++) {
    const was = best;
    for (const c of order) {
      const b = best.s, nb = b.bboost || 30;
      const cand = c === 'wildcard' ? (r ? [b[c] - 1, b[c] + 1] : [g0, g0 + 3, g0 + 6, g0 + 9, nb - 1, nb - 2, nb - 3, nb + 2]) : r ? [b[c] - 1, b[c] + 1] : rank(c).slice(0, 3);
      for (const g of new Set(cand)) {
        if (!gws.includes(g) || g === b[c]) continue;
        const s = {...b}, o = Object.keys(s).find(x => s[x] === g); if (o) { if (pin[o]) continue; s[o] = b[c]; } // jornada ocupada: troca os dois chips
        s[c] = g; const q = run(s); if (q.tot > best.tot) best = q; yield Math.min(.9, .1 + ++n * .032);
      }
    }
    if (best === was) break;
  }
  const chips = []; // quanto vale cada chip dentro do plano, e o que se perde noutras jornadas
  for (const c of names) {
    const s = {...best.s}; delete s[c]; const w = best.L.weeks.find(w => w.gw === best.s[c]), alt = {};
    for (const q of Object.values(log)) if (q.s[c] && q.s[c] !== best.s[c]) alt[q.s[c]] = Math.max(alt[q.s[c]] ?? -99, q.tot - best.tot);
    chips.push({c, gw: best.s[c], gain: best.tot - run(s).tot, cap: w.cap, xi: w.xi, bench: w.bench, tr: w.tr, alt: Object.entries(alt).map(([g, v]) => [+g, v]).sort((a, b) => b[1] - a[1]).slice(0, 3)}); yield .95;
  }
  return {chips: chips.sort((a, b) => a.gw - b.gw), gain: best.tot - base.tot, tested: Object.keys(log).length, weeks: best.L.weeks.map(w => ({gw: w.gw, pts: w.pts, chip: w.chip, n: w.tr.length, cap: w.cap})),
    cnt: Object.fromEntries(gws.map(g => [g, d.teams.map(t => [t.id, pr.fixtures.filter(f => f.gw === g && (f.h === t.id || f.a === t.id)).length]).filter(x => x[1] !== 1)]).filter(x => x[1].length))};
}

/* Teste retrospetivo: prevê cada jornada só com dados anteriores (sem odds) e compara com o resultado */
function backtest(d, n) {
  const last = d.next - 1, M = [], Y = [], A = [], F = [];
  const done = Math.max(...d.events.filter(e => e.done && e.id <= last).map(e => e.id), 0);
  for (let g = Math.max(6, done - (n || 9) + 1); g <= done; g++) {
    const pr = project(d, {from: g, horizon: 1, asOf: g, noOdds: true});
    for (const p of d.players) {
      const r = p.h.find(h => h[0] === g), past = p.h.filter(h => h[0] < g);
      if (!r || sum(past.slice(-4).map(h => h[H.min])) < 90) continue;
      M.push(pr.X[p.id].gw[g] || 0); Y.push(r[H.pts]); A.push(sum(past.map(h => h[H.pts])) / past.length); F.push(sum(past.slice(-4).map(h => h[H.pts])) / Math.min(4, past.length));
    }
  }
  const mean = a => sum(a) / a.length, st = a => {
    const x = mean(a), y = mean(Y); let s = 0, u = 0, v = 0, e = 0;
    a.forEach((q, i) => { s += (q - x) * (Y[i] - y); u += (q - x) ** 2; v += (Y[i] - y) ** 2; e += Math.abs(q - Y[i]); });
    return {mean: x, mae: e / a.length, rmse: Math.sqrt(mean(a.map((q, i) => (q - Y[i]) ** 2))), corr: s / Math.sqrt(u * v)};
  };
  const o = M.map((m, i) => [m, Y[i]]).sort((a, b) => a[0] - b[0]), dec = [], z = Math.ceil(o.length / 8);
  for (let i = 0; i < o.length; i += z) { const c = o.slice(i, i + z); dec.push([mean(c.map(x => x[0])), mean(c.map(x => x[1]))]); }
  return {n: Y.length, from: Math.max(6, done - (n || 9) + 1), to: done, real: mean(Y), model: st(M), avg: st(A), form: st(F), dec};
}

const api = {cupDefault, applyCups, chipPlan, backtest, project, plan, ctxOf, lineup, val, bestSquad, solveOdds, scoreProbs, devig, sell, H, sum, avail};
if (typeof module !== 'undefined') module.exports = api; else root.FPLEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
