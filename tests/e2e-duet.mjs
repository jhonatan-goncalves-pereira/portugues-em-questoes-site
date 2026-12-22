// E2E "Duet premium": medição por questão/sessão, revisão espaçada 1/3/7
// ("Revisar hoje"), meta diária com anel/chama/escudo + celebração, painel
// por tema. API simulada, dados fictícios, nada de cliente real.
//   python3 -m http.server 8765 --bind 127.0.0.1 &
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-duet.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const UA_INSTAGRAM = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0 Android';

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
async function pagina({ device = devices['Pixel 7'], ctxExtra = {}, storage } = {}) {
  const ctx = await browser.newContext({ ...device, ...ctxExtra, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, storage);
  const page = await ctx.newPage();
  const eventos = [], corpos = [], erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', async (route) => {
    const rota = new URL(route.request().url()).pathname;
    if (rota === '/api/evento') {
      const corpo = route.request().postData() || '{}';
      corpos.push(corpo);
      for (const e of JSON.parse(corpo).eventos || []) eventos.push(e);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 500, json: { ok: false } });
  });
  const de = (nome) => eventos.filter((e) => e.e === nome);
  const esperarEnvio = async () => { for (let i = 0; i < 4; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(250); } };
  return { ctx, page, eventos, corpos, de, erros, esperarEnvio };
}
function dia(n = 0) {
  const d = new Date(); d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// vale para os dois formatos: modo rápido do anúncio (2 botões) e questão normal
async function responder(page, certa) {
  await page.locator('[data-resposta]').first().waitFor();
  const rapido = await page.evaluate((certa) => {
    if (rapidoAtual) { document.querySelectorAll('.rap-btn')[certa ? rapidoAtual.certa : 1 - rapidoAtual.certa].click(); return true; }
    const i = LETRAS.indexOf(atual.gabarito);
    const j = certa ? i : (i + 1) % atual.alternativas.length;
    document.querySelectorAll('.alts .alt')[j].click();
    return false;
  }, certa);
  await page.locator(rapido ? '#rap-fb.show' : '#feedback.show').waitFor();
}
async function semEstouroHorizontal(page) {
  return page.evaluate(() => {
    const larg = document.documentElement.clientWidth;
    const fora = [];
    document.querySelectorAll('#view-inicio *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === 'hidden') return;
      let p = el.parentElement, rolavel = false;
      while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') { rolavel = true; break; } p = p.parentElement; }
      if (!rolavel && (r.right > larg + 1 || r.left < -1)) fora.push(el.tagName + '.' + el.className + ' ' + Math.round(r.right));
    });
    return { larg, scroll: document.documentElement.scrollWidth, fora: fora.slice(0, 5) };
  });
}

// ---------------- 1) MEDIÇÃO ----------------
await caso('medição: questao_respondida (a_/e_ + tema), sessao_iniciada/completa com origem; sem dado pessoal', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=duet_dez&fbclid=XYZ');
  // link de anúncio cai direto na questão; volta ao início para escolher a trilha
  await t.page.locator('[data-resposta]').first().waitFor();
  await t.page.evaluate(() => irPara('inicio'));
  // trilha de Crase: sessão "trilha"
  await t.page.locator('.trail', { hasText: 'Crase' }).first().click();
  await responder(t.page, true);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await responder(t.page, false);
  await t.esperarEnvio();
  const qr = t.de('questao_respondida');
  assert.equal(qr.length, 2, 'um evento por resposta');
  assert.deepEqual(qr.map((e) => e.x), ['a_crase', 'e_crase']);
  assert.deepEqual(qr[0].o, { us: 'instagram', uc: 'duet_dez', src: '' }, 'origem de 1º toque');
  assert.equal(t.de('sessao_iniciada').at(-1).x, 'trilha');
  // tema com acento/espaço vira slug aceito pelo servidor (≤40, [a-z0-9_])
  const x = await t.page.evaluate(() => (true ? 'a_' : '') + slugTema('Concordância verbal').slice(0, 38));
  assert.equal(x, 'a_concordancia_verbal');
  // questão do dia: inicia e completa
  await t.page.evaluate(() => { irPara('inicio'); jogarDia(); });
  await responder(t.page, true);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await t.esperarEnvio();
  assert.ok(t.de('sessao_iniciada').some((e) => e.x === 'dia'));
  assert.ok(t.de('sessao_completa').some((e) => e.x === 'dia'));
  for (const c of t.corpos) {
    assert.ok(!/fbclid|XYZ|@/.test(c), 'nada de fbclid/e-mail no corpo');
    for (const e of JSON.parse(c).eventos) assert.deepEqual(Object.keys(e).sort(), ['e', 'o', 'p', 'x'], 'só evento, origem, plataforma e detalhe');
  }
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('medição: paywall e checkout continuam disparando, com UTM no link (ativação: coberta em e2e-metricas)', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_usuario: { nome: 'Aluno', email: 'aluno.teste@example.com' }, peq_estado: { respondidas: 10, answeredIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } } });
  await t.page.goto(BASE + '/quiz.html?utm_source=bio');
  await t.page.locator('#btn-jogar').click();
  const link = t.page.locator('#quiz-area a[href*="pay.kiwify.com.br/Beender"]').first();
  await link.waitFor();
  const href = await link.getAttribute('href');
  assert.match(href, /utm_source=bio/, 'UTM preservada no checkout');
  await t.page.evaluate(() => { document.addEventListener('click', (e) => e.preventDefault(), { once: true }); document.querySelector('#quiz-area a[href*="pay.kiwify.com.br/Beender"]').click(); });
  await t.esperarEnvio();
  assert.equal(t.de('paywall_visto').length, 1);
  assert.equal(t.de('checkout_clicado').length, 1);
  await t.ctx.close();
});

