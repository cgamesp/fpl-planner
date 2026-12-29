# Extensão para adicionar em odds_api() dentro de fpl_data.py
# Substitui o pedido de markets para incluir player_shots e player_shots_on_target e guarda a contagem de casas em r['sh_cnt']

def fetch_event_props(base, ev_id, key, get_fn, match_player_fn, h, a, players):
    d = get_fn(
        f"{base}events/{ev_id}/odds?regions=us&markets=player_goal_scorer_anytime,player_assists,player_shots,player_shots_on_target&oddsFormat=decimal&apiKey={key}",
        12 * 3600
    )
    A, B, SH = {}, {}, {}
    for bk in d.get('bookmakers', []):
        seen_sh = set()
        for m in bk.get('markets', []):
            for o in m.get('outcomes', []):
                name = o.get('description') or o.get('name')
                if m['key'] == 'player_goal_scorer_anytime':
                    A.setdefault(name, []).append(o['price'])
                elif m['key'] == 'player_assists' and o.get('name') == 'Over' and o.get('point') == 0.5:
                    B.setdefault(name, []).append(o['price'])
                elif m['key'] in ('player_shots', 'player_shots_on_target') and name:
                    if (bk.get('key'), name) not in seen_sh:
                        seen_sh.add((bk.get('key'), name))
                        SH[name] = SH.get(name, 0) + 1
    sh_cnt = {}
    for n, cnt in SH.items():
        i = match_player_fn(n, (h, a), players)
        if i:
            sh_cnt[str(i)] = max(sh_cnt.get(str(i), 0), cnt)
    return A, B, sh_cnt
