/* Patch para aplicar dentro de playerModel no engine.js, logo após o loop "for (const p of d.players)" */
const byTeam = {};
for (const p of d.players) (byTeam[p.t] = byTeam[p.t] || []).push(p);

for (const t in byTeam) {
  const squad = byTeam[t];
  // 1. Guarda-redes: soma de pS tende para 1.0
  const gks = squad.filter(p => p.p === 1 && p.st !== 'u');
  const gkSum = sum(gks.map(p => R[p.id].pS));
  if (gkSum > 0) for (const p of gks) {
    const r = R[p.id];
    r.pS = clamp(r.pS / gkSum, 0, 0.99);
    r.pB = Math.min(r.pB, 1 - r.pS);
  }

  // 2. Jogadores de campo: soma de pS tende para 10.0
  const out = squad.filter(p => p.p > 1 && p.st !== 'u');
  const outSum = sum(out.map(p => R[p.id].pS));
  if (outSum > 0) {
    const target = 10.0;
    const scale = target / outSum;
    for (const p of out) {
      const r = R[p.id];
      const pS_new = clamp(r.pS * scale, 0.01, 0.98);
      r.pS = 0.75 * pS_new + 0.25 * r.pS; // 75% normalizado, 25% bruto
      r.pB = Math.min(r.pB, 1 - r.pS);
    }
  }
}
