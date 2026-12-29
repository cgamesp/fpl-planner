"""Junta odds de jogador novas aos ficheiros em data/. Uso: python3 dev/odds_novas.py novas.txt
Cada linha: jogo A Nome:odd|Nome:odd ## Nome:odd|...   (marcadores, depois assistências).
Um jogo que ainda não esteja em oddschecker_raw.txt precisa primeiro da linha com 1X2, golos e ambas marcam."""
import os, re, sys
H = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
new = {}
for l in open(sys.argv[1], encoding='utf-8'):
    if ' ## ' in l:
        m, r = re.split(r' A\d* ', l.strip(), maxsplit=1)
        a, b = r.split(' ## ')
        new[m] = [dict(z.rsplit(':', 1) for z in re.sub(r'^P\d+ ', '', q).split('|') if ':' in z) for q in (a, b)]
for fn, k in (('oddschecker_raw.txt', 0), ('oddschecker_assist.txt', 1)):
    p, out, seen = os.path.join(H, fn), [], set()
    for l in open(p, encoding='utf-8'):
        f = l.rstrip('\n').split(';')
        if f[0] in new:
            seen.add(f[0])
            old = dict(z.rsplit(':', 1) for z in f[-1].split('|') if ':' in z)
            old.update(new[f[0]][k])
            l = ';'.join(f[:-1] + ['|'.join(f'{a}:{b}' for a, b in old.items())]) + '\n'
        out.append(l)
    if k:
        out += [m + ';' + '|'.join(f'{a}:{b}' for a, b in new[m][1].items()) + '\n' for m in new if m not in seen]
    open(p, 'w', encoding='utf-8').writelines(out)
    print(fn, 'atualizados', sorted(seen), 'em falta', sorted(set(new) - seen))
