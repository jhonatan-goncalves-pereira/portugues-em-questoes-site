// E2E do PWA (Playwright, viewports de celular), com servidor estático
// próprio servindo uma CÓPIA temporária do repo (para simular deploy novo).
// API sempre simulada; nenhum dado real.
//   NODE_PATH=$(npm root -g) node tests/e2e-pwa.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const RAIZ_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA_INSTAGRAM =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0 Android';

// ---------- servidor estático (cópia do repo, cabeçalhos como a Vercel) ----------
const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'peq-pwa-'));
for (const item of fs.readdirSync(RAIZ_REPO)) {
  if (['.git', 'node_modules', 'tests'].includes(item)) continue;
  fs.cpSync(path.join(RAIZ_REPO, item), path.join(RAIZ, item), { recursive: true });
}
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.ico': 'image/x-icon' };
let falharHtmlCom500 = false;
const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let arq = decodeURIComponent(url.pathname);
  if (arq === '/') arq = '/index.html';
  const caminho = path.join(RAIZ, arq);
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end('{"ok":false}');
  }
  if (falharHtmlCom500 && arq.endsWith('.html')) {
    res.writeHead(500, { 'Content-Type': 'text/html' });
    return res.end('<h1>erro do servidor</h1>');
  }
  if (!caminho.startsWith(RAIZ) || !fs.existsSync(caminho) || fs.statSync(caminho).isDirectory()) {
    res.writeHead(404);
    return res.end('404');
  }
  const ext = path.extname(caminho);
  res.writeHead(200, {
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=0, must-revalidate',
  });
  fs.createReadStream(caminho).pipe(res);
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + servidor.address().port;

// ---------- utilidades ----------
const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0,12).join(' | ')]); }
}
async function contexto({ device = devices['Pixel 7'], userAgent, sw = 'block', storage, standalone = false } = {}) {
  const ctx = await browser.newContext({ ...device, ...(userAgent ? { userAgent } : {}), serviceWorkers: sw });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  if (storage) await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, storage);
  if (standalone) {
    await ctx.addInitScript(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : orig(q));
    });
  }
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
// beforeinstallprompt sintético (o Chrome headless não dispara o real).
async function dispararBIP(page, escolha = 'dismissed') {
  await page.evaluate((escolha) => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__promptChamado = (window.__promptChamado || 0) + 1; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: escolha, platform: 'web' });
    window.dispatchEvent(e);
  }, escolha);
}
const UM_RESPONDIDO = { peq_onboarding: '1', peq_estado: JSON.stringify({ respondidas: 1, acertos: 1, xp: 10, answeredIds: [] }) };
const conviteVisivel = (page) => page.locator('#install-sheet.show').count();

