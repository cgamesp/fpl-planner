"""Recolha de dados: API oficial da FPL + odds. Só usa a biblioteca padrão do Python."""
import csv, datetime as dt, io, json, os, re, subprocess, time, unicodedata, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
FPL = 'https://fantasy.premierleague.com/api/'
UA = {'User-Agent': 'Mozilla/5.0 (fpl-planner)'}
OFFLINE = os.environ.get('FPL_OFFLINE') == '1'

ALIAS = {  # nome (normalizado) usado pelas casas de apostas -> abreviatura FPL
 'arsenal':'ARS','aston villa':'AVL','bournemouth':'BOU','afc bournemouth':'BOU','brentford':'BRE','brighton':'BHA',
 'brighton and hove albion':'BHA','chelsea':'CHE','coventry':'COV','coventry city':'COV','crystal palace':'CRY','everton':'EVE',
 'fulham':'FUL','hull':'HUL','hull city':'HUL','ipswich':'IPS','ipswich town':'IPS','leeds':'LEE','leeds united':'LEE',
 'liverpool':'LIV','man city':'MCI','manchester city':'MCI','man utd':'MUN','man united':'MUN','manchester united':'MUN',
 'newcastle':'NEW','newcastle united':'NEW',"nott'm forest":'NFO','nottingham forest':'NFO','nott m forest':'NFO',
 'tottenham':'TOT','tottenham hotspur':'TOT','sunderland':'SUN'}


def norm(s):
    s = s.replace('ø', 'o').replace('Ø', 'O').replace('ß', 'ss').replace('ł', 'l').replace('đ', 'd').replace('æ', 'ae').replace('ı', 'i')
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'\s+', ' ', re.sub(r"[^a-z ]", ' ', s.replace("'", ''))).strip()


def get(url, ttl=600, raw=False, tag=''):
    """GET com cache em disco (para não sobrecarregar os sites e poder trabalhar offline)."""
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, re.sub(r'\W+', '_', re.sub(r'apiKey=\w+', '', url.replace(FPL, 'fpl_'))) + tag + '.txt')
    if os.path.exists(f) and (OFFLINE or time.time() - os.path.getmtime(f) < ttl):
        t = open(f, encoding='utf-8').read()
    elif OFFLINE:
        raise OSError('sem cache para ' + f)
    else:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                t = r.read().decode('utf-8-sig', 'replace')
        except urllib.error.URLError as ex:
            if 'CERTIFICATE' not in str(ex):
                raise
            # alguns Pythons no Mac vêm sem certificados: usa o curl do sistema, que os verifica
            t = subprocess.run(['curl', '-sSfL', '-m', '30', '-A', UA['User-Agent'], url], check=True, capture_output=True).stdout.decode('utf-8-sig', 'replace')
        with open(f, 'w', encoding='utf-8') as fh:
            fh.write(t)
    return t if raw else json.loads(t)


# ---------- FPL ----------
def fpl_core():
    b = get(FPL + 'bootstrap-static/')
    b['events'].sort(key=lambda e: e['id'])
    fx = get(FPL + 'fixtures/')
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    nxt = next((e['id'] for e in b['events'] if e['deadline_time'] > now), 38)
    started = [e['id'] for e in b['events'] if e['id'] < nxt]
    settled = {e['id'] for e in b['events'] if e['data_checked']}
    with ThreadPoolExecutor(6) as ex:
        live = dict(zip(started, ex.map(
            # a cópia de uma jornada fechada tem nome próprio, para nunca reutilizar uma tirada a meio da jornada
            lambda g: get(f'{FPL}event/{g}/live/', 30 * 86400, tag='_final') if g in settled else get(f'{FPL}event/{g}/live/', 300), started)))
    played = {}  # (equipa, jornada) -> nº de jogos já terminados
    for f in fx:
        if f['event'] and (f.get('finished_provisional') or f['finished']):
            for t in (f['team_h'], f['team_a']):
                played[t, f['event']] = played.get((t, f['event']), 0) + 1
    hist = {}
    K = ('minutes', 'goals_scored', 'assists', 'clean_sheets', 'goals_conceded', 'saves', 'bonus', 'yellow_cards',
         'red_cards', 'expected_goals', 'expected_assists', 'defensive_contribution', 'total_points', 'starts')
    teams_of = {e['id']: e['team'] for e in b['elements']}
    for g, L in live.items():
        for e in L['elements']:
            t = teams_of.get(e['id'])
            n = played.get((t, g), 0)
            if not n and not e['stats']['minutes']:
                continue
            hist.setdefault(e['id'], []).append([g, max(n, 1)] + [round(float(e['stats'].get(k) or 0), 2) for k in K])
    P = []
    for e in b['elements']:
        if e['element_type'] > 4:
            continue
        P.append(dict(id=e['id'], n=e['web_name'], fn=e['first_name'] + ' ' + e['second_name'], t=e['team'], p=e['element_type'],
                      c=e['now_cost'], dc=e['cost_change_start'], st=e['status'], ch=e['chance_of_playing_next_round'],
                      nw=e['news'], sel=float(e['selected_by_percent']), ep=float(e['ep_next'] or 0), pts=e['total_points'],
                      pen=e['penalties_order'], h=hist.get(e['id'], [])))
    return dict(
        next=nxt,
        events=[dict(id=e['id'], dl=e['deadline_time'], done=e['data_checked']) for e in b['events']],
        teams=[dict(id=t['id'], n=t['name'], s=t['short_name']) for t in b['teams']],
        fixtures=[dict(id=f['id'], gw=f['event'], h=f['team_h'], a=f['team_a'], ko=f['kickoff_time'],
                       hs=f['team_h_score'], as_=f['team_a_score'], fin=bool(f['finished'] or f.get('finished_provisional'))) for f in fx],
        players=P)


