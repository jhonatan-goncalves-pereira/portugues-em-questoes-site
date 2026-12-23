// E2E: cadastro OPCIONAL depois da 3ª (chegada por anúncio) e "viu a 1ª
// questão" 1x, só com alguém olhando. APIs REAIS (api/*.js) + Postgres LOCAL;
// internet bloqueada; dados fictícios.
//   TEST_DATABASE_URL=postgres://... NODE_PATH=$(npm root -g) \
//     node --import ./tests/registrar-loader.mjs tests/e2e-cadastro-opcional.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { subirServidor } from './servidor-local.mjs';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
process.env.METRICAS_TOKEN = 'token-e2e-cadastro-opcional-mais-de-32-caracteres';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const _db = await import('../api/_db.js');
const { BASE, fechar } = await subirServidor(['cadastro', 'progresso', 'evento', 'metricas']);
const SHOTS = process.env.SHOTS || '/tmp';
const V2 = '/quiz.html?utm_source=instagram&utm_medium=paid&utm_campaign=peq_app_v2&fbclid=IwAR0v2';
const IG_ANDROID = devices['Pixel 7'].userAgent + ' Instagram 312.0.0.0.42 Android';
const IG_IPHONE = devices['iPhone 13'].userAgent.replace('Mobile/15E148', 'Mobile/15E148 Instagram 312.0.0.0.42');
const IG_360 = { ...devices['Pixel 7'], viewport: { width: 360, height: 560 }, userAgent: IG_ANDROID };
const IG_IOS = { ...devices['iPhone 13'], viewport: { width: 390, height: 664 }, userAgent: IG_IPHONE };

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
  await _db.garantirTabelas();
}
async function aparelho({ device = IG_360, init = '' } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
const total = async (ev, detalhe) => (await consultar(`SELECT COALESCE(SUM(contagem),0)::int AS n FROM eventos_diarios WHERE evento = $1 ${detalhe ? 'AND detalhe = $2' : ''}`, detalhe ? [ev, detalhe] : [ev]))[0].n;
async function esperarEventos(page) { for (let i = 0; i < 4; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(250); } }
async function tocarCerta(page) {
  await page.locator('[data-resposta]').first().waitFor();
  const box = await page.locator('[data-resposta]').first().boundingBox();
  await page.evaluate(() => {
    if (rapidoAtual) document.querySelectorAll('.rap-btn')[rapidoAtual.certa].click();
    else document.querySelectorAll('.alts .alt')[LETRAS.indexOf(atual.gabarito)].click();
  });
  await page.locator('#rap-fb.show, #feedback.show').first().waitFor();
  return box;
}
async function avancar(page) { const b = page.locator('#rap-fb.show .btn, #feedback.show > .btn-primary').first(); await b.focus(); await page.keyboard.press('Enter'); }
async function tres(page) { for (let i = 0; i < 3; i++) { await tocarCerta(page); await avancar(page); } }
const estiloBotao = (page, sel) => page.locator(sel).evaluate((b) => {
  const s = getComputedStyle(b), r = b.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), bg: s.backgroundColor, cor: s.color, borda: s.borderTopWidth + ' ' + s.borderTopColor, fonte: s.fontSize + ' ' + s.fontWeight, sombra: s.boxShadow, opac: s.opacity };
});

await limparBanco();

// -------- cadastro opcional --------
for (const [nomeTela, device] of [['Instagram Android 360x560', IG_360], ['Instagram iPhone 390x664', IG_IOS]]) {
  await caso(`${nomeTela}: depois da 3ª, "Salvar progresso" e "Continuar sem cadastro" IGUAIS e visíveis sem rolar; nada pré-marcado`, async () => {
    const t = await aparelho({ device });
    await t.page.goto(BASE + V2);
    await tres(t.page);
    await t.page.getByRole('heading', { name: 'Salve seu progresso' }).waitFor();
    await t.page.waitForTimeout(600); // fim da animação de entrada (print)
    const a = await estiloBotao(t.page, '#btn-salvar-progresso'), b = await estiloBotao(t.page, '#btn-sem-cadastro');
    assert.deepEqual(a, b, 'mesmo tamanho, cor, borda, fonte, sombra e opacidade');
    assert.ok(a.h >= 56, 'altura ' + a.h);
    const vis = await t.page.evaluate(() => ['#btn-salvar-progresso', '#btn-sem-cadastro'].map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); const x = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4); return r.top >= 0 && r.bottom <= innerHeight && !!x && e.contains(x); }));
    assert.deepEqual(vis, [true, true], 'os dois acima da dobra e tocáveis (nada por cima)');
    assert.equal(await t.page.locator('input:checked').count(), 0);
    const txt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
    assert.match(txt, /Sem cadastro você segue até a 5ª questão, só neste aparelho/, 'diz o limite de verdade');
    await t.page.screenshot({ path: `${SHOTS}/cadastro-opcional-${device.viewport.width}.png` }).catch(() => {});
    assert.deepEqual(t.erros, []);
    await t.ctx.close();
  });
}

