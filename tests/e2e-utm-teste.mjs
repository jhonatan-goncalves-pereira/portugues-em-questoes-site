// E2E PONTA A PONTA com as APIs REAIS (api/*.js) e Postgres LOCAL:
//   chegada com utm_campaign=peq_app_teste → cadastro → origem gravada no banco
//   → eventos em origem 'teste' → painel /metricas.html sem o teste no funil real.
// E o caso real (utm de campanha normal) para provar que nada se perde.
// Sobe o próprio servidor (estáticos + /api); não usa produção.
//   TEST_DATABASE_URL=postgres://... NODE_PATH=$(npm root -g) \
//     node --import ./tests/registrar-loader.mjs tests/e2e-utm-teste.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
process.env.METRICAS_TOKEN = 'token-e2e-com-mais-de-32-caracteres-123';
delete process.env.GOOGLE_CLIENT_ID;

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const _db = await import('../api/_db.js');
const ROTAS = {};
for (const r of ['cadastro', 'progresso', 'evento', 'metricas']) ROTAS['/api/' + r] = (await import(`../api/${r}.js`)).default;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const h = ROTAS[u.pathname];
  if (h) {
    let txt = ''; for await (const c of req) txt += c;
    try { req.body = txt ? JSON.parse(txt) : undefined; } catch { req.body = txt; }
    return h(req, res);
  }
  if (u.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end('{"ok":false}'); }
  try {
    const arq = join(RAIZ, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!arq.startsWith(RAIZ)) throw new Error('fora');
    const corpo = await readFile(arq);
    res.setHeader('Content-Type', TIPOS[extname(arq)] || 'application/octet-stream');
    res.end(corpo);
  } catch { res.statusCode = 404; res.end('nao achei'); }
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const BASE = 'http://127.0.0.1:' + servidor.address().port;

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
async function limparBanco() {
  await consultar('DROP TABLE IF EXISTS eventos_diarios');
  await consultar('DROP TABLE IF EXISTS usuarios');
  await consultar('DROP TABLE IF EXISTS assinaturas');
  _db.reiniciarTabelasParaTeste();
}
async function aparelho(device = devices['Pixel 7']) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  await ctx.addInitScript(() => { if (!localStorage.getItem('peq_onboarding')) localStorage.setItem('peq_onboarding', '1'); });
  const page = await ctx.newPage();
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  const corposCadastro = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/cadastro')) corposCadastro.push(r.postData()); });
  return { ctx, page, erros, corposCadastro };
}
async function responder(page) {
  await page.locator('.question').waitFor();
  await page.evaluate(() => document.querySelectorAll('.alts .alt')[LETRAS.indexOf(atual.gabarito)].click());
  await page.locator('#feedback.show').waitFor();
}
// chegada → 2 questões grátis → gate de cadastro → cadastro por e-mail
async function jornadaAteCadastro(page, url, nome, email) {
  await page.goto(url);
  await page.locator('#btn-jogar').click();
  await responder(page); await page.locator('#feedback .btn').click();
  await responder(page); await page.locator('#feedback .btn').click();
  await page.locator('#email-gate').waitFor();
  await page.locator('#nome-gate').fill(nome);
  await page.locator('#email-gate').fill(email);
  await page.locator('#btn-cadastrar-gate').click();
  await page.waitForFunction(() => !!localStorage.getItem('peq_usuario'));
  await page.evaluate(() => enviarEventos()); await page.waitForTimeout(600);
  await page.evaluate(() => enviarEventos()); await page.waitForTimeout(400);
}
const usuarioNoBanco = async (email) => (await consultar('SELECT origem, utm_origem, utm_campanha, teste FROM usuarios WHERE email = $1', [email]))[0];

await limparBanco();