def fpl_entry(eid, core):
    """Equipa atual, banco, preço de compra, transferências grátis e chips ainda disponíveis."""
    e = get(f'{FPL}entry/{eid}/')
    h = get(f'{FPL}entry/{eid}/history/')
    tr = sorted(get(f'{FPL}entry/{eid}/transfers/'), key=lambda x: x['time'])
    chips = {c['event']: c['name'] for c in h['chips']}
    P = {p['id']: p for p in core['players']}
    last = max((g['event'] for g in h['current']), default=1)
    src = last - 1 if chips.get(last) == 'freehit' else last  # o Free Hit reverte a equipa
    ids = [x['element'] for x in get(f'{FPL}entry/{eid}/event/{src}/picks/')['picks']]
    bank = next(g['bank'] for g in h['current'] if g['event'] == src)
    buy = {}
    for t in tr:
        if chips.get(t['event']) == 'freehit':
            continue
        buy[t['element_in']] = t['element_in_cost']
        if t['event'] > last:  # transferências já feitas para a próxima jornada
            ids = [t['element_in'] if i == t['element_out'] else i for i in ids]
            bank += t['element_out_cost'] - t['element_in_cost']
    ft, hist = 1, {g['event']: g for g in h['current']}
    first = min(hist, default=1)
    for g in range(first + 1, last + 1):  # saldo de transferências grátis (máx. 5)
        used = hist[g]['event_transfers'] if g in hist else 0
        ft = ft if chips.get(g) in ('wildcard', 'freehit') else min(5, max(0, ft - used) + 1)
    ft = max(0, ft - sum(t['event'] > last for t in tr))
    half = 1 if core['next'] <= 19 else 2
    used = {c['name'] for c in h['chips'] if (c['event'] <= 19) == (half == 1)}
    names = ('wildcard', 'freehit', 'bboost', '3xc')
    return dict(id=int(eid), name=e['name'], pts=e['summary_overall_points'], rank=e['summary_overall_rank'],
                squad=[dict(id=i, buy=buy.get(i, P[i]['c'] - P[i]['dc'])) for i in ids], bank=bank, ft=ft,
                chips1=[] if half == 2 else [c for c in names if c not in used],
                chips2=list(names) if half == 1 else [c for c in names if c not in used],
                hist=[[g['event'], g['points'] - g['event_transfers_cost'], g['overall_rank']] for g in h['current']])


# ---------- Odds ----------
# nomes que as casas escrevem de outra forma
NICK = {'yegor yarmolyuk': 'yehor yarmoliuk', 'issahaku fatawu': 'abdul fatawu', 'konstantinos tsimikas': 'kostas tsimikas'}


def match_player(name, team_ids, players):
    a = NICK.get(norm(name), norm(name)).split()
    best, bs = None, 0
    for p in players:
        if p['t'] not in team_ids:
            continue
        b = set(norm(p['fn']).split()) | set(norm(p['n']).split())
        c = {''.join(sorted(b))} | {x + y for x in b for y in b}
        hit = [x for x in a if x in b or x in c and len(x) > 5]
        s = sum(len(x) for x in hit) / max(1, sum(len(x) for x in a))
        if norm(p['n']).replace(' ', '') in (a[-1], ''.join(a[-2:]), ''.join(a)):
            s += .5 if not hit or len(hit) < len(a) else .2
        # só o apelido coincide e o nome próprio é outro: é outro jogador (ex.: irmãos)
        if len(a) > 1 and hit == [a[-1]] and not any(x[:3] == y[:3] for x in a[:-1] for y in b):
            continue
        if s > bs:
            best, bs = p, s
    return best['id'] if best and bs >= .55 else None


