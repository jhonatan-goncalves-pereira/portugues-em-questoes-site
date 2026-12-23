// E2E da chegada por ANÚNCIO (utm_campaign=peq_app_teste é campanha REAL),
// com APIs REAIS (api/*.js) e Postgres LOCAL; internet bloqueada.
//   TEST_DATABASE_URL=postgres://... NODE_PATH=$(npm root -g) \
//     node --import ./tests/registrar-loader.mjs tests/e2e-anuncio.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { subirServidor } from './servidor-local.mjs';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
process.env.METRICAS_TOKEN = 'token-e2e-anuncio-com-mais-de-32-caracteres';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const _db = await import('../api/_db.js');
const { BASE, fechar } = await subirServidor(['cadastro', 'progresso', 'evento', 'metricas']);
const SHOTS = process.env.SHOTS || '/tmp';
const ANUNCIO = '/quiz.html?utm_source=instagram&utm_medium=paid&utm_campaign=peq_app_teste&fbclid=IwAR0teste';
const V2 = '/quiz.html?utm_source=instagram&utm_medium=paid&utm_campaign=peq_app_v2&fbclid=IwAR0v2';
const IG_ANDROID = devices['Pixel 7'].userAgent + ' Instagram 312.0.0.0.42 Android';
const IG_IPHONE = devices['iPhone 13'].userAgent.replace('Mobile/15E148', 'Mobile/15E148 Instagram 312.0.0.0.42');
const TELAS = [
  ['Instagram Android 360x560', { ...devices['Pixel 7'], viewport: { width: 360, height: 560 }, userAgent: IG_ANDROID }],
  ['Instagram Android 360x640', { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: IG_ANDROID }],
  ['Instagram iPhone 390x664', { ...devices['iPhone 13'], viewport: { width: 390, height: 664 }, userAgent: IG_IPHONE }],
  ['Chrome Android 430x740', { ...devices['Pixel 7'], viewport: { width: 430, height: 740 } }],
];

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
async function aparelho({ device = devices['Pixel 7'], storage = {}, init = '' } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  await ctx.addInitScript(([s, extra]) => {
    if (!sessionStorage.getItem('__init')) {
      sessionStorage.setItem('__init', '1');
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
    if (extra) (0, eval)(extra);
  }, [storage, init]);
  const page = await ctx.newPage();
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
const linhas = (ev) => consultar('SELECT origem, campanha, plataforma, detalhe, contagem FROM eventos_diarios WHERE evento = $1 ORDER BY origem, detalhe', [ev]);
const total = async (ev, origem) => (await consultar(`SELECT COALESCE(SUM(contagem),0)::int AS n FROM eventos_diarios WHERE evento = $1 ${origem ? 'AND origem = $2' : ''}`, origem ? [ev, origem] : [ev]))[0].n;
async function esperarEventos(page) { for (let i = 0; i < 4; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(250); } }
// funciona nos dois formatos: modo rápido (2 botões) e questão normal (A–E)
async function tocarCerta(page) {
  await page.locator('[data-resposta]').first().waitFor();
  await page.evaluate(() => {
    if (rapidoAtual) document.querySelectorAll('.rap-btn')[rapidoAtual.certa].click();
    else document.querySelectorAll('.alts .alt')[LETRAS.indexOf(atual.gabarito)].click();
  });
  await page.locator('#rap-fb.show, #feedback.show').first().waitFor();
}
async function avancar(page) { await page.locator('#rap-fb.show .btn, #feedback.show > .btn-primary').first().click(); }

await limparBanco();

for (const [nome, device] of TELAS) {
  await caso(`${nome}: anúncio abre DIRETO no formato rápido: só "Toque na resposta certa", "Há 3 anos ou A 3 anos?" e 2 botões largura total ≥ 56px; < 3s; 1 toque responde`, async () => {
    const t = await aparelho({ device });
    const t0 = Date.now();
    await t.page.goto(BASE + ANUNCIO, { waitUntil: 'commit' });
    await t.page.waitForFunction(() => typeof questaoTocavel === 'function' && questaoTocavel(), null, { timeout: 3000, polling: 16 });
    const ms = Date.now() - t0;
    assert.ok(ms < 3000, `questão tocável em ${ms} ms`);
    const g = await t.page.evaluate(() => {
      const vis = (e) => { const st = getComputedStyle(e), r = e.getBoundingClientRect(); return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
      return {
        texto: document.body.innerText.trim().replace(/\s+/g, ' '),
        btns: [...document.querySelectorAll('.rap-btn')].map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, bottom: r.bottom, txt: b.textContent }; }),
        vw: innerWidth, vh: innerHeight, sh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth,
        cromo: ['.topbar', '.bottom-nav', '.install-sheet', '#onboarding', '.quiz-head', '#toast.show', '.modal.show'].filter((q) => [...document.querySelectorAll(q)].some(vis)),
        fixos: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).position === 'fixed' && getComputedStyle(e).pointerEvents !== 'none' && vis(e)).map((e) => e.id || e.className),
      };
    });
    assert.equal(g.texto, 'TOQUE NA RESPOSTA CERTA Há 3 anos ou A 3 anos? “Eu me formei ___ 3 anos.” Há 3 anos A 3 anos', 'acima da dobra só isso');
    assert.deepEqual(g.btns.map((b) => b.txt), ['Há 3 anos', 'A 3 anos']);
    for (const b of g.btns) {
      assert.ok(b.h >= 56, 'botão ≥ 56px: ' + b.h);
      assert.ok(b.w >= g.vw - 48, `largura total (${b.w} de ${g.vw})`);
      assert.ok(b.bottom <= g.vh, 'botão acima da dobra');
    }
    assert.deepEqual(g.cromo, [], 'sem menu/logo/instalar/boas-vindas/popup');
    assert.deepEqual(g.fixos, [], 'nada fixo por cima');
    assert.ok(g.sh <= g.vh && g.sw <= g.vw, 'sem rolagem nem estouro');
    await t.page.screenshot({ path: `${SHOTS}/rapido-${nome.replace(/\W+/g, '-')}.png` }).catch(() => {});
    // 1 toque: certo/errado imediato + explicação de 1 linha + Próxima
    await t.page.locator('.rap-btn').first().tap().catch(() => t.page.locator('.rap-btn').first().click());
    await t.page.locator('#rap-fb.show').waitFor({ timeout: 500 });
    const fb = (await t.page.locator('#rap-fb').innerText()).replace(/\s+/g, ' ');
    assert.match(fb, /^Certo! Tempo que já passou é “há”; futuro é “daqui a 3 anos”\. Próxima$/);
    assert.equal(await t.page.locator('.rap-btn.certa').innerText(), 'Há 3 anos');
    assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_teste')), null, 'campanha real não marca o aparelho como teste');
    assert.deepEqual(t.erros, []);
    await t.page.waitForTimeout(400);
    await t.ctx.close();
  });
}

