# Planeador da Fantasy Premier League: contexto do projeto

Lê este ficheiro primeiro. Responde em português europeu.

## Objetivo
Aplicação que conhece as regras da FPL, junta odds das casas de apostas, estima os pontos de cada jogador nas próximas jornadas e, a partir da equipa atual (ID FPL **83048**), planeia transferências, capitão, onze e chips até à jornada 38.

O que o utilizador pediu:
- As odds de jogador (marcar, assistir) são a principal fonte da previsão.
- Ao abrir um jogador vê-se porque se esperam aqueles pontos: probabilidade de marcar, assistir, não sofrer golos, etc.
- O plano inclui sempre os chips.
- Na véspera de cada prazo, dados atualizados e sugestões de equipa e transferências.
- Em aberto: estimar melhor a probabilidade de ser titular com a ajuda das odds.

## Ficheiros
| Ficheiro | Função |
|---|---|
| `index.html` | A página inteira (HTML, CSS e JS). Separadores Plano, Chips, Jogadores, Jogos e odds, Como funciona. Carrega `engine.js` e `data/bundle.json`. |
| `engine.js` | O motor, sem dependências. Corre no browser (`window.FPLEngine`) e em Node (`require`). |
| `fpl_data.py` | Recolhe API da FPL e odds e escreve `data/bundle.json`. Só biblioteca padrão do Python. |
| `server.py` | Servidor local com o botão "Atualizar dados agora" (`/api/ping`, `/api/refresh`). |
| `data/bundle.json` | Todos os dados (cerca de 590 KB). Não o leias inteiro: o formato está abaixo. |
| `data/oddschecker_raw.txt`, `data/oddschecker_assist.txt` | Odds lidas à mão no Oddschecker, jornadas 18 e 19. |
| `dev/oddschecker.js` | Lê marcadores e assistências de uma página de jogo do Oddschecker (colar na consola do browser). |
| `dev/odds_novas.py` | Junta a saída desse script aos dois ficheiros de odds. |

## Correr
```
python3 server.py 83048        # abre http://localhost:8026
python3 fpl_data.py 83048      # só atualiza data/bundle.json
```
`index.html` precisa de um servidor: aberto diretamente do disco, o browser bloqueia a leitura dos dados. Os dados incluídos são de 29/12/2026, 12:32 (UTC). Num chat sem acesso à internet, usa-os e avisa que podem estar desatualizados.

Ver as previsões e o plano em Node:
```js
const E = require('./engine.js'), D = require('./data/bundle.json');
const d = E.applyCups(D, E.cupDefault(D));
const pr = E.project(d, {horizon: 6});
const pl = E.plan(d, pr, {chips: {}});
console.log(pl.weeks[0]);             // tr = transferências [sai, entra], xi, bench, cap, pts
console.log(pr.X[411].det[D.next]);   // detalhe de um jogador (id), jogo a jogo
```

## Como funciona o modelo
1. **Jogo.** As odds de 1X2, mais/menos golos e ambas marcam perdem a margem e são convertidas em golos esperados por equipa (Poisson com correção Dixon-Coles). Os jogos sem odds usam a força das equipas (xG da época e odds conhecidas).
2. **Jogador.** Cada odd de marcador ou assistência perde a margem para que a soma da equipa bata certo com os golos esperados. Pesos: 85% odds nos golos e 80% nas assistências; o resto são estatísticas da época. Sem odds para o jogo, usam-se quotas da época corrigidas pelas odds já vistas.
3. **Minutos.** `pS` (titular), `pB` (suplente utilizado), `mS` e `mB` (minutos) vêm das últimas 12 jornadas, com mais peso nas recentes, e são multiplicados pela disponibilidade indicada pela FPL (`avail`).
4. **Pontos.** Minutos, golos, assistências, baliza a zeros, golos sofridos, defesas, ações defensivas, bónus e cartões.
5. **Plano.** Pesquisa em feixe (`plan`) para transferências; arrefecimento simulado (`bestSquad`) para Wildcard e Free Hit; `chipPlan` testa calendários de chips.