// ---------------- 3) REVISÃO ESPAÇADA 1/3/7 ----------------
await caso('revisão 1/3/7: errou → amanhã; acerto → 3d → 7d → fixa e sai; erro na revisão reseta', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  const r = await t.page.evaluate(() => {
    const out = {};
    const id = QUESTOES[0].id;
    agendarErro(id); out.erro = { ...estado.revisao[id] };
    out.acerto1 = acertoNaRevisao(id); out.e1 = { ...estado.revisao[id] };
    out.acerto2 = acertoNaRevisao(id); out.e2 = { ...estado.revisao[id] };
    out.acerto3 = acertoNaRevisao(id); out.e3 = estado.revisao[id] || null; out.noCaderno = estado.erradas.includes(id);
    agendarErro(id); acertoNaRevisao(id); agendarErro(id); out.reset = { ...estado.revisao[id] };
    return out;
  });
  assert.deepEqual(r.erro, { n: 0, p: dia(1) });
  assert.equal(r.acerto1, 3); assert.deepEqual(r.e1, { n: 1, p: dia(3) });
  assert.equal(r.acerto2, 7); assert.deepEqual(r.e2, { n: 2, p: dia(7) });
  assert.equal(r.acerto3, 0); assert.equal(r.e3, null); assert.equal(r.noCaderno, false, 'fixou: sai do caderno');
  assert.deepEqual(r.reset, { n: 0, p: dia(1) }, 'erro reseta para 1 dia');
  await t.ctx.close();
});

await caso('migração: caderno antigo (só erradas) vira revisão de hoje, sem perder nada', async () => {
  const ids = [1, 2, 3];
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 3, answeredIds: ids, erradas: ids } } });
  await t.page.goto(BASE + '/quiz.html');
  const rev = await t.page.evaluate(() => estado.revisao);
  for (const id of ids) assert.deepEqual(rev[id], { n: 0, p: dia(0) });
  const card = await t.page.locator('#card-caderno').innerText();
  assert.match(card, /3 questões pra revisar hoje/);
  assert.match(card, /Revisar hoje/);
  // gargalo continua lendo erradas
  assert.deepEqual(await t.page.evaluate(() => estado.erradas), ids);
  await t.ctx.close();
});