await caso('PULAR: "Continuar sem cadastro" → 4ª e 5ª questões → oferta do e-book na 5ª → na 6ª pede conta (sem "pular" de novo)', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + V2);
  await tres(t.page);
  await t.page.locator('#btn-sem-cadastro').click();
  for (const n of [4, 5]) {
    await t.page.locator('.question').waitFor();
    assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão ' + n);
    await tocarCerta(t.page);
    if (n === 4) { assert.equal(await t.page.locator('#oferta-ebook').count(), 0); await avancar(t.page); }
  }
  await t.page.locator('#oferta-ebook').waitFor();
  assert.match(await t.page.locator('#oferta-ebook').innerText(), /R\$ 19,90[\s\S]*não inclui este app/);
  await t.page.screenshot({ path: `${SHOTS}/pulou-ebook.png` }).catch(() => {});
  await avancar(t.page);
  await t.page.locator('#btn-cadastrar-gate').waitFor();
  assert.equal(await t.page.locator('#btn-sem-cadastro').count(), 0, 'limite sem conta: agora a conta é necessária');
  assert.equal(await t.page.evaluate(() => [estado.respondidas, usuario()]).then((x) => JSON.stringify(x)), '[5,null]');
  await esperarEventos(t.page);
  assert.equal(await total('cadastro_escolha', 'pular'), 1);
  assert.equal(await total('oferta_ebook_vista'), 1);
  assert.equal(await total('cadastro_pedido', 'opcional_3'), 1);
  assert.equal(await total('cadastro_pedido', 'gate_5'), 1);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('SALVAR: "Salvar progresso" → formulário (com "Continuar sem cadastro" igual) → conta criada → 4ª e 5ª → oferta do e-book', async () => {
  const t = await aparelho({ device: IG_IOS });
  await t.page.goto(BASE + V2);
  await tres(t.page);
  await t.page.locator('#btn-salvar-progresso').click();
  await t.page.locator('#nome-gate').waitFor();
  assert.match(await t.page.locator('#quiz-area').innerText(), /login com Google não funciona/, 'in-app: e-mail direto');
  assert.deepEqual(await estiloBotao(t.page, '#btn-cadastrar-gate'), await estiloBotao(t.page, '#btn-sem-cadastro'));
  assert.equal(await t.page.locator('#btn-cadastrar-gate').innerText(), 'Salvar progresso');
  const formTxt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
  assert.doesNotMatch(formTxt, /Para continuar|crie sua conta grátis\./, 'sem texto de obrigação na escolha opcional');
  const dobra = await t.page.evaluate(() => ['#email-gate', '#btn-cadastrar-gate', '#btn-sem-cadastro'].map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); const x = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4); return r.bottom <= innerHeight && !!x && e.contains(x); }));
  assert.deepEqual(dobra, [true, true, true], 'e-mail e os 2 botões tocáveis sem rolar, sem menu por cima (390x664)');
  assert.equal(await t.page.locator('#toast.show').count(), 0, 'nenhum aviso por cima do formulário');
  await t.page.waitForTimeout(600);
  await t.page.screenshot({ path: `${SHOTS}/cadastro-form-${IG_IOS.viewport.width}.png` }).catch(() => {});
  await t.page.locator('#nome-gate').fill('Aluna Teste');
  await t.page.locator('#email-gate').fill('aluna.opcional@example.com');
  await t.page.locator('#btn-cadastrar-gate').click();
  for (const n of [4, 5]) {
    await t.page.locator('.question').waitFor();
    assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão ' + n);
    await tocarCerta(t.page);
    if (n === 4) await avancar(t.page);
  }
  await t.page.locator('#oferta-ebook').waitFor();
  const u = await consultar('SELECT respondidas FROM usuarios WHERE email = $1', ['aluna.opcional@example.com']);
  assert.equal(u.length, 1, 'conta criada no banco');
  await esperarEventos(t.page);
  assert.equal(await total('cadastro_escolha', 'salvar'), 1);
  assert.equal(await total('cadastro'), 1);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('quem pulou e depois decide salvar no formulário da 6ª também segue normal (10 questões)', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + V2);
  await tres(t.page);
  await t.page.locator('#btn-sem-cadastro').click();
  for (let i = 0; i < 2; i++) { await tocarCerta(t.page); await avancar(t.page); }
  await t.page.locator('#nome-gate').fill('Aluno Depois');
  await t.page.locator('#email-gate').fill('aluno.depois@example.com');
  await t.page.locator('#email-gate').press('Enter'); // Enter no e-mail envia (mesmo caminho do botão)
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão 6');
  assert.equal(await t.page.evaluate(() => limite()), 10);
  await t.ctx.close();
});

