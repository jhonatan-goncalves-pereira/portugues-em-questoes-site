// E2E: /abrir.html deve redirecionar na hora para /quiz.html mantendo UTMs,
// sem nenhum esquema não-https (intent://, app://…) e sem navegação externa.
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-abrir.mjs
// Controle "antes": ABRIR_ANTIGO=/caminho/abrir-antigo.html serve a versão antiga
// no lugar da atual (deve FALHAR nos casos Android).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const ANTIGO = process.env.ABRIR_ANTIGO ? readFileSync(process.env.ABRIR_ANTIGO, 'utf8') : null;
const ORIGEM = new URL(BASE).origin;
const QS = '?utm_source=instagram&utm_medium=story&utm_campaign=gabarite_dez&utm_content=link_bio&src=ig_story';

const IG_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 361.0.0.35.82 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 7; panther; panther; pt_BR; 674675155)';
const IG_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 361.0.0.35.82 (iPhone14,5; iOS 18_1; pt_BR; pt; scale=3.00; 1170x2532; 674675155)';

const CENARIOS = [
  ['Instagram in-app Android', { ...devices['Pixel 7'], userAgent: IG_ANDROID }],
  ['Instagram in-app iOS', { ...devices['iPhone 13'], userAgent: IG_IOS }],
  ['Chrome Android', devices['Pixel 7']],
  ['Safari iOS (UA)', devices['iPhone 13']],
];

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 4).join(' | ')]); }
}

async function abrir(ctxOpts, sufixo = QS) {
  const ctx = await browser.newContext({ ...ctxOpts, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  // Registra TODA navegação pedida pela página (inclusive intent:// e outros
  // esquemas que o Chromium recusa) via CDP. Hooks JS em location não servem:
  // location.href é propriedade própria e não redefinível.
  const tentativas = [];
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', (e) => tentativas.push(e.url));
  const navs = [];
  const erros = [];
  const pedidosExternos = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs.push(f.url()); });
  page.on('request', (r) => { if (r.isNavigationRequest() && !r.url().startsWith(ORIGEM)) pedidosExternos.push(r.url()); });
  await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true } }));
  if (ANTIGO) await page.route('**/abrir.html*', (r) => r.fulfill({ contentType: 'text/html', body: ANTIGO }));
  const t0 = Date.now();
  await page.goto(BASE + '/abrir.html' + sufixo, { waitUntil: 'commit' });
  await page.waitForURL('**/quiz.html**', { timeout: 4000 }).catch(() => {});
  const ms = Date.now() - t0;
  await page.waitForTimeout(800); // janela para qualquer navegação tardia (o antigo usava 350 ms)
  return { ctx, page, navs, erros, pedidosExternos, tentativas, ms };
}

for (const [nome, opts] of CENARIOS) {
  await caso(`${nome}: abrir.html → quiz.html com UTMs, só https/mesma origem, sem atraso`, async () => {
    const r = await abrir(opts);
    const todas = [...r.navs, ...r.tentativas, ...r.pedidosExternos];
    const ruins = todas.filter((u) => !/^https?:/.test(u) || !u.startsWith(ORIGEM));
    assert.deepEqual(ruins, [], 'navegação fora de https/mesma origem: ' + ruins.join(' , '));
    const final = new URL(r.page.url());
    assert.equal(final.pathname, '/quiz.html', 'parou em ' + r.page.url());
    assert.equal(final.search, QS, 'query preservada');
    assert.ok(r.ms < 2000, 'redirect lento: ' + r.ms + ' ms');
    // pushState do app (entrar no quiz direto, vindo de anúncio) aparece como
    // "navegação" para a mesma URL, sem recarregar: não conta como salto.
    const cadeia = r.navs.filter((u, i) => i === 0 || u !== r.navs[i - 1]);
    assert.deepEqual(cadeia.map((u) => new URL(u).pathname), ['/abrir.html', '/quiz.html'], 'cadeia: ' + r.navs.join(' → '));
    // O quiz recebeu a origem (mesma lógica que leva as UTMs até o checkout Kiwify).
    // link com UTM (bio/story/anúncio) cai direto na questão, sem boas-vindas
    await r.page.locator('[data-resposta]').first().waitFor({ timeout: 5000 });
    assert.equal(await r.page.locator('#onboarding.show').count(), 0, 'sem boas-vindas antes da questão');
    const checkout = new URL(await r.page.evaluate(() => linkCheckoutGabarite('teste')));
    assert.equal(checkout.hostname, 'pay.kiwify.com.br');
    assert.equal(checkout.pathname, '/Beender');
    assert.equal(checkout.searchParams.get('utm_source'), 'instagram');
    assert.equal(checkout.searchParams.get('utm_campaign'), 'gabarite_dez');
    assert.deepEqual(r.erros, []);
    await r.ctx.close();
  });
}

await caso('sem query e com #hash: vai para /quiz.html limpo e mantém o hash', async () => {
  const r = await abrir(devices['Pixel 7'], '#x');
  assert.equal(new URL(r.page.url()).pathname + new URL(r.page.url()).search + new URL(r.page.url()).hash, '/quiz.html#x');
  await r.ctx.close();
});

await caso('query maliciosa não vira redirect externo', async () => {
  const r = await abrir(devices['Pixel 7'], '?next=https://evil.example/&u=//evil.example');
  const u = new URL(r.page.url());
  assert.equal(u.origin + u.pathname, ORIGEM + '/quiz.html');
  assert.deepEqual(r.pedidosExternos, []);
  await r.ctx.close();
});

await caso('HTML servido não contém esquema não-https nem manifest/SW', async () => {
  const html = ANTIGO || readFileSync(new URL('../abrir.html', import.meta.url), 'utf8');
  const esquemas = [...html.matchAll(/\b([a-z][a-z0-9+.-]*):\/\//gi)].map((m) => m[1].toLowerCase()).filter((s) => s !== 'https');
  assert.deepEqual(esquemas, []);
  assert.ok(!/intent:|setTimeout|rel="manifest"|serviceWorker/i.test(html));
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