await caso('"Revisar hoje": só as do dia, contagem certa, acerto/erro reagendam e revisão não consome limite grátis', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: {
    respondidas: 2, answeredIds: [1, 2, 3, 4],
    erradas: [1, 2, 3, 4],
    revisao: { 1: { n: 0, p: dia(-1) }, 2: { n: 1, p: dia(0) }, 3: { n: 0, p: dia(1) }, 4: { n: 2, p: dia(5) } },
  } } });
  await t.page.goto(BASE + '/quiz.html');
  const card = t.page.locator('#card-caderno');
  await card.waitFor();
  const txt = await card.innerText();
  assert.match(txt, /2 questões pra revisar hoje/);
  assert.match(txt.replace(/\s+/g, ' '), /2 hoje 1 amanhã 1 até 7 dias 4 no caderno/i);
  await t.page.getByRole('button', { name: /Revisar hoje · 2/ }).click();
  assert.equal(await t.page.evaluate(() => sessao.questoes.map((q) => q.id).join(',')), '1,2');
  await responder(t.page, false); // id 1: erro → amanhã
  assert.match(await t.page.locator('#feedback').innerText(), /revisa essa amanhã/);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await responder(t.page, true); // id 2: n1 → n2, 7 dias
  assert.match(await t.page.locator('#feedback').innerText(), /volta em 7 dias/);
  await t.page.getByRole('button', { name: 'Ver resultado' }).click();
  await t.page.getByRole('heading', { name: /Revisão feita: 1 de 2/ }).waitFor();
  const est = await t.page.evaluate(() => ({ r: estado.revisao, resp: estado.respondidas }));
  assert.deepEqual(est.r[1], { n: 0, p: dia(1) });
  assert.deepEqual(est.r[2], { n: 2, p: dia(7) });
  assert.equal(est.resp, 2, 'revisão não consome o limite grátis');
  await t.esperarEnvio();
  assert.ok(t.de('sessao_iniciada').some((e) => e.x === 'revisao'));
  assert.ok(t.de('sessao_completa').some((e) => e.x === 'revisao'));
  assert.equal(t.de('revisao_erros').length, 1);
  // sem nada para hoje: card avisa a próxima data, sem botão
  await t.page.locator('.quiz-head .icon-btn').click();
  assert.match(await card.innerText(), /Revisão de hoje em dia/);
  assert.equal(await card.getByRole('button').count(), 0);
  await t.ctx.close();
});

// ---------------- DECISÃO: "Revisar hoje" aberto + oferta sem bloqueio ----------------
const estadoNoLimite = { respondidas: 10, answeredIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], erradas: [3, 7], revisao: { 3: { n: 0, p: dia(0) }, 7: { n: 1, p: dia(0) } } };
await caso('grátis no limite (10/10) ainda revisa; no fim vê oferta honesta com UTM e ponto revisao_fim', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_usuario: { nome: 'Aluno', email: 'aluno.teste@example.com' }, peq_estado: estadoNoLimite } });
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez&utm_content=reels1');
  await t.page.getByRole('button', { name: /Revisar hoje · 2/ }).click();
  await responder(t.page, true);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await responder(t.page, false);
  await t.page.getByRole('button', { name: 'Ver resultado' }).click();
  const oferta = t.page.locator('.oferta-rev');
  await oferta.waitFor();
  const txt = await oferta.innerText();
  assert.match(txt, /até 10 questões/);
  assert.match(txt, /152 questões comentadas/);
  assert.match(txt, /R\$ 9,90\/mês/);
  // não bloqueia: "Voltar ao início" continua disponível e é o caminho principal
  assert.ok(await t.page.locator('.stack .btn', { hasText: 'Voltar ao início' }).isVisible());
  assert.equal(await t.page.locator('#modal-meta.show, .modal.show').count(), 0, 'oferta não é modal');
  const href = await oferta.locator('a').getAttribute('href');
  assert.match(href, /^https:\/\/pay\.kiwify\.com\.br\/Beender\?/, 'checkout do Plano Gabarite (não o Essencial)');
  assert.match(href, /utm_source=instagram/); assert.match(href, /utm_campaign=dez/);
  assert.equal(await t.page.evaluate(() => estado.respondidas), 10, 'revisão não consome limite');
  await t.page.evaluate(() => { document.addEventListener('click', (e) => e.preventDefault(), { once: true }); document.querySelector('.oferta-rev a').click(); });
  await t.esperarEnvio();
  assert.equal(t.de('oferta_vista').length, 1); assert.equal(t.de('oferta_vista')[0].x, 'revisao_fim');
  const ck = t.de('checkout_clicado');
  assert.equal(ck.length, 1); assert.equal(ck[0].x, 'revisao_fim', 'ponto de clique não é apagado pelo utm_content do anúncio');
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('assinante não vê oferta no fim da revisão', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_plano: 'premium', peq_usuario: { nome: 'Aluno', email: 'aluno.teste@example.com' }, peq_estado: estadoNoLimite } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.getByRole('button', { name: /Revisar hoje · 2/ }).click();
  await responder(t.page, true);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await responder(t.page, true);
  await t.page.getByRole('button', { name: 'Ver resultado' }).click();
  await t.page.getByRole('heading', { name: /Revisão de hoje: 2 de 2/ }).waitFor();
  assert.equal(await t.page.locator('.oferta-rev').count(), 0);
  await t.esperarEnvio();
  assert.equal(t.de('oferta_vista').length, 0);
  await t.ctx.close();
});