await caso('orgânico (sem anúncio) continua igual: cadastro obrigatório depois da 2ª, sem botão de pular', async () => {
  const t = await aparelho({ device: { ...devices['Pixel 7'] }, init: "localStorage.setItem('peq_onboarding','1')" });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.evaluate(() => jogar());
  for (let i = 0; i < 2; i++) { await tocarCerta(t.page); await avancar(t.page); }
  await t.page.locator('#btn-cadastrar-gate').waitFor();
  assert.equal(await t.page.locator('#btn-sem-cadastro').count(), 0);
  await t.ctx.close();
});

// -------- "viu a 1ª questão" --------
await limparBanco();
await caso('viu: 1x por aparelho novo; reload, outra aba e webview novo (fechar e tocar de novo no anúncio) NÃO contam de novo', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + V2);
  await t.page.locator('.rap-btn').first().waitFor();
  await t.page.waitForTimeout(400);
  await t.page.reload(); await t.page.locator('.rap-btn').first().waitFor(); await t.page.waitForTimeout(400);
  const outra = await t.ctx.newPage(); // nova aba/webview no mesmo aparelho = sessionStorage novo
  await outra.goto(BASE + V2); await outra.locator('.rap-btn').first().waitFor(); await outra.waitForTimeout(400);
  await esperarEventos(t.page); await esperarEventos(outra);
  assert.equal(await total('primeira_questao_vista'), 1);
  await t.ctx.close();
});
await caso('viu: webview pré-carregado (visível mas sem foco nem toque) não conta; conta no 1º toque', async () => {
  await limparBanco();
  const t = await aparelho({ init: 'Document.prototype.hasFocus = () => false;' });
  await t.page.goto(BASE + V2);
  await t.page.locator('.rap-btn').first().waitFor();
  await t.page.waitForTimeout(1200);
  await esperarEventos(t.page);
  assert.equal(await total('primeira_questao_vista'), 0, 'sem prova de que alguém olha: não conta');
  await t.page.locator('.rap-btn').first().tap(); // toque real (pointerdown → click)
  await esperarEventos(t.page);
  assert.equal(await total('primeira_questao_vista'), 1, 'quem toca direto na resposta conta');
  assert.equal(await total('primeira_questao'), 1);
  await t.ctx.close();
});
await caso('viu: quem já respondeu antes (volta outro dia) não entra no "viu"; aba em segundo plano não conta', async () => {
  await limparBanco();
  const volta = await aparelho({ init: "if(!sessionStorage.getItem('__i')){sessionStorage.setItem('__i','1');localStorage.setItem('peq_onboarding','1');localStorage.setItem('peq_estado',JSON.stringify({respondidas:1,answeredIds:[152]}))}" });
  await volta.page.goto(BASE + V2);
  await volta.page.locator('[data-resposta]').first().waitFor(); await volta.page.waitForTimeout(500);
  await esperarEventos(volta.page);
  assert.equal(await total('primeira_questao_vista'), 0);
  await volta.ctx.close();
  const fundo = await aparelho({ init: "Object.defineProperty(document,'visibilityState',{get:()=>'hidden'});Object.defineProperty(document,'hidden',{get:()=>true});" });
  await fundo.page.goto(BASE + V2);
  await fundo.page.waitForTimeout(1200);
  await esperarEventos(fundo.page);
  assert.equal(await total('primeira_questao_vista'), 0);
  await fundo.ctx.close();
});

await browser.close();
await fechar();
await fecharPool();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