await caso('modo rápido: errar mostra "Errado" + a certa; 2ª e 3ª questões do banco no mesmo formato de 2 botões; contam no progresso', async () => {
  const t = await aparelho({ device: TELAS[0][1] });
  await t.page.goto(BASE + V2);
  await t.page.locator('.rap-btn').nth(1).click();
  assert.match(await t.page.locator('#rap-fb').innerText(), /Errado\. Certa: Há 3 anos/);
  assert.equal(await t.page.locator('.rap-btn.errada').innerText(), 'A 3 anos');
  await avancar(t.page);
  assert.equal(await t.page.locator('.rap-perg').innerText(), 'Faz ou Fazem?');
  assert.deepEqual(await t.page.locator('.rap-btn').allInnerTexts(), ['Fazem dois anos', 'Faz dois anos']);
  await t.page.screenshot({ path: `${SHOTS}/rapido-q2.png` }).catch(() => {});
  await tocarCerta(t.page); await avancar(t.page);
  assert.equal(await t.page.locator('.rap-perg').innerText(), 'Qual está escrita certo?');
  assert.deepEqual(await t.page.locator('.rap-btn').allInnerTexts(), ['Cabeleleiro', 'Cabeleireiro']);
  await tocarCerta(t.page);
  const e = await t.page.evaluate(() => ({ r: estado.respondidas, ids: estado.answeredIds, a: estado.acertos, err: (estado.erradas || []).slice() }));
  assert.deepEqual([e.r, e.ids, e.a], [3, [152, 25, 13], 2]);
  await t.ctx.close();
});