await caso('oferta cabe em 360px no Instagram sem estouro', async () => {
  const t = await pagina({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: UA_INSTAGRAM }, storage: { peq_onboarding: '1', peq_estado: { ...estadoNoLimite, respondidas: 2, answeredIds: [3, 7] } } });
  await t.page.goto(BASE + '/quiz.html');
  // Instagram com questão grátis sobrando cai direto na questão; volta ao início
  await t.page.locator('[data-resposta]').first().waitFor();
  await t.page.evaluate(() => irPara('inicio'));
  await t.page.getByRole('button', { name: /Revisar hoje · 2/ }).click();
  await responder(t.page, true); await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click(); await responder(t.page, true);
  await t.page.getByRole('button', { name: 'Ver resultado' }).click();
  await t.page.locator('.oferta-rev').waitFor();
  assert.match(await t.page.locator('.oferta-rev').innerText(), /Sem conta você treina com 3 questões \(com conta grátis, 10\)/, 'limite real sem conta (Instagram/anúncio: 3)');
  const w = await t.page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(w <= 360, 'estouro horizontal: ' + w);
  const b = await t.page.locator('.oferta-rev a').boundingBox();
  assert.ok(b.height >= 44 && b.x >= 0 && b.x + b.width <= 360);
  await t.page.screenshot({ path: `${process.env.SHOTS || '/tmp'}/duet-oferta-360.png`, fullPage: true }).catch(() => {});
  await t.ctx.close();
});

// ---------------- 4) META DIÁRIA + SEQUÊNCIA ----------------
await caso('meta 5 padrão: anel, chama, escudo e celebração 1x ao fechar (fecha com Esc, não bloqueia)', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 0, answeredIds: [], todayDate: dia(0), todayCount: 4, streak: 3, lastDay: dia(0) } } });
  await t.page.goto(BASE + '/quiz.html');
  assert.equal(await t.page.evaluate(() => metaDiaria()), 5, 'meta padrão 5');
  const linha = (await t.page.locator('#stats-inicio').innerText()).replace(/\s+/g, ' ');
  assert.match(linha, /3 dias seguidos/);
  assert.match(linha, /Ativo escudo/);
  assert.equal(await t.page.locator('#stats-inicio .stat.ok').count(), 1, 'chama acesa com sequência');
  assert.match(await t.page.locator('#nivel-sub').innerText(), /4 de 5/);
  assert.equal(await t.page.locator('#ring-num').innerText(), '80%');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page, true);
  await t.page.locator('#modal-meta.show').waitFor();
  const m = await t.page.locator('#modal-meta').innerText();
  assert.match(m, /Meta do dia fechada/);
  assert.match(m, /5 questões hoje/);
  assert.match(m, /parar por aqui/, 'sem pressão para continuar');
  await t.page.keyboard.press('Escape');
  assert.equal(await t.page.locator('#modal-meta.show').count(), 0);
  await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  await responder(t.page, true);
  await t.page.waitForTimeout(1200);
  assert.equal(await t.page.locator('#modal-meta.show').count(), 0, 'só 1x por dia');
  await t.page.locator('.quiz-head .icon-btn').click();
  assert.match(await t.page.locator('#nivel-sub').innerText(), /Meta do dia batida/);
  assert.equal(await t.page.locator('#view-inicio .ring.done').count(), 1);
  assert.equal(await t.page.locator('#ring-num').innerText(), '100%');
  await t.ctx.close();
});

await caso('escudo usado na semana aparece apagado, "volta na segunda"', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.evaluate(() => { estado.escudoUsadoSemana = chaveSemana(); salvar(); renderInicio(); });
  assert.match(await t.page.locator('#tile-escudo').innerText(), /Usado\s+volta na segunda/);
  assert.equal(await t.page.locator('#tile-escudo.off').count(), 1);
  await t.ctx.close();
});

