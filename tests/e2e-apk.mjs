// E2E: página de download do app Android (instalar.html) no celular.
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-apk.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const APK = new URL('../downloads/portugues-em-questoes.apk', import.meta.url);
const SHA = createHash('sha256').update(readFileSync(APK)).digest('hex');
const IG = devices['Pixel 7'].userAgent + ' Instagram 361.0.0.35.82 Android';

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 4).join(' | ')]); }
}
async function abrir(opts) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(BASE + '/instalar.html');
  return { ctx, page, erros };
}

await caso('Android (Chrome): botão "Baixar app Android" visível, grande, baixa o APK oficial (SHA-256 confere)', async () => {
  const { ctx, page, erros } = await abrir(devices['Pixel 7']);
  const btn = page.getByRole('link', { name: 'Baixar app Android' });
  assert.ok(await btn.isVisible());
  const caixa = await btn.boundingBox();
  assert.ok(caixa.height >= 48 && caixa.width >= 300, JSON.stringify(caixa));
  const meta = await page.locator('#apk-android .meta').innerText();
  assert.match(meta, /Versão 1\.0\.0/);
  assert.equal((await btn.innerText()).replace(/\s+/g, ' ').trim(), 'Baixar app Android · 1,0 MB · Android 7.0+');
  const [dl] = await Promise.all([page.waitForEvent('download'), btn.click()]);
  assert.equal(dl.suggestedFilename(), 'portugues-em-questoes.apk');
  const caminho = await dl.path();
  assert.equal(createHash('sha256').update(readFileSync(caminho)).digest('hex'), SHA);
  assert.ok((await page.locator('#apk-android').textContent()).includes(SHA));
  assert.equal(await page.locator('#apk-ios').isVisible(), false);
  assert.equal(await page.locator('#apk-inapp').isVisible(), false);
  assert.ok((await page.locator('#diag li').count()) > 3, 'diagnóstico do PWA continua funcionando');
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('texto honesto e premium: explica permissão e Play Protect, sem falar de Play Store', async () => {
  const { ctx, page } = await abrir(devices['Pixel 7']);
  const t = await page.locator('#apk-android').innerText();
  assert.doesNotMatch(t, /Play Store|fora da loja/i);
  assert.match(t, /Instalar apps desconhecidos/);
  assert.match(t, /só para o navegador/);
  assert.match(t, /Play Protect/);
  assert.ok(!/garant|aprova|100% seguro|oficial da Play/i.test(t));
  await ctx.close();
});

await caso('iPhone: esconde o APK e explica o caminho certo (Tela de Início)', async () => {
  const { ctx, page } = await abrir(devices['iPhone 13']);
  assert.equal(await page.getByRole('link', { name: 'Baixar app Android' }).isVisible(), false);
  assert.ok(await page.locator('#apk-ios').isVisible());
  await ctx.close();
});

await caso('Instagram in-app: avisa para abrir no navegador antes de baixar', async () => {
  const { ctx, page } = await abrir({ ...devices['Pixel 7'], userAgent: IG });
  assert.ok(await page.locator('#apk-inapp').isVisible());
  await ctx.close();
});

await caso('arquivos servidos: APK como application/vnd.android.package-archive e assetlinks como JSON', async () => {
  const ctx = await browser.newContext();
  const apk = await ctx.request.get(BASE + '/downloads/portugues-em-questoes.apk');
  assert.equal(apk.status(), 200);
  assert.match(apk.headers()['content-type'], /application\/vnd\.android\.package-archive/);
  const al = await ctx.request.get(BASE + '/.well-known/assetlinks.json');
  assert.equal(al.status(), 200);
  assert.match(al.headers()['content-type'], /application\/json/);
  assert.equal((await al.json())[0].target.package_name, 'br.com.portuguesemquestoes.app');
  await ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
