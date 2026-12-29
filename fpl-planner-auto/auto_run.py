import datetime as dt, json, os, subprocess, sys
import fpl_data

HERE = os.path.dirname(os.path.abspath(__file__))
EID = int(sys.argv[1]) if len(sys.argv) > 1 else 83048
ODDS_KEY = os.environ.get('ODDS_API_KEY')

def save_snapshot(d):
    snap_dir = os.path.join(HERE, 'data', 'snapshots')
    os.makedirs(snap_dir, exist_ok=True)
    ts = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d_%H%M')
    path = os.path.join(snap_dir, f"gw{d['next']}_{ts}.json")
    slim = {
        'gen': d['gen'],
        'next': d['next'],
        'players': [
            {'id': p['id'], 't': p['t'], 'p': p['p'], 'st': p['st'], 'ch': p['ch'], 'nw': p['nw']}
            for p in d['players']
        ],
        'odds_presence': {
            f"{o['h']}_{o['a']}": {
                'ag': list((o.get('ag') or {}).keys()),
                'as': list((o.get('as') or {}).keys()),
                'sh': o.get('sh_cnt', {})
            }
            for o in d.get('odds', [])
        }
    }
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(slim, f, ensure_ascii=False, separators=(',', ':'))
    return path

def generate_report():
    node_code = r"""
const E = require('./engine.js');
const D = require('./data/bundle.json');
const d = E.applyCups(D, E.cupDefault(D));
const pr = E.project(d, {horizon: 6});
const pl = E.plan(d, pr, {chips: {}});
const P = Object.fromEntries(D.players.map(p => [p.id, p]));
const T = Object.fromEntries(D.teams.map(t => [t.id, t.s]));
const w = pl.weeks[0];

const fmt = id => `${P[id].n} (${T[P[id].t]})`;
let out = `# Relatório FPL — Jornada ${D.next}\n`;
out += `Gerado em: ${D.gen} | Banco: £${(w.bank/10).toFixed(1)}m | FT antes: ${w.ftBefore} | Hits: ${w.hits}\n\n`;
out += `## Transferências recomendadas (${w.tr.length})\n`;
if (!w.tr.length) out += `- Manter equipa (Roll transfer)\n`;
for (const [o, i] of w.tr) out += `- SAI: **${fmt(o)}** -> ENTRA: **${fmt(i)}**\n`;
out += `\n## Onze Inicial (xP total c/ Cap: ${w.pts.toFixed(2)})\n`;
out += `- **Capitão:** ${fmt(w.cap)} (${w.capPts.toFixed(2)} xP)\n`;
out += `- **Vice:** ${fmt(w.vc)}\n`;
out += `- **XI:** ${w.xi.map(i => `${P[i].n} (${(pr.X[i].gw[D.next]||0).toFixed(2)})`).join(', ')}\n`;
out += `- **Banco:** ${w.bench.map(i => `${P[i].n} (${(pr.X[i].gw[D.next]||0).toFixed(2)})`).join(', ')}\n\n`;

out += `## Alertas de Titularidade na tua equipa\n`;
const alerts = w.xi.concat(w.bench).filter(i => {
  const det = (pr.X[i].det[D.next] || [])[0];
  return P[i].st !== 'a' || (det && det.pS < 0.70);
});
if (!alerts.length) out += `- Sem alertas relevantes.\n`;
for (const i of alerts) {
  const det = (pr.X[i].det[D.next] || [])[0];
  out += `- **${fmt(i)}**: estado=${P[i].st}, pS=${det ? (det.pS*100).toFixed(0)+'%' : 'n/d'} ${P[i].nw ? '— '+P[i].nw : ''}\n`;
}
console.log(out);
"""
    res = subprocess.run(['node', '-e', node_code], cwd=HERE, capture_output=True, text=True, check=True)
    rep_dir = os.path.join(HERE, 'reports')
    os.makedirs(rep_dir, exist_ok=True)
    gw = json.load(open(os.path.join(HERE, 'data', 'bundle.json'), encoding='utf-8'))['next']
    rep_path = os.path.join(rep_dir, f"gw{gw}.md")
    with open(rep_path, 'w', encoding='utf-8') as f:
        f.write(res.stdout)
    return rep_path, res.stdout

if __name__ == '__main__':
    d = fpl_data.bundle(EID, ODDS_KEY)
    os.makedirs(os.path.join(HERE, 'data'), exist_ok=True)
    with open(os.path.join(HERE, 'data', 'bundle.json'), 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, separators=(',', ':'))
    snap = save_snapshot(d)
    rep_path, text = generate_report()
    print(f"Snapshot: {snap}\nRelatório: {rep_path}\n\n{text}")