def odds_oddschecker(core):
    """Instantâneo lido no Oddschecker (data/oddschecker_raw.txt)."""
    f = os.path.join(HERE, 'data', 'oddschecker_raw.txt')
    out, miss, ts = [], [], ''
    if not os.path.exists(f):
        return out, miss
    S = {t['s']: t['id'] for t in core['teams']}
    for ln in open(f, encoding='utf-8'):
        if ln.startswith('#'):
            m = re.search(r'\d{4}-\d\d-\d\dT[\d:]+Z', ln)
            ts = m.group(0) if m else ''
            continue
        if ln.count(';') != 4:
            continue
        m, x, ou, bt, ag = ln.strip().split(';')
        h, a = (S[ALIAS[norm(k.replace('-', ' '))]] for k in m.split('-v-'))
        ou = [float(v) for v in ou.split()]
        r = dict(h=h, a=a, src='Oddschecker', ts=ts, x=[float(v) for v in x.split()],
                 ou={'1.5': ou[:2], '2.5': ou[2:4], '3.5': ou[4:6]}, bt=[float(v) for v in bt.split()], ag={})
        for q in ag.split('|'):
            n, o = q.rsplit(':', 1)
            i = match_player(n, (h, a), core['players'])
            if i is None:
                miss.append(m + ': ' + n)
            else:
                r['ag'].setdefault(str(i), float(o))
        out.append(r)
    g = os.path.join(HERE, 'data', 'oddschecker_assist.txt')
    by = {(r['h'], r['a']): r for r in out}
    for ln in open(g, encoding='utf-8') if os.path.exists(g) else []:
        if ln.startswith('#') or ';' not in ln:
            continue
        m, q = ln.strip().split(';')
        r = by.get(tuple(S[ALIAS[norm(k.replace('-', ' '))]] for k in m.split('-v-')))
        for z in q.split('|') if r else []:
            n, o = z.rsplit(':', 1)
            i = match_player(n, (r['h'], r['a']), core['players'])
            if i is None:
                miss.append(m + ': ' + n + ' (assist.)')
            else:
                r.setdefault('as', {}).setdefault(str(i), float(o))
    return out, miss


def odds_football_data(core):
    """football-data.co.uk: odds médias dos próximos jogos, grátis e sem chave."""
    S = {t['s']: t['id'] for t in core['teams']}
    out = []
    for r in csv.DictReader(io.StringIO(get('https://football-data.co.uk/fixtures.csv', 3600, raw=True))):
        if r.get('Div') != 'E0':
            continue
        try:
            h, a = S[ALIAS[r['HomeTeam'].lower().strip()]], S[ALIAS[r['AwayTeam'].lower().strip()]]
            q = lambda *ks: next(float(r[k]) for k in ks if r.get(k))
            o = dict(h=h, a=a, src='football-data.co.uk', ts=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
                     x=[q('AvgH', 'B365H'), q('AvgD', 'B365D'), q('AvgA', 'B365A')], ou={}, ag={})
            if r.get('Avg>2.5') and r.get('Avg<2.5'):
                o['ou']['2.5'] = [float(r['Avg>2.5']), float(r['Avg<2.5'])]
            out.append(o)
        except (KeyError, StopIteration, ValueError):
            continue
    return out


