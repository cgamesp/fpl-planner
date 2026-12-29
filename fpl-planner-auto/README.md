# FPL Planner — Automação (GitHub Actions + GitHub Pages)

## Como ativar em 3 passos:
1. Copia estes ficheiros para a raiz do teu repositório GitHub `fpl-planner` (junto ao `index.html`, `engine.js` e `fpl_data.py`).
2. Cola o bloco de `engine_patch_starter.js` dentro da função `playerModel` no `engine.js` (logo antes de `return R;`).
3. Em **Settings → Pages**, escolhe a branch `main` e `/ (root)`. Em **Settings → Secrets and variables → Actions**, adiciona `ODDS_API_KEY` (opcional).

Todas as sextas-feiras às 08:00 UTC o workflow `.github/workflows/fpl_auto.yml` corre o `auto_run.py`, atualiza `data/bundle.json`, grava um snapshot em `data/snapshots/` e gera o relatório semanal em `reports/gwXX.md`.
