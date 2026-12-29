/* Corre na página de um jogo do Oddschecker, na consola do browser (ou por automação). Devolve marcadores (A) e assistências (P) com a melhor odd.
   Para vários jogos, guardar este texto em window.name e, em cada página, correr eval(window.name): sobrevive à navegação.
   Páginas: https://www.oddschecker.com/football/english/premier-league/<casa>-v-<fora> */
(async () => {
  const w = t => new Promise(r => setTimeout(r, t)), c = t => [...document.querySelectorAll('main button')].find(e => e.innerText.trim() === t);
  const D = o => { const [a, b] = o.split('/').map(Number); return /^E/.test(o) ? 2 : +((b ? a / b : a) + 1).toFixed(2); }, out = [];
  for (let i = 0; i < 20 && !c('Player Betting'); i++) await w(400);
  c('Player Betting').click(); await w(2000);
  for (const m of ['Anytime Goalscorer', 'Player Assists']) {
    const f = () => [...document.querySelectorAll('main section')].find(e => e.querySelector('h2') && e.querySelector('h2').innerText.trim() === m);
    const s = f(); if (!s) { out.push(m + ' MISSING'); continue; }
    s.scrollIntoView(); const b = s.querySelector('h2 button'); if (b.getAttribute('aria-expanded') !== 'true') b.click();
    for (let i = 0; i < 30 && !/Show|Compare/.test(f().innerText); i++) { f().scrollIntoView(); await w(300); }
    for (let i = 0; i < 6; i++) { const q = [...f().querySelectorAll('button')].find(e => /^Show (More|All)/i.test(e.innerText.trim())); if (!q) break; q.click(); await w(700); }
    const r = [...f().innerText.replace(/\n+/g, '~').matchAll(/([^~]+?)~(?:AI~)?(?:[\d.]+%|N\/A)~(\d+\/\d+|\d+|EVS|Evens)/g)].map(x => [x[1], D(x[2])])
      .filter(x => x[1] <= (m[0] === 'A' ? 13 : 11) && (m[0] === 'A' || /Over 0\.5/.test(x[0]))).map(x => x[0].replace(' Over 0.5', '') + ':' + x[1]);
    out.push(m[0] + r.length + ' ' + r.join('|'));
  }
  return location.pathname.split('/')[4] + ' ' + out.join(' ## ');
})()