def odds_api(core, key, scorers=True):
    """the-odds-api.com (precisa de chave gratuita): resultado, golos e marcadores."""
    S = {t['s']: t['id'] for t in core['teams']}
    base = 'https://api.the-odds-api.com/v4/sports/soccer_epl/'
    out, now = [], dt.datetime.now(dt.timezone.utc)
    med = lambda v: sorted(v)[len(v) // 2]
    for ev in get(f'{base}odds?regions=uk&markets=h2h,totals&oddsFormat=decimal&apiKey={key}', 3 * 3600):
        try:
            h, a = S[ALIAS[norm(ev['home_team'])]], S[ALIAS[norm(ev['away_team'])]]
        except KeyError:
            continue
        X, O = {}, {}
        for bk in ev['bookmakers']:
            for m in bk['markets']:
                for o in m['outcomes']:
                    if m['key'] == 'h2h':
                        X.setdefault(o['name'], []).append(o['price'])
                    elif m['key'] == 'totals' and o['point'] % 1 == .5:
                        O.setdefault(str(o['point']), {}).setdefault(o['name'], []).append(o['price'])
        if len(X) < 3:
            continue
        r = dict(h=h, a=a, src='The Odds API', ts=now.strftime('%Y-%m-%dT%H:%MZ'),
                 x=[med(X[ev['home_team']]), med(X['Draw']), med(X[ev['away_team']])],
                 ou={k: [med(v['Over']), med(v['Under'])] for k, v in O.items() if len(v) == 2}, ag={})
        ko = dt.datetime.fromisoformat(ev['commence_time'].replace('Z', '+00:00'))
        if scorers and ko - now < dt.timedelta(days=5):
            try:
                d = get(f"{base}events/{ev['id']}/odds?regions=us&markets=player_goal_scorer_anytime,player_assists&oddsFormat=decimal&apiKey={key}", 12 * 3600)
                A, B = {}, {}
                for bk in d['bookmakers']:
                    for m in bk['markets']:
                        for o in m['outcomes']:
                            if m['key'] == 'player_goal_scorer_anytime':
                                A.setdefault(o.get('description') or o['name'], []).append(o['price'])
                            elif o['name'] == 'Over' and o.get('point') == .5:
                                B.setdefault(o.get('description'), []).append(o['price'])
                r['as'] = {}
                for src, dst in ((A, r['ag']), (B, r['as'])):
                    for n, v in src.items():
                        i = match_player(n, (h, a), core['players'])
                        if i:
                            dst[str(i)] = med(v)
            except Exception as ex:
                print('marcadores indisponíveis:', type(ex).__name__)
        out.append(r)
    return out


# Taças de 2026/27: jornada que coincide com a final da Taça da Liga (21 mar) e com as meias-finais da FA Cup (24 abr),
# e jornada onde se espera que os jogos adiados sejam repostos (previsão, não confirmada). Meias-finais: City-Everton e Liverpool-Palace.
CUPS = {'cc': {'gw': 30, 'to': 32, 'ties': [['MCI', 'EVE'], ['LIV', 'CRY']]}, 'fa': {'gw': 33, 'to': 36}}


def bundle(eid, key=None):
    core = fpl_core()
    log = []
    fx = {(f['h'], f['a']): f for f in core['fixtures']}
    merged = {}
    srcs = [('Oddschecker', lambda: odds_oddschecker(core)[0]), ('football-data.co.uk', lambda: odds_football_data(core))]
    if key:
        srcs.append(('The Odds API', lambda: odds_api(core, key)))
    for name, fn in srcs:
        try:
            n = 0
            for o in fn():
                f = fx.get((o['h'], o['a']))
                if not f or f['fin']:
                    continue
                k, old = (o['h'], o['a']), merged.get((o['h'], o['a']))
                n += 1
                # resultado mais recente ganha; mercados que a fonte nova não tem são mantidos
                if not old or o['ts'] >= old['ts']:
                    merged[k] = {**(old or {}), **o, 'ou': {**(old or {}).get('ou', {}), **o['ou']}, 'ag': o['ag'] or (old or {}).get('ag', {}), 'as': o.get('as') or (old or {}).get('as', {})}
            log.append(dict(src=name, ok=True, n=n))
        except Exception as ex:
            log.append(dict(src=name, ok=False, n=0, err=type(ex).__name__))
    S = {t['s']: t['id'] for t in core['teams']}
    core['cups'] = {k: {**v, **({'ties': [[S[t] for t in q if t in S] for q in v['ties']]} if 'ties' in v else {})} for k, v in CUPS.items()}
    core['odds'] = list(merged.values())
    core['oddslog'] = log
    core['entry'] = fpl_entry(eid, core) if eid else None
    core['gen'] = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    return core


if __name__ == '__main__':
    import sys
    d = bundle(sys.argv[1] if len(sys.argv) > 1 else 83048, os.environ.get('ODDS_API_KEY'))
    json.dump(d, open(os.path.join(HERE, 'data', 'bundle.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(d['players']), 'jogadores |', d['oddslog'], '|', {k: v for k, v in (d['entry'] or {}).items() if k != 'hist'})
    if os.path.exists(os.path.join(HERE, 'data', 'oddschecker_raw.txt')):
        print('sem correspondência:', odds_oddschecker(d)[1])