// ---------- manifest e ícones ----------
await caso('manifest válido, ícones nos tamanhos declarados e Chrome sem erros de instalabilidade', async () => {
  const m = JSON.parse(fs.readFileSync(path.join(RAIZ, 'manifest.json'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/quiz.html');
  assert.equal(m.id, '/quiz.html', 'id não pode mudar (instalações existentes)');
  assert.equal(m.scope, '/');
  assert.equal(m.lang, 'pt-BR');
  assert.equal(m.theme_color, '#061a33');
  for (const s of m.shortcuts) assert.ok(s.url.startsWith('/quiz.html'));
  const lerPng = (src) => { const b = fs.readFileSync(path.join(RAIZ, src)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  for (const i of [...m.icons, ...m.screenshots, ...m.shortcuts.flatMap((s) => s.icons)]) {
    const [w, h] = lerPng(i.src);
    assert.equal(`${w}x${h}`, i.sizes, i.src);
  }
  const p = (x) => m.icons.some((i) => i.sizes === x && i.purpose === 'any');
  assert.ok(p('192x192') && p('512x512'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  assert.deepEqual(lerPng('icons/apple-touch-icon-180.png'), [180, 180]);
  // Critérios reais do Chrome: precisa do Chromium completo (channel) e de
  // perfil persistente (contexto anônimo sempre acusa "in-incognito").
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'peq-perfil-'));
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  const ctx = await chromium.launchPersistentContext(perfil, { channel: 'chromium', ...pixel });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  // controle negativo: página sem manifest precisa acusar erro
  await page.goto(BASE + '/privacidade.html'); await page.waitForTimeout(1500);
  const neg = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId);
  assert.ok(neg.includes('no-manifest'), 'controle negativo: ' + neg);
  await page.goto(BASE + '/quiz.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, [], JSON.stringify(installabilityErrors));
  const { errors: errosManifest } = await cdp.send('Page.getAppManifest');
  assert.deepEqual(errosManifest.filter((e) => e.critical), []);
  // iOS: splash e ícone apontam para arquivos que existem
  const links = await page.$$eval('link[rel="apple-touch-startup-image"],link[rel="apple-touch-icon"],link[rel="icon"]', (ls) => ls.map((l) => l.getAttribute('href')));
  assert.ok(links.length >= 16);
  for (const l of links) assert.ok(fs.existsSync(path.join(RAIZ, l)), l);
  await ctx.close();
  fs.rmSync(perfil, { recursive: true, force: true });
});

// ---------- convite de instalação ----------
await caso('Android: convite aparece no Início após a 1ª questão, "Agora não" dispensa e não volta', async () => {
  const { ctx, page, erros } = await contexto({ storage: UM_RESPONDIDO });
  await page.goto(BASE + '/quiz.html');
  await dispararBIP(page);
  await page.locator('#install-sheet.show').waitFor({ timeout: 4000 });
  const alturas = await page.$$eval('#install-sheet button', (bs) => bs.map((b) => b.offsetHeight));
  assert.ok(alturas.every((h) => h >= 44), 'toque >= 44px: ' + alturas);
  await page.getByRole('button', { name: 'Agora não' }).first().click();
  assert.equal(await conviteVisivel(page), 0);
  await page.reload();
  await dispararBIP(page);
  await page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(page), 0, 'não reaparece depois de dispensado');
  // continua disponível de forma manual no Perfil
  await page.locator('#nav-perfil').click();
  await page.getByRole('button', { name: 'Instalar o app' }).click();
  assert.equal(await page.evaluate(() => window.__promptChamado), 1);
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('Android: "Instalar" chama o prompt nativo e marca como instalado', async () => {
  const { ctx, page } = await contexto({ storage: UM_RESPONDIDO });
  await page.goto(BASE + '/quiz.html');
  await dispararBIP(page, 'accepted');
  await page.locator('#install-sheet.show').waitFor({ timeout: 4000 });
  await page.locator('#install-sheet').getByRole('button', { name: 'Instalar', exact: true }).click();
  await page.waitForFunction(() => localStorage.getItem('peq_app_instalado') === '1');
  assert.equal(await page.evaluate(() => window.__promptChamado), 1);
  assert.equal(await conviteVisivel(page), 0);
  await ctx.close();
});

await caso('convite nunca aparece: sem 1ª questão, durante o quiz, na ativação ?acesso=1, nem já instalado', async () => {
  // sem nenhuma questão respondida (onboarding já visto)
  let c = await contexto({ storage: { peq_onboarding: '1' } });
  await c.page.goto(BASE + '/quiz.html'); await dispararBIP(c.page); await c.page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(c.page), 0, '1º acesso');
  await c.ctx.close();
  // durante o quiz
  c = await contexto({ storage: UM_RESPONDIDO });
  await c.page.goto(BASE + '/quiz.html'); await c.page.locator('#btn-jogar').click(); await dispararBIP(c.page);
  await c.page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(c.page), 0, 'no quiz');
  await c.ctx.close();
  // ativação do plano
  c = await contexto({ storage: UM_RESPONDIDO });
  await c.page.goto(BASE + '/quiz.html?acesso=1'); await dispararBIP(c.page); await c.page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(c.page), 0, 'na ativação');
  await c.page.getByRole('heading', { name: /Ative seu Plano Gabarite/ }).waitFor();
  await c.ctx.close();
  // app aberto já instalado (standalone)
  c = await contexto({ storage: UM_RESPONDIDO, standalone: true });
  await c.page.goto(BASE + '/quiz.html'); await dispararBIP(c.page); await c.page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(c.page), 0, 'standalone');
  assert.equal(await c.page.locator('#btn-instalar').isVisible(), false);
  await c.page.locator('#nav-perfil').click();
  assert.equal(await c.page.getByRole('button', { name: /Instalar o app|Como instalar/ }).count(), 0, 'perfil sem card de instalar');
  await c.ctx.close();
});

await caso('iPhone Safari: convite com passos "Adicionar à Tela de Início"; "Entendi" não volta', async () => {
  const { ctx, page } = await contexto({ device: devices['iPhone 13'], storage: UM_RESPONDIDO });
  await page.goto(BASE + '/quiz.html');
  await page.locator('#install-sheet.show').waitFor({ timeout: 4000 });
  assert.match(await page.locator('#install-sheet').innerText(), /Adicionar à Tela de Início/);
  await page.getByRole('button', { name: 'Entendi' }).click();
  await page.reload(); await page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(page), 0);
  await ctx.close();
});

await caso('iPhone instalado (navigator.standalone): sem convite', async () => {
  const { ctx, page } = await contexto({ device: devices['iPhone 13'], storage: UM_RESPONDIDO });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  await page.goto(BASE + '/quiz.html'); await page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(page), 0);
  await ctx.close();
});