await caso('eventos do anúncio peq_app_teste gravados como REAIS; 1ª questão vista + respondida enviadas na hora (sem esperar sincronização)', async () => {
  // 4 aparelhos (fecharam ~400 ms depois de responder) + 1 do caso "errar": tem que ter chegado
  assert.equal(await total('app_aberto', 'instagram'), 5);
  assert.equal(await total('primeira_questao_vista', 'instagram'), 5);
  assert.equal(await total('primeira_questao', 'instagram'), 5);
  assert.equal(await total('app_aberto', 'teste'), 0, 'nada vai para teste');
  const r = (await linhas('primeira_questao_vista')).filter((x) => x.campanha === 'peq_app_teste');
  assert.ok(r.every((x) => ['<1s', '1-3s'].includes(x.detalhe)), JSON.stringify(r));
  assert.deepEqual([...new Set((await linhas('app_aberto')).map((x) => x.plataforma))].sort(), ['android', 'inapp']);
});

await caso('anúncio: cadastro só depois da 3ª resposta, como "Salve seu progresso"; volta na questão 4', async () => {
  const t = await aparelho({ device: TELAS[1][1] });
  await t.page.goto(BASE + ANUNCIO);
  for (let i = 1; i <= 3; i++) {
    await tocarCerta(t.page);
    await avancar(t.page);
    if (i < 3) assert.equal(await t.page.getByRole('heading', { name: 'Salve seu progresso' }).count(), 0, `sem pedido na ${i}ª`);
  }
  await t.page.getByRole('heading', { name: 'Salve seu progresso' }).waitFor();
  assert.match((await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' '), /Você já respondeu 3 questões/);
  await t.page.locator('#btn-salvar-progresso').click(); // cadastro opcional: escolhe salvar
  const txt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
  assert.match(txt, /questão 4/);
  assert.equal(await t.page.locator('#google-btn-gate').count(), 0, 'Instagram: sem Google');
  await t.page.getByLabel('Seu nome').fill('Aluna');
  await t.page.getByLabel('Seu melhor e-mail').fill('aluna.anuncio@example.com');
  await t.page.locator('#btn-cadastrar-gate').click();
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.locator('.rap').count(), 0, 'depois do cadastro, formato normal');
  assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão 4');
  const [u] = await consultar("SELECT utm_origem, utm_campanha, teste FROM usuarios WHERE email = 'aluna.anuncio@example.com'");
  assert.deepEqual(u, { utm_origem: 'instagram', utm_campanha: 'peq_app_teste', teste: false }, 'conta REAL');
  await esperarEventos(t.page);
  assert.equal(await total('cadastro_pedido', 'instagram'), 1);
  assert.deepEqual((await linhas('cadastro_pedido')).map((x) => x.detalhe), ['opcional_3'], 'pedido opcional depois da 3ª');
  await t.ctx.close();
});

await caso('teste SÓ explícito: ?peq_teste=1 e utm_source=teste marcam o aparelho; eventos vão para "teste"', async () => {
  for (const q of ['?peq_teste=1&utm_campaign=peq_app_teste', '?utm_source=teste&utm_campaign=qualquer']) {
    const t = await aparelho({ device: TELAS[3][1] });
    await t.page.goto(BASE + '/quiz.html' + q);
    await t.page.locator('[data-resposta]').first().waitFor();
    assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_teste') + '|' + localStorage.getItem('peq_teste_regra')), '1|explicito', q);
    await esperarEventos(t.page);
    await t.ctx.close();
  }
  assert.equal(await total('app_aberto', 'teste'), 2);
});

