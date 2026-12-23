// E2E visual mobile: primeiro viewport do app em 360–430px, no navegador interno
// do Instagram (Android e iOS). Nada vazando, cortado ou sobreposto; texto de
// questões liberadas sempre verdadeiro.
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-visual-mobile.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const UAS = {
  'Instagram Android': devices['Pixel 7'].userAgent + ' Instagram 361.0.0.35.82 Android (34/14; 420dpi)',
  'Instagram iOS': devices['iPhone 13'].userAgent.replace(' Safari/604.1', '') + ' Instagram 361.0.0.35.82 (iPhone14,5; iOS 18_1; pt_BR)',
};
const LARGURAS = [360, 375, 390, 412, 430];
const ESTADOS = {
  novo: () => {},
  dois: () => localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 2, acertos: 1, xp: 12, answeredIds: QUESTOES.slice(0, 2).map((q) => q.id), conquistas: ['primeiro'] })),
  // navegador do Instagram = tráfego de anúncio: 3 sem cadastro (fora dele, 2)
  tres: () => localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 3, acertos: 2, xp: 18, answeredIds: QUESTOES.slice(0, 3).map((q) => q.id), conquistas: ['primeiro'] })),
  conta10: () => {
    localStorage.setItem('peq_usuario', JSON.stringify({ nome: 'Teste', email: 'teste@example.com' }));
    localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 10, acertos: 7, xp: 74, answeredIds: QUESTOES.slice(0, 10).map((q) => q.id), conquistas: CONQUISTAS.map((c) => c.id) }));
  },
  conta4: () => {
    localStorage.setItem('peq_usuario', JSON.stringify({ nome: 'Teste', email: 'teste@example.com' }));
    localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 4, acertos: 3, xp: 32, answeredIds: QUESTOES.slice(0, 4).map((q) => q.id) }));
  },
  gargalo: () => {
    const ids = QUESTOES.filter((q) => q.tema === 'Concordância verbal').slice(0, 3).map((q) => q.id);
    localStorage.setItem('peq_usuario', JSON.stringify({ nome: 'Teste', email: 'teste@example.com' }));
    localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 3, xp: 6, answeredIds: ids, erradas: ids }));
  },
  premium: () => {
    localStorage.setItem('peq_usuario', JSON.stringify({ nome: 'Teste', email: 'teste@example.com' }));
    localStorage.setItem('peq_plano', 'premium');
    localStorage.setItem('peq_estado', JSON.stringify({ respondidas: 30, acertos: 20, xp: 260, answeredIds: QUESTOES.slice(0, 30).map((q) => q.id), conquistas: CONQUISTAS.map((c) => c.id) }));
  },
};

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
async function abrir(ua, largura, estado) {
  const ctx = await browser.newContext({ userAgent: ua, viewport: { width: largura, height: Math.round(largura * 1.9) }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true, plano: estado === 'premium' ? 'premium' : 'gratis' } }));
  await page.goto(BASE + '/quiz.html');
  await page.evaluate((src) => { localStorage.setItem('peq_onboarding', '1'); (0, eval)('(' + src + ')')(); }, ESTADOS[estado].toString());
  await page.reload();
  await page.waitForTimeout(250);
  return { ctx, page, erros };
}
// Mede o primeiro viewport: vazamento lateral (fora de carrosséis), texto cortado,
// sobreposição na barra do topo e botão principal acima da barra inferior.
function medir() {
  const W = document.documentElement.clientWidth;
  const vis = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length; };
  const emCarrossel = (e) => { for (let a = e.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  const nome = (e) => e.id || (typeof e.className === 'string' && e.className) || e.tagName;
  const r = { scrollW: document.documentElement.scrollWidth, W, vaza: [], cortado: [], sobrepoe: [] };
  document.querySelectorAll('.topbar *, #view-inicio *').forEach((e) => {
    if (!vis(e) || emCarrossel(e)) return;
    const b = e.getBoundingClientRect();
    if (b.width && (b.right > W + 0.5 || b.left < -0.5)) r.vaza.push(nome(e));
    const s = getComputedStyle(e);
    if (!e.children.length && e.textContent.trim() && e.clientWidth > 1 /* texto só para leitor de tela (.sr) não é corte */ && (s.overflow === 'hidden' || s.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 1) r.cortado.push(nome(e) + ': ' + e.textContent.trim());
  });
  const topo = [...document.querySelectorAll('.topbar > *')].filter(vis).map((e) => e.getBoundingClientRect());
  for (let i = 0; i < topo.length; i++) for (let j = i + 1; j < topo.length; j++) {
    const a = topo[i], c = topo[j];
    if (a.right > c.left + 0.5 && c.right > a.left + 0.5 && a.bottom > c.top && c.bottom > a.top) r.sobrepoe.push('topbar ' + i + '×' + j);
  }
  document.querySelectorAll('.gargalo-selo').forEach((selo) => {
    const t = selo.closest('.trail').getBoundingClientRect(), b = selo.getBoundingClientRect();
    if (b.right > t.right - 2 || b.left < t.left) r.sobrepoe.push('selo gargalo fora da trilha');
  });
  const nav = document.querySelector('.bottom-nav');
  const btn = document.getElementById('btn-jogar').getBoundingClientRect();
  r.botaoVisivel = !nav || btn.bottom <= nav.getBoundingClientRect().top;
  r.marcaDagua = getComputedStyle(document.querySelector('.hero'), '::after').content;
  r.playSub = document.getElementById('play-sub').textContent;
  return r;
}

for (const [uaNome, ua] of Object.entries(UAS)) {
  await caso(`${uaNome}: 360–430px × 6 estados sem vazamento, corte ou sobreposição`, async () => {
    const falhas = [];
    for (const w of LARGURAS) for (const est of Object.keys(ESTADOS)) {
      const { ctx, page, erros } = await abrir(ua, w, est);
      if (est === 'gargalo') await page.locator('.gargalo-selo').scrollIntoViewIfNeeded();
      const m = await page.evaluate(medir);
      const ok = m.scrollW <= w && !m.vaza.length && !m.cortado.length && !m.sobrepoe.length && m.botaoVisivel && !erros.length && (m.marcaDagua === 'none' || m.marcaDagua === 'normal');
      if (!ok) falhas.push(`${w}px ${est}: ` + JSON.stringify({ scrollW: m.scrollW, vaza: m.vaza.slice(0, 4), cortado: m.cortado, sobrepoe: m.sobrepoe, botao: m.botaoVisivel, marca: m.marcaDagua, erros }));
      await ctx.close();
    }
    assert.deepEqual(falhas, []);
  });
}

await caso('texto sob "Jogar": sempre a verdade do limite (nunca "0 questões liberadas")', async () => {
  const esperado = {
    novo: '3 questões grátis pra começar, sem cadastro',
    dois: '2 de 152 questões · falta 1 questão grátis, sem cadastro',
    tres: 'Você fez as 3 primeiras · salve com a conta grátis (10 no total) ou siga até a 5ª sem cadastro',
    conta4: '4 de 152 questões · 6 questões liberadas na sua conta grátis',
    conta10: 'Você usou as 10 questões da conta grátis · o Plano Gabarite libera todas',
    premium: '30 de 152 questões · acesso total liberado',
  };
  for (const [est, txt] of Object.entries(esperado)) {
    const { ctx, page } = await abrir(UAS['Instagram Android'], 360, est);
    const m = await page.evaluate(medir);
    assert.equal(m.playSub, txt, est);
    assert.doesNotMatch(m.playSub, /\b0 quest/);
    await ctx.close();
  }
  // 1 questão feita sem conta
  const { ctx, page } = await abrir(UAS['Instagram Android'], 360, 'novo');
  await page.evaluate(() => { estado.respondidas = 1; renderInicio(); });
  assert.equal(await page.locator('#play-sub').textContent(), '1 de 152 questões · faltam 2 questões grátis, sem cadastro');
  await ctx.close();
});

await caso('texto bate com o que o app libera de fato (limite grátis → tela de cadastro)', async () => {
  const { ctx, page } = await abrir(UAS['Instagram Android'], 360, 'tres');
  await page.locator('#btn-jogar').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.question').count(), 0);
  // anúncio: depois da 3ª a escolha é honesta (salvar ou seguir até a 5ª sem conta)
  const txt = await page.locator('#view-quiz').innerText();
  assert.match(txt, /libera 10 questões/); assert.match(txt, /segue até a 5ª questão/);
  await ctx.close();
});

await caso('card de nível: rótulo "Nível N" + nome, sem "·" quebrado e sem marca d\'água', async () => {
  const { ctx, page } = await abrir(UAS['Instagram Android'], 360, 'premium');
  assert.equal(await page.locator('#nivel-titulo').textContent(), 'Nível 3 Focado');
  assert.equal(await page.locator('#nivel-titulo .nivel-num').textContent(), 'Nível 3 ');
  await ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