await caso('Instagram (navegador interno): sem convite automático; Perfil explica "Abrir no navegador"', async () => {
  const { ctx, page } = await contexto({ userAgent: UA_INSTAGRAM, storage: UM_RESPONDIDO });
  await page.goto(BASE + '/quiz.html'); await page.waitForTimeout(1800);
  assert.equal(await conviteVisivel(page), 0);
  // Instagram com questão grátis sobrando abre no modo rápido (sem menu); o Perfil segue acessível fora dele
  await page.evaluate(() => irPara('perfil'));
  await page.getByRole('button', { name: 'Como instalar' }).click();
  assert.match(await page.locator('#install-sheet').innerText(), /Abrir no navegador/);
  await ctx.close();
});

// ---------- onboarding ----------
await caso('onboarding: aparece no 1º uso, leva à 1ª questão e não repete', async () => {
  const { ctx, page, erros } = await contexto({ device: devices['iPhone SE'] });
  const t0 = Date.now();
  await page.goto(BASE + '/quiz.html');
  await page.getByRole('heading', { name: /1 questão por vez/ }).waitFor();
  await page.getByRole('button', { name: 'Responder a 1ª questão' }).click();
  await page.locator('.question').waitFor();
  console.log('   1º uso → 1ª questão na tela (automatizado):', Date.now() - t0, 'ms, 1 toque');
  await page.reload();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#onboarding.show').count(), 0);
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('onboarding: "Pular" vai ao Início e não repete; Esc também pula', async () => {
  const { ctx, page } = await contexto();
  await page.goto(BASE + '/quiz.html');
  await page.getByRole('button', { name: 'Pular e explorar o app' }).click();
  assert.equal(await page.locator('#view-inicio.active').count(), 1);
  await page.reload(); await page.waitForTimeout(500);
  assert.equal(await page.locator('#onboarding.show').count(), 0);
  await ctx.close();
  const c2 = await contexto();
  await c2.page.goto(BASE + '/quiz.html');
  await c2.page.locator('#onboarding.show').waitFor();
  await c2.page.keyboard.press('Escape');
  assert.equal(await c2.page.locator('#onboarding.show').count(), 0);
  await c2.ctx.close();
});

await caso('onboarding não bloqueia ?acesso=1, duelo recebido nem atalhos', async () => {
  for (const q of ['?acesso=1', '?duelo=ABC123&score=3&tempo=40&nome=Ana', '?atalho=treino', '?atalho=dia']) {
    const { ctx, page } = await contexto();
    await page.goto(BASE + '/quiz.html' + q);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#onboarding.show').count(), 0, q);
    if (q.startsWith('?acesso')) await page.getByRole('heading', { name: /Ative seu Plano Gabarite/ }).waitFor();
    if (q.startsWith('?atalho')) await page.locator('.question').waitFor();
    if (q === '?atalho=dia') assert.match(await page.locator('#quiz-area').innerText(), /Questão do dia/);
    await ctx.close();
  }
});

// ---------- navegação app-like ----------
await caso('botão voltar: do quiz/perfil volta ao Início (não fecha o app)', async () => {
  const { ctx, page } = await contexto({ storage: UM_RESPONDIDO, standalone: true });
  await page.goto(BASE + '/quiz.html');
  const inicial = await page.evaluate(() => history.length);
  await page.locator('#btn-jogar').click();
  await page.locator('.question').waitFor();
  await page.locator('#nav-perfil').click();
  await page.goBack();
  await page.locator('#view-inicio.active').waitFor();
  assert.equal(await page.evaluate(() => location.pathname), '/quiz.html');
  // voltar pelo botão do app também não empilha histórico
  await page.locator('#nav-ranking').click();
  await page.locator('#nav-inicio').click();
  await page.locator('#nav-ranking').click();
  await page.locator('.quiz-head .icon-btn, #nav-inicio').last().click();
  assert.ok((await page.evaluate(() => history.length)) <= inicial + 1, 'histórico não cresce sem limite');
  await ctx.close();
});

// ---------- service worker / offline ----------
async function contextoComSW(storage = { peq_onboarding: '1' }) {
  const c = await contexto({ sw: 'allow', storage });
  await c.page.goto(BASE + '/quiz.html');
  await c.page.evaluate(() => navigator.serviceWorker.ready);
  await c.page.waitForFunction(async () => {
    const ks = await caches.keys();
    for (const k of ks) if (k.startsWith('peq-shell-') && (await (await caches.open(k)).match('/quiz.html'))) return true;
    return false;
  }, null, { timeout: 10000 });
  await c.page.reload(); // passa a ser controlada pelo SW
  await c.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // o app pode recarregar 1x quando o SW assume (controllerchange); espera assentar
  await c.page.waitForLoadState('load');
  await c.page.waitForTimeout(400);
  return c;
}

await caso('offline: app abre pela cópia salva e o quiz funciona; ?acesso=1 abre com aviso de conexão', async () => {
  const { ctx, page, erros } = await contextoComSW();
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('#btn-jogar').click();
  await page.locator('.alts .alt').first().click();
  await page.locator('#feedback.show').waitFor();
  await page.goto(BASE + '/quiz.html?acesso=1');
  await page.getByRole('heading', { name: /Ative seu Plano Gabarite/ }).waitFor();
  await ctx.setOffline(false);
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('offline: outra página mostra tela offline digna; volta online normal', async () => {
  const { ctx, page } = await contextoComSW();
  await ctx.setOffline(true);
  await page.goto(BASE + '/instalar.html');
  await page.getByRole('heading', { name: 'Sem conexão agora' }).waitFor();
  await page.getByRole('button', { name: 'Tentar de novo' }).waitFor();
  await ctx.setOffline(false);
  await page.goto(BASE + '/instalar.html');
  assert.equal(await page.getByRole('heading', { name: 'Sem conexão agora' }).count(), 0);
  await ctx.close();
});

await caso('com internet NUNCA serve HTML velho: deploy novo aparece no próximo carregamento', async () => {
  const { ctx, page } = await contextoComSW();
  const arq = path.join(RAIZ, 'quiz.html');
  const original = fs.readFileSync(arq, 'utf8');
  try {
    fs.writeFileSync(arq, original.replace('<title>', '<title>DEPLOY-NOVO '));
    await page.reload();
    assert.match(await page.title(), /^DEPLOY-NOVO/);
    // e a cópia offline passa a ser a nova
    await ctx.setOffline(true);
    await page.reload();
    assert.match(await page.title(), /^DEPLOY-NOVO/);
    await ctx.setOffline(false);
  } finally {
    fs.writeFileSync(arq, original);
  }
  await ctx.close();
});

await caso('servidor com erro 500 (online): mostra a resposta da rede, não a cópia antiga', async () => {
  const { ctx, page } = await contextoComSW();
  falharHtmlCom500 = true;
  try {
    const res = await page.reload();
    assert.equal(res.status(), 500);
  } finally {
    falharHtmlCom500 = false;
  }
  await ctx.close();
});

await caso('SW nunca guarda /api (login, premium, progresso) e não intercepta POST', async () => {
  const { ctx, page } = await contextoComSW({ peq_onboarding: '1', peq_usuario: JSON.stringify({ nome: 'T', email: 't@example.com' }) });
  await page.evaluate(() => fetch('/api/progresso', { method: 'POST', body: '{}' }).catch(() => {}));
  await page.evaluate(() => fetch('/api/qualquer').catch(() => {}));
  const urls = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });
  assert.ok(urls.length > 0);
  assert.ok(urls.every((u) => !u.includes('/api/')), urls.join(','));
  assert.ok(urls.filter((u) => u.endsWith('.html') || u.endsWith('/')).every((u) => u.endsWith('/quiz.html')), 'só o quiz.html como cópia offline');
  await ctx.close();
});

await caso('atualização do SW: versão nova assume sozinha e apaga caches antigos', async () => {
  const { ctx, page } = await contextoComSW();
  const arq = path.join(RAIZ, 'sw.js');
  const original = fs.readFileSync(arq, 'utf8');
  try {
    fs.writeFileSync(arq, original.replace(/const VERSION = '[^']+'/, "const VERSION = 'teste-v999'"));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.waitForFunction(async () => {
      const ks = await caches.keys();
      return ks.length > 0 && ks.every((k) => k.endsWith('teste-v999'));
    }, null, { timeout: 15000 });
    await page.waitForLoadState('load');
    assert.ok(await page.locator('#btn-jogar').isVisible());
  } finally {
    fs.writeFileSync(arq, original);
  }
  await ctx.close();
});

await browser.close();
servidor.close();
fs.rmSync(RAIZ, { recursive: true, force: true });
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