await caso('migração: aparelho marcado como teste pela regra ANTIGA (só pela campanha) é desmarcado, inclusive eventos na fila', async () => {
  const filaVelha = [{ e: 'meta_batida', o: { us: 'instagram', uc: 'peq_app_teste', src: '' }, p: 'inapp', x: '-', t: 1 }];
  const t = await aparelho({ device: TELAS[0][1], storage: { peq_teste: '1', peq_origem_primeira: { us: 'instagram', uc: 'peq_app_teste', src: '' }, peq_ev_fila: filaVelha, peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_teste')), null);
  await esperarEventos(t.page);
  assert.deepEqual((await linhas('meta_batida')).map((x) => x.origem), ['instagram']);
  // aparelho do dono (marcado pela regra nova) continua teste
  const d = await aparelho({ device: TELAS[3][1], storage: { peq_teste: '1', peq_teste_regra: 'explicito', peq_onboarding: '1' } });
  await d.page.goto(BASE + '/quiz.html');
  assert.equal(await d.page.evaluate(() => localStorage.getItem('peq_teste')), '1');
  await t.ctx.close(); await d.ctx.close();
});

await caso('app_aberto 1x por aparelho por dia: recarregar, nova aba e volta da aba não duplicam', async () => {
  await consultar("DELETE FROM eventos_diarios WHERE evento = 'app_aberto'");
  const t = await aparelho({ device: TELAS[0][1] });
  await t.page.goto(BASE + ANUNCIO);
  await t.page.locator('[data-resposta]').first().waitFor();
  for (let i = 0; i < 3; i++) { await t.page.reload(); await t.page.locator('[data-resposta]').first().waitFor(); }
  const p2 = await t.ctx.newPage(); await p2.goto(BASE + ANUNCIO); await p2.locator('[data-resposta]').first().waitFor();
  await esperarEventos(t.page);
  assert.equal(await total('app_aberto'), 1);
  await t.ctx.close();
});

await caso('peq_app_v2 pré-carregado/oculto (preload do Instagram): nem abertura nem "viu a 1ª" até ficar visível; aí conta 1x, com tempo desde que ficou visível', async () => {
  await consultar("DELETE FROM eventos_diarios WHERE evento IN ('app_aberto','primeira_questao_vista')");
  const oculto = "window.__vis='hidden';Object.defineProperty(Document.prototype,'visibilityState',{configurable:true,get(){return window.__vis}});Object.defineProperty(Document.prototype,'hidden',{configurable:true,get(){return window.__vis!=='visible'}});";
  const t = await aparelho({ device: TELAS[0][1], init: oculto });
  await t.page.goto(BASE + V2);
  await t.page.waitForTimeout(2200);
  await t.page.evaluate(() => enviarEventos()); await t.page.waitForTimeout(300);
  assert.equal(await total('app_aberto'), 0, 'oculta: não conta abertura');
  assert.equal(await total('primeira_questao_vista'), 0, 'oculta: não conta "viu"');
  await t.page.waitForTimeout(3500); // ficou >5s oculta: o tempo não pode contar isso
  await t.page.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await esperarEventos(t.page);
  assert.equal(await total('app_aberto'), 1, 'visível: conta 1');
  assert.deepEqual((await linhas('primeira_questao_vista')).map((x) => [x.campanha, x.detalhe, x.contagem]), [['peq_app_v2', '<1s', 1]]);
  // reload e volta da aba não duplicam
  await t.page.reload(); await t.page.locator('[data-resposta]').first().waitFor();
  await t.page.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await esperarEventos(t.page);
  assert.equal(await total('primeira_questao_vista'), 1, 'reload (mesma sessão) não duplica');
  // nova aba/webview no mesmo aparelho em menos de 30 min (fechou e tocou de novo no anúncio): NÃO duplica
  const p2 = await t.ctx.newPage();
  await p2.goto(BASE + V2); await p2.locator('[data-resposta]').first().waitFor();
  await p2.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await esperarEventos(p2);
  assert.equal(await total('primeira_questao_vista'), 1, 'webview novo em < 30 min não duplica');
  // sessão nova de verdade (> 30 min depois, ainda sem responder): conta 1 vez
  await p2.evaluate(() => localStorage.setItem('peq_vista_ts', String(Date.now() - 31 * 60 * 1000)));
  const p3 = await t.ctx.newPage();
  await p3.goto(BASE + V2); await p3.locator('[data-resposta]').first().waitFor();
  await p3.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await esperarEventos(p3);
  assert.equal(await total('primeira_questao_vista'), 2, 'sessão nova (> 30 min) conta 1 vez');
  await t.ctx.close();
});

await caso('"viu a 1ª" só com as alternativas tocáveis: coberta por algo não conta; descoberta conta', async () => {
  await consultar("DELETE FROM eventos_diarios WHERE evento = 'primeira_questao_vista'");
  const capa = "document.addEventListener('DOMContentLoaded',()=>{const d=document.createElement('div');d.id='capa-teste';d.style.cssText='position:fixed;inset:0;z-index:999;background:#000';document.body.appendChild(d)});";
  const t = await aparelho({ device: TELAS[0][1], init: capa });
  await t.page.goto(BASE + V2);
  await t.page.locator('[data-resposta]').first().waitFor();
  await t.page.waitForTimeout(1200);
  await t.page.evaluate(() => enviarEventos()); await t.page.waitForTimeout(300);
  assert.equal(await total('primeira_questao_vista'), 0, 'coberta: não conta');
  await t.page.evaluate(() => document.getElementById('capa-teste').remove());
  await t.page.waitForTimeout(600);
  await esperarEventos(t.page);
  assert.equal(await total('primeira_questao_vista'), 1);
  await t.ctx.close();
});

await caso('peq_app_v2 a 360x560 no Instagram: alternativas ≥ 56px, tela da questão sem rolagem e sem barra/banner por cima; 1 toque grava "respondeu"', async () => {
  await consultar("DELETE FROM eventos_diarios WHERE evento IN ('primeira_questao','primeira_questao_vista')");
  const t = await aparelho({ device: TELAS[0][1] });
  const t0 = Date.now();
  await t.page.goto(BASE + V2, { waitUntil: 'commit' });
  await t.page.waitForFunction(() => questaoTocavel(), null, { timeout: 3000, polling: 16 });
  const ms = Date.now() - t0;
  const g = await t.page.evaluate(() => ({ alts: [...document.querySelectorAll('.rap-btn')].map((a) => a.getBoundingClientRect().height), sh: document.documentElement.scrollHeight, vh: innerHeight,
    fixos: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).position === 'fixed' && getComputedStyle(e).display !== 'none' && getComputedStyle(e).pointerEvents !== 'none' && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().bottom > 0).map((e) => e.id || e.className) }));
  assert.ok(ms < 3000, ms + ' ms');
  assert.ok(g.alts.every((h) => h >= 56), 'alternativas ≥ 56px: ' + g.alts);
  assert.equal(g.sh, g.vh, 'sem rolagem');
  assert.deepEqual(g.fixos, [], 'nada fixo competindo com a questão');
  await t.page.screenshot({ path: `${SHOTS}/v2-instagram-360x560.png` }).catch(() => {});
  await t.page.locator('.rap-btn').nth(1).tap();
  await t.page.locator('#rap-fb.show').waitFor();
  await esperarEventos(t.page);
  assert.equal(await total('primeira_questao'), 1);
  assert.equal(await total('primeira_questao_vista'), 1);
  await t.ctx.close();
});

await caso('sem anúncio (orgânico, Chrome): boas-vindas mantida e pedido de cadastro na 2ª; volta pelo ícone cai no início', async () => {
  const t = await aparelho({ device: TELAS[3][1] });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#onboarding.show').waitFor();
  await t.page.getByRole('button', { name: 'Responder a 1ª questão' }).click();
  for (let i = 0; i < 2; i++) { await tocarCerta(t.page); await avancar(t.page); }
  await t.page.getByRole('heading', { name: 'Você já fez 2 questões grátis!' }).waitFor();
  await t.ctx.close();
  // quem veio do anúncio e volta pelo ícone (sem UTM, fora do Instagram) vê o início
  const v = await aparelho({ device: TELAS[3][1], storage: { peq_origem_primeira: { us: 'instagram', uc: 'peq_app_teste', src: '' }, peq_onboarding: '1', peq_estado: { respondidas: 1, answeredIds: [151] } } });
  await v.page.goto(BASE + '/quiz.html');
  await v.page.locator('#btn-jogar').waitFor();
  assert.equal(await v.page.locator('.question').count(), 0);
  assert.match(await v.page.locator('#play-sub').innerText(), /faltam 2 questões grátis/);
  await v.ctx.close();
});

await caso('painel: peq_app_teste aparece como campanha real no funil por origem, com "viu a 1ª questão"', async () => {
  const t = await aparelho({ device: { viewport: { width: 390, height: 844 } } });
  await t.page.goto(BASE + '/metricas.html');
  await t.page.locator('#token').fill(process.env.METRICAS_TOKEN);
  await t.page.getByRole('button', { name: 'Carregar' }).click();
  await t.page.getByRole('heading', { name: 'De relance' }).waitFor();
  const txt = (await t.page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert.match(txt, /Viu a 1ª questão na tela/);
  assert.match(txt, /1ª questão na tela em até 3s: 100%/);
  assert.match(txt.split('Funil por origem')[1].split('E-book x Gabarite')[0], /instagram \/ peq_app_teste/);
  assert.match(txt, /Teste é só explícito/);
  await t.ctx.close();
});

await browser.close();
await fechar();
await fecharPool();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