// ---------------- PAINEL ----------------
await caso('painel: questões por tema (% acerto) e sessões por modo, a partir de agregados', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.route('**/api/metricas**', (r) => r.fulfill({ json: { ok: true, dias: 30, funil: [], porDia: [], porOrigem: [], assinaturas: [], contas: [],
    porDetalhe: [
      { evento: 'questao_respondida', plataforma: 'android', detalhe: 'a_crase', total: 6 },
      { evento: 'questao_respondida', plataforma: 'inapp', detalhe: 'e_crase', total: 4 },
      { evento: 'questao_respondida', plataforma: 'android', detalhe: 'e_concordancia_verbal', total: 3 },
      { evento: 'sessao_iniciada', plataforma: 'android', detalhe: 'revisao', total: 4 },
      { evento: 'sessao_completa', plataforma: 'android', detalhe: 'revisao', total: 3 },
      { evento: 'oferta_vista', plataforma: 'android', detalhe: 'revisao_fim', total: 8 },
      { evento: 'checkout_clicado', plataforma: 'android', detalhe: 'revisao_fim', total: 2 },
    ] } }));
  await page.goto(BASE + '/metricas.html');
  await page.getByLabel('Token do painel').fill('tok-teste');
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByRole('heading', { name: /Questões respondidas por tema/ }).waitFor();
  const texto = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert.match(texto, /13 respostas no período · 46% de acerto/);
  assert.match(texto, /crase 10 6 4 60%/);
  assert.match(texto, /concordancia verbal 3 0 3 0%/);
  assert.match(texto, /revisao 4 3 75%/);
  assert.match(texto, /revisao_fim 8 2 25%/);
  await ctx.close();
});

// ---------------- MOBILE 360–430 + INSTAGRAM ----------------
for (const [nome, opts] of [
  ['360px', { device: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } }],
  ['390px iPhone', { device: devices['iPhone 13'] }],
  ['430px', { device: { ...devices['Pixel 7'], viewport: { width: 430, height: 900 } } }],
  ['Instagram in-app 360px', { device: { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: UA_INSTAGRAM } }],
]) {
  await caso(`mobile ${nome}: início com Revisar hoje + meta sem estouro; celebração cabe na tela`, async () => {
    const t = await pagina({ ...opts, storage: { peq_onboarding: '1', peq_estado: {
      respondidas: 4, answeredIds: [1, 2, 3, 4], erradas: [1, 2, 3], todayDate: dia(0), todayCount: 4, streak: 12, lastDay: dia(0),
      revisao: { 1: { n: 0, p: dia(0) }, 2: { n: 1, p: dia(1) }, 3: { n: 2, p: dia(6) } } } } });
    await t.page.goto(BASE + '/quiz.html');
    await t.page.locator('#card-caderno').waitFor();
    const r = await semEstouroHorizontal(t.page);
    assert.ok(r.scroll <= r.larg, `rolagem horizontal ${r.scroll} > ${r.larg}`);
    assert.deepEqual(r.fora, []);
    // botão de jogar continua no 1º viewport (regra do PR de visual mobile)
    const jogar = await t.page.locator('#btn-jogar').boundingBox();
    assert.ok(jogar.y + jogar.height <= t.page.viewportSize().height, 'Jogar fora do 1º viewport');
    // chips da celebração não quebram em pedaços ilegíveis
    await t.page.evaluate(() => celebrarMeta());
    const alturas = await t.page.locator('#modal-meta .chip-meta').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    assert.ok(alturas.every((h) => h <= 40), 'chip quebrou: ' + alturas);
    await t.page.evaluate(() => fecharMeta());
    const btn = await t.page.getByRole('button', { name: /Revisar hoje · 1/ }).boundingBox();
    assert.ok(btn && btn.height >= 44, 'botão com área de toque ≥ 44px');
    await t.page.evaluate(() => celebrarMeta());
    const box = await t.page.locator('#modal-meta .box').boundingBox();
    const vp = t.page.viewportSize();
    assert.ok(box.x >= 0 && box.x + box.width <= vp.width + 1, 'modal cabe na largura');
    const cont = await t.page.getByRole('button', { name: 'Continuar', exact: true }).boundingBox();
    assert.ok(cont.y + cont.height <= vp.height, 'botão Continuar visível sem rolar');
    await t.page.screenshot({ path: `${process.env.SHOTS || '/tmp'}/duet-${nome.replace(/\W+/g, '-')}.png` }).catch(() => {});
    assert.deepEqual(t.erros, []);
    await t.ctx.close();
  });
}

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