await caso('peq_app_teste ponta a ponta: chegada → cadastro → banco marca teste com a campanha → eventos em origem "teste"', async () => {
  const t = await aparelho();
  await jornadaAteCadastro(t.page, BASE + '/quiz.html?utm_source=instagram&utm_campaign=peq_app_teste&fbclid=ABC', 'Jhon Teste', 'dono.teste@example.com');
  const corpo = JSON.parse(t.corposCadastro.at(-1));
  assert.deepEqual(corpo.utm, { us: 'instagram', uc: 'peq_app_teste', src: '', t: 1 }, 'app envia a UTM do 1º acesso');
  assert.ok(!t.corposCadastro.at(-1).includes('ABC'), 'fbclid não vai para o banco');
  assert.deepEqual(await usuarioNoBanco('dono.teste@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'peq_app_teste', teste: true });
  const ev = await consultar("SELECT DISTINCT origem, campanha FROM eventos_diarios ORDER BY 1");
  assert.deepEqual(ev, [{ origem: 'teste', campanha: 'peq_app_teste' }], 'todo evento desse aparelho é teste');
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('aparelho já usado SEM utm e depois aberto com peq_app_teste: vira teste (antes a UTM era ignorada)', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + '/quiz.html'); // 1º acesso direto: 1º toque = direto
  await t.page.evaluate(() => enviarEventos()); await t.page.waitForTimeout(400);
  await jornadaAteCadastro(t.page, BASE + '/quiz.html?utm_source=instagram&utm_campaign=peq_app_teste', 'Jhon Teste 2', 'dono.teste2@example.com');
  assert.deepEqual(await usuarioNoBanco('dono.teste2@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'peq_app_teste', teste: true });
  // ?peq_teste=0 desfaz a marca neste aparelho
  await t.page.goto(BASE + '/quiz.html?peq_teste=0');
  assert.equal(await t.page.evaluate(() => aparelhoDeTeste()), false);
  await t.ctx.close();
});

await caso('aluno real: UTM do 1º acesso fica no cadastro e não é sobrescrita por visita posterior', async () => {
  const t = await aparelho(devices['iPhone 13']);
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez_stories');
  await jornadaAteCadastro(t.page, BASE + '/quiz.html?utm_source=whatsapp&utm_campaign=grupo', 'Aluna Real', 'aluna.real@example.com');
  assert.deepEqual(await usuarioNoBanco('aluna.real@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'dez_stories', teste: false });
  const ev = await consultar("SELECT DISTINCT origem, campanha FROM eventos_diarios WHERE origem <> 'teste' ORDER BY 1");
  // 'direto' = evento do aparelho do caso anterior ANTES de abrir com a UTM de
  // teste (limite documentado: eventos não têm id de pessoa).
  assert.deepEqual(ev, [{ origem: 'direto', campanha: '-' }, { origem: 'instagram', campanha: 'dez_stories' }]);
  assert.equal((await consultar("SELECT COUNT(*)::int AS n FROM eventos_diarios WHERE campanha = 'peq_app_teste' AND origem <> 'teste'"))[0].n, 0, 'teste nunca entra como origem real');
  await t.ctx.close();
});

await caso('aluno sem UTM: cadastro grava "direto" (não fica sem origem)', async () => {
  const t = await aparelho();
  await jornadaAteCadastro(t.page, BASE + '/quiz.html', 'Aluno Direto', 'aluno.direto@example.com');
  assert.deepEqual(await usuarioNoBanco('aluno.direto@example.com'), { origem: 'quiz', utm_origem: 'direto', utm_campanha: '-', teste: false });
  await t.ctx.close();
});

await caso('isca (gratis.html) com UTM: lead gravado com origem isca + UTM', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + '/gratis.html?utm_source=instagram&utm_campaign=isca_crase');
  await t.page.locator('#captura-nome').fill('Lead Real');
  await t.page.locator('#captura-email').fill('lead.real@example.com');
  await t.page.locator('.capture button').click();
  await t.page.waitForFunction(() => !!localStorage.getItem('peq_captura_gratis'));
  assert.deepEqual(await usuarioNoBanco('lead.real@example.com'), { origem: 'isca', utm_origem: 'instagram', utm_campanha: 'isca_crase', teste: false });
  await t.ctx.close();
});

await caso('painel: funil e contas reais sem o teste; teste aparece à parte; cadastros por origem; sem e-mail', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(BASE + '/metricas.html');
  await page.getByLabel('Token do painel').fill(process.env.METRICAS_TOKEN);
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByRole('heading', { name: /Cadastros por origem/ }).waitFor();
  const texto = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert.match(texto, /Tráfego de teste fora dos números: \d+ eventos e 2 conta\(s\)/);
  assert.match(texto, /Cadastros por origem.*instagram dez_stories 1/);
  assert.match(texto, /instagram isca_crase 1/);
  assert.match(texto, /direto - 1/);
  const semAviso = texto.replace(/Tráfego de teste fora dos números:.*?peq_app_teste\)\./, '');
  assert.doesNotMatch(semAviso.split('Por origem / campanha')[0], /peq_app_teste/, 'teste fora do funil e dos cadastros');
  assert.match(texto, /Por origem \/ campanha.*teste peq_app_teste/, 'teste identificável na tabela por origem');
  assert.match(texto, /Contas no app Plano Total gratis 3/, '3 contas reais (2 de teste fora)');
  assert.ok(!texto.includes('@'));
  // com teste incluído, o funil cresce
  const abertosReal = Number((texto.match(/Abriu o app (\d+)/) || [])[1]);
  await page.locator('#teste').check();
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByText(/Incluindo tráfego de teste/).waitFor();
  const t2 = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert.ok(Number((t2.match(/Abriu o app (\d+)/) || [])[1]) > abertosReal, 'teste entra quando pedido');
  await ctx.close();
});

await browser.close();
servidor.close();
await fecharPool();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