Regras no código: 15 jogadores, 3 por clube no máximo, até 5 transferências grátis guardadas, −4 por transferência extra, preço de venda com metade da valorização, chips renovados na jornada 20.

## Formato de `data/bundle.json`
- `next`: próxima jornada. `gen`: hora dos dados (UTC). `events`: prazos. `teams`: `id, n, s`. `cups`: hipótese das taças. `oddslog`: estado das fontes.
- `fixtures`: `id, gw, h, a, ko, hs, as_, fin` (casa, fora, início, golos, terminado).
- `players`: `id, n, fn, t` (equipa)`, p` (1 GR, 2 DEF, 3 MED, 4 AVA)`, c` (preço ×10)`, dc` (variação do preço)`, st, ch, nw` (estado, % de jogar, notícia)`, sel, ep, pts, pen, h`.
- `players[].h`: uma linha por jornada: `[jornada, n.º de jogos, minutos, golos, assistências, balizas a zero, golos sofridos, defesas, bónus, amarelos, vermelhos, xG, xA, ações defensivas, pontos, titularidades]`. Índices na constante `H` de `engine.js`.
- `odds`: `h, a, src, ts, x` (1X2)`, ou` (mais/menos golos)`, bt` (ambas marcam)`, ag` (marcar) e `as` (assistir), por id de jogador.
- `entry`: equipa atual: `squad` (`id`, `buy`)`, bank` (×10)`, ft, chips1, chips2, hist`. É a do último prazo.
- `cplan`: plano de chips já calculado. Se os dados mudarem, a página recalcula-o em cerca de 20 segundos.

## O que já se aprendeu
- **A titularidade é a parte mais fraca do modelo.** Antes de vender alguém por causa dela, confirmar notícias e minutos recentes.
- A aposta em marcador é devolvida se o jogador não entrar em campo, por isso a probabilidade de jogar aplica-se à parte.
- Nas odds da jornada 18, os suplentes tinham preços de titular (1,26 vezes o ritmo da época, contra 1,22 nos titulares; só 9 suplentes na amostra). Logo, a odd de marcador, sozinha, diz pouco sobre quem é titular. A outra leitura existe como opção (`oddsPlay`).
- Teste retrospetivo sem odds (jornadas 8 a 16): raiz do erro quadrático médio de 2,91 pontos, contra 3,02 da média da época e 3,13 da forma. As odds não foram testadas retrospetivamente, por falta de odds antigas.
- Plano de chips a 29/12/2026: Triple Captain na 32, Free Hit na 33, Wildcard na 35, Bench Boost na 36. Assenta em hipóteses sobre as taças (`CUPS` em `fpl_data.py`); rever quando se conhecerem os finalistas e semifinalistas.
- Uma jornada fechada tem cache própria (`_final`), para não reutilizar dados tirados a meio dos jogos.

## Ideia em curso: titularidade a partir das odds
Hipótese, ainda não testada: algumas casas anulam as apostas em remates se o jogador não for titular, por isso esses mercados (e talvez desarmes e faltas) podem ser abertos sobretudo para quem elas esperam no onze.
1. Antes dos jogos, guardar que jogadores aparecem nesses mercados e em quantas casas.
2. Comparar com os onzes reais e com `pS`, ao longo de várias jornadas.
3. Só se melhorar, juntar a `pS`, com a soma da equipa perto de 11 titulares e as lesões da FPL sempre aplicadas.
Fonte complementar: onzes prováveis publicados antes de cada jornada (por exemplo fpledits.com e starting11.com).

## Limites
- football-data.co.uk só tem 1X2 e mais/menos 2,5 golos dos próximos jogos. As odds de jogador vêm do Oddschecker (à mão) ou de the-odds-api.com, com chave própria na página ou em `ODDS_API_KEY`.
- Não inventes odds, lesões nem onzes. Se faltar um dado, diz.
- Este pacote não inclui a atualização automática na véspera do prazo: é preciso voltar a montá-la.
