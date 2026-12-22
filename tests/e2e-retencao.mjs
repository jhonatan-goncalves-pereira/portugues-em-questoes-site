// E2E do sprint de retenção (dez/2026): missão "5 de crase" (só assinante),
// "Qual banca você estuda?", contador de dias seguidos no topo e caderno de
// erros 1/3/7 com o calendário andando. API simulada, dados fictícios, nada de cliente real.
//   python3 -m http.server 8765 --bind 127.0.0.1 &
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-retencao.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const SHOTS = process.env.SHOTS || '/tmp';

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
// relogio: data/hora fixa (para simular "amanhã", "daqui a 3 dias"...)
async function pagina({ device = devices['Pixel 7'], storage, relogio } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, storage);
  const page = await ctx.newPage();
  if (relogio) await page.clock.setFixedTime(new Date(relogio));
  const eventos = [], erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', async (route) => {
    const rota = new URL(route.request().url()).pathname;
    if (rota === '/api/evento') {
      for (const e of JSON.parse(route.request().postData() || '{}').eventos || []) eventos.push(e);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 500, json: { ok: false } }); // sem servidor: estado local manda
  });
  const de = (nome, x) => eventos.filter((e) => e.e === nome && (x === undefined || e.x === x));
  const esperarEnvio = async () => { for (let i = 0; i < 4; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(250); } };
  return { ctx, page, eventos, de, erros, esperarEnvio };
}
async function responder(page, certa) {
  await page.locator('[data-resposta]').first().waitFor();
  await page.evaluate((certa) => {
    const i = LETRAS.indexOf(atual.gabarito);
    document.querySelectorAll('.alts .alt')[certa ? i : (i + 1) % atual.alternativas.length].click();
  }, certa);
  await page.locator('#feedback.show').waitFor();
}
// botão anima ao aparecer (Playwright pode travar em "stable"): foco + Enter aciona o mesmo botão
const proxima = async (page) => { const b = page.locator('#feedback.show > .btn'); await b.focus(); await page.keyboard.press('Enter'); };
const PREMIUM = { peq_onboarding: '1', peq_plano: 'premium', peq_usuario: { nome: 'Assinante', email: 'assinante.teste@example.com' } };
const ESTADO_BASE = { respondidas: 12, acertos: 8, xp: 90, answeredIds: [1, 3, 4, 6, 7, 8, 9, 11, 12, 14, 15, 17], conquistas: [] };

// ---------------- 1) Missão "5 de crase" (só assinante) ----------------
await caso('missão: assinante vê "Faça hoje 5 questões de crase" ao abrir; faz as 5 (todas de crase, novas primeiro); card some no dia', async () => {
  const t = await pagina({ storage: { ...PREMIUM, peq_estado: ESTADO_BASE } });
  await t.page.goto(BASE + '/quiz.html');
  const card = t.page.locator('#card-missao');
  await card.waitFor();
  assert.match(await card.innerText(), /Faça hoje 5 questões de crase/);
  assert.match(await card.innerText(), /5 questões que você ainda não fez/);
  // o card vem antes da questão do dia (primeira coisa depois do botão Jogar)
  assert.ok(await t.page.evaluate(() => document.getElementById('card-missao').compareDocumentPosition(document.getElementById('card-dia')) & Node.DOCUMENT_POSITION_FOLLOWING));
  await t.page.screenshot({ path: `${SHOTS}/missao-card.png` }).catch(() => {});
  await card.getByRole('button', { name: 'Começar · 5 de crase' }).click();
  const temas = [];
  for (let i = 1; i <= 5; i++) {
    await t.page.locator('.question').waitFor();
    assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão ' + i + ' de 5');
    temas.push(await t.page.evaluate(() => [atual.tema, estado.answeredIds.includes(atual.id)]));
    await responder(t.page, i !== 2); // erra a 2ª
    await proxima(t.page);
  }
  assert.ok(temas.every(([tema, feita]) => tema === 'Crase' && !feita), 'só crase, e as não feitas primeiro: ' + JSON.stringify(temas));
  await t.page.getByRole('heading', { name: 'Missão de hoje feita: 4 de 5 em crase' }).waitFor();
  assert.match(await t.page.locator('#quiz-area').innerText(), /errou foram para o caderno e voltam amanhã/);
  const e = await t.page.evaluate(() => ({ r: estado.respondidas, err: estado.erradas.length, f: estado.missaoFeita === hoje() }));
  assert.deepEqual(e, { r: 17, err: 1, f: true }, 'conta no progresso e erro vai ao caderno');
  await t.page.locator('#quiz-area .btn-primary', { hasText: 'Voltar ao início' }).click();
  assert.equal(await t.page.locator('#card-missao').isHidden(), true, 'feita hoje: some');
  await t.esperarEnvio();
  assert.equal(t.de('missao_vista', 'crase').length, 1);
  assert.equal(t.de('sessao_iniciada', 'missao_crase').length, 1);
  assert.equal(t.de('sessao_completa', 'missao_crase').length, 1);
  assert.ok(t.eventos.every((ev) => !JSON.stringify(ev).includes('@')), 'sem dado pessoal');
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('missão: grátis (com ou sem conta) NÃO vê o card; assinante que toca "Hoje não" não vê de novo hoje, mas vê amanhã', async () => {
  for (const storage of [{ peq_onboarding: '1', peq_estado: ESTADO_BASE }, { peq_onboarding: '1', peq_usuario: { nome: 'G', email: 'gratis.teste@example.com' }, peq_estado: ESTADO_BASE }]) {
    const g = await pagina({ storage });
    await g.page.goto(BASE + '/quiz.html');
    await g.page.locator('#btn-jogar').waitFor();
    assert.equal(await g.page.locator('#card-missao').isHidden(), true, 'grátis não vê');
    await g.ctx.close();
  }
  const t = await pagina({ storage: { ...PREMIUM, peq_estado: ESTADO_BASE }, relogio: '2026-12-23T10:00:00' });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#card-missao').getByRole('button', { name: 'Hoje não' }).click();
  assert.equal(await t.page.locator('#card-missao').isHidden(), true);
  await t.page.reload();
  await t.page.locator('#btn-jogar').waitFor();
  assert.equal(await t.page.locator('#card-missao').isHidden(), true, 'dispensou hoje: não volta hoje');
  await t.page.clock.setFixedTime(new Date('2026-12-24T09:00:00'));
  await t.page.reload();
  await t.page.locator('#card-missao').waitFor();
  await t.ctx.close();
});

await caso('missão: quem já fez todas as de crase revisa começando pelas que errou; card diz que é revisão', async () => {
  const crase = await (async () => { const p = await pagina(); await p.page.goto(BASE + '/quiz.html'); const ids = await p.page.evaluate(() => QUESTOES.filter((q) => q.tema === 'Crase').map((q) => q.id)); await p.ctx.close(); return ids; })();
  const errada = crase[4];
  const t = await pagina({ storage: { ...PREMIUM, peq_estado: { ...ESTADO_BASE, respondidas: crase.length, answeredIds: crase, erradas: [errada], revisao: {} } } });
  await t.page.goto(BASE + '/quiz.html');
  assert.match(await t.page.locator('#card-missao').innerText(), /Revisão das que você já fez, começando pelas que errou/);
  await t.page.locator('#card-missao').getByRole('button', { name: 'Começar · 5 de crase' }).click();
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.evaluate(() => atual.id), errada);
  await t.ctx.close();
});

// ---------------- 2) "Qual banca você estuda?" ----------------
await caso('banca: não aparece para quem nunca respondeu; depois da 1ª aparece com Cebraspe/FGV/FCC/Outra; escolha some, fica no aparelho e vai como contagem anônima 1x', async () => {
  const novo = await pagina({ storage: { peq_onboarding: '1' } });
  await novo.page.goto(BASE + '/quiz.html');
  await novo.page.locator('#btn-jogar').waitFor();
  assert.equal(await novo.page.locator('#card-banca').isHidden(), true, '0 respondidas: não pergunta');
  await novo.ctx.close();
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 1, answeredIds: [1] } } });
  await t.page.goto(BASE + '/quiz.html');
  const card = t.page.locator('#card-banca');
  await card.getByRole('heading', { name: 'Qual banca você estuda?' }).waitFor();
  assert.deepEqual(await card.locator('.banca-ops .btn').allInnerTexts(), ['Cebraspe', 'FGV', 'FCC', 'Outra']);
  for (const b of await card.locator('.banca-ops .btn').all()) assert.ok((await b.boundingBox()).height >= 48, 'botão grande');
  assert.doesNotMatch(await card.innerText(), /personaliz|suas questões|para você/i, 'sem prometer personalização que não existe');
  await t.page.screenshot({ path: `${SHOTS}/banca-card.png` }).catch(() => {});
  await card.getByRole('button', { name: 'FGV' }).click();
  assert.equal(await card.isHidden(), true);
  assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_banca')), 'fgv');
  await t.page.reload(); await t.page.locator('#btn-jogar').waitFor();
  assert.equal(await t.page.locator('#card-banca').isHidden(), true, 'não pergunta de novo');
  await t.page.evaluate(() => escolherBanca('cebraspe')); // nem por chamada direta conta 2x
  await t.esperarEnvio();
  assert.deepEqual(t.de('banca_escolhida').map((e) => e.x), ['fgv'], '1x por aparelho');
  assert.ok(t.eventos.every((ev) => !JSON.stringify(ev).includes('@')), 'sem dado pessoal');
  await t.page.evaluate(() => escolherBanca('<script>'));
  assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_banca')), 'cebraspe', 'valor fora da lista é ignorado');
  await t.ctx.close();
});

await caso('banca: "Prefiro não responder" esconde por 7 dias e volta depois; nunca aparece no modo rápido do anúncio', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 3, answeredIds: [1, 2, 3] } }, relogio: '2026-12-23T10:00:00' });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#card-banca').getByRole('button', { name: 'Prefiro não responder' }).click();
  assert.equal(await t.page.locator('#card-banca').isHidden(), true);
  await t.page.clock.setFixedTime(new Date('2026-12-29T10:00:00')); await t.page.reload(); await t.page.locator('#btn-jogar').waitFor();
  assert.equal(await t.page.locator('#card-banca').isHidden(), true, '6 dias depois: ainda não');
  await t.page.clock.setFixedTime(new Date('2026-12-31T10:00:00')); await t.page.reload();
  await t.page.locator('#card-banca').waitFor();
  await t.ctx.close();
  const a = await pagina({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 560 } }, storage: { peq_onboarding: '1', peq_estado: { respondidas: 1, answeredIds: [152] } } });
  await a.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=peq_app_v2');
  await a.page.locator('.rap-btn').first().waitFor();
  assert.equal(await a.page.locator('#card-banca').isVisible(), false, 'modo rápido: sem banca');
  await a.ctx.close();
});

await caso('painel: distribuição "Qual banca você estuda?" com respostas e %', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.route('**/api/metricas**', (r) => r.fulfill({ json: { ok: true, dias: 90, funil: [{ evento: 'app_aberto', total: 50 }], porDia: [], porOrigem: [], assinaturas: [], contas: [],
    porDetalhe: [{ evento: 'banca_escolhida', plataforma: 'inapp', detalhe: 'cebraspe', total: 5 }, { evento: 'banca_escolhida', plataforma: 'android', detalhe: 'cebraspe', total: 1 },
      { evento: 'banca_escolhida', plataforma: 'android', detalhe: 'fgv', total: 3 }, { evento: 'banca_escolhida', plataforma: 'ios', detalhe: 'outra', total: 1 }] } }));
  await page.goto(BASE + '/metricas.html');
  await page.getByLabel('Token do painel').fill('tok-ficticio');
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByRole('heading', { name: 'Qual banca você estuda?' }).waitFor();
  const txt = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  assert.match(txt, /Qual banca você estuda\?.*Banca Respostas % Cebraspe 6 60% FGV 3 30% FCC 0 0% Outra 1 10% Total 10 100%/);
  await ctx.close();
});

// ---------------- 3) Contador de dias seguidos no topo ----------------
const HOJE = '2026-12-23T10:00:00'; // quarta-feira
async function topo(storage, relogio = HOJE) {
  const t = await pagina({ storage: { peq_onboarding: '1', ...storage }, relogio });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').waitFor();
  const r = await t.page.evaluate(() => {
    const p = document.getElementById('pill-streak');
    return { num: document.getElementById('streak-num').textContent, txt: document.getElementById('streak-txt').textContent,
      hoje: p.classList.contains('hoje'), pend: p.classList.contains('pendente'), leitor: p.innerText + '|' + document.getElementById('streak-sr').textContent, tile: document.getElementById('stat-streak').textContent };
  });
  return { t, r };
}
await caso('dias seguidos: novo = 0 dias; jogou hoje = destaque; jogou ontem = mantém e pede 1 questão hoje', async () => {
  let { t, r } = await topo({});
  assert.deepEqual([r.num, r.txt, r.hoje, r.pend], ['0', 'dias', false, false]);
  assert.match(r.leitor, /Responda 1 questão hoje para começar/);
  await t.ctx.close();
  ({ t, r } = await topo({ peq_estado: { streak: 4, lastDay: '2026-12-23', respondidas: 9, answeredIds: [1] } }));
  assert.deepEqual([r.num, r.txt, r.hoje, r.pend, r.tile], ['4', 'dias', true, false, '4']);
  assert.match(r.leitor, /dias seguidos\. Você já jogou hoje/);
  await t.ctx.close();
  ({ t, r } = await topo({ peq_estado: { streak: 1, lastDay: '2026-12-22', respondidas: 2, answeredIds: [1] } }));
  assert.deepEqual([r.num, r.txt, r.hoje, r.pend], ['1', 'dia', false, true]);
  assert.match(r.leitor, /1 questão hoje para manter/);
  await t.ctx.close();
});
await caso('dias seguidos: parou há 3+ dias mostra 0 (antes mostrava o número velho); pulou 1 dia com escudo mantém; sem escudo zera', async () => {
  let { t, r } = await topo({ peq_estado: { streak: 7, lastDay: '2026-12-19', respondidas: 20, answeredIds: [1] } });
  assert.deepEqual([r.num, r.tile], ['0', '0'], 'sequência quebrada não aparece como viva');
  assert.equal(await t.page.evaluate(() => estado.streak), 7, 'só exibição: estado e sincronização intactos');
  // ao responder hoje, recomeça em 1
  await t.page.evaluate(() => { registrarDia(); renderTopo(); });
  assert.equal(await t.page.locator('#streak-num').innerText(), '1');
  await t.ctx.close();
  ({ t, r } = await topo({ peq_estado: { streak: 5, lastDay: '2026-12-21', respondidas: 20, answeredIds: [1] } }));
  assert.equal(r.num, '5', 'pulou ontem, escudo da semana disponível: ainda salva');
  await t.ctx.close();
  const semana = await (async () => { const p = await pagina({ relogio: HOJE }); await p.page.goto(BASE + '/quiz.html'); const k = await p.page.evaluate(() => chaveSemana()); await p.ctx.close(); return k; })();
  ({ t, r } = await topo({ peq_estado: { streak: 5, lastDay: '2026-12-21', escudoUsadoSemana: semana, respondidas: 20, answeredIds: [1] } }));
  assert.equal(r.num, '0', 'escudo já usado: zera');
  await t.ctx.close();
});
await caso('dias seguidos: cabe no topo em 360px (nada cortado nem sobreposto)', async () => {
  const t = await pagina({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 640 } }, storage: { peq_onboarding: '1', peq_estado: { streak: 12, lastDay: '2026-12-23', xp: 1240, respondidas: 40, answeredIds: [1] } }, relogio: HOJE });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').waitFor();
  const g = await t.page.evaluate(() => {
    const b = (id) => document.getElementById(id).getBoundingClientRect();
    const pill = document.getElementById('pill-streak').getBoundingClientRect(), xp = document.querySelector('.pill.xp').getBoundingClientRect(), logo = document.querySelector('.logo').getBoundingClientRect();
    return { pillR: pill.right, xpL: xp.left, xpR: xp.right, logoR: logo.right, pillL: pill.left, w: innerWidth, txt: document.getElementById('streak-num').innerText + ' ' + document.getElementById('streak-txt').innerText, alturaPill: pill.height };
  });
  assert.equal(g.txt, '12 dias');
  assert.ok(g.pillR <= g.xpL && g.logoR <= g.pillL + 1 && g.xpR <= g.w, JSON.stringify(g));
  await t.page.screenshot({ path: `${SHOTS}/topo-dias.png`, clip: { x: 0, y: 0, width: 360, height: 90 } }).catch(() => {});
  await t.ctx.close();
});

// ---------------- 4) Caderno de erros 1/3/7, com o calendário andando ----------------
// Jornada real na UI (sem chamar agendarErro direto): erra no quiz → volta
// amanhã → acerta → 3 dias → acerta → 7 dias → acerta → sai do caderno.
async function irParaDia(t, data) { await t.page.clock.setFixedTime(new Date(data + 'T09:00:00')); await t.page.reload(); await t.page.locator('#btn-jogar').waitFor(); }
async function cardCaderno(t) { const el = t.page.locator('#card-caderno'); return (await el.isHidden()) ? null : (await el.innerText()).replace(/\s+/g, ' '); }
async function revisarUma(t, certa) {
  await t.page.locator('#card-caderno').getByRole('button', { name: /Revisar hoje/ }).click();
  await responder(t.page, certa);
  const fb = (await t.page.locator('#feedback.show').innerText()).replace(/\s+/g, ' ');
  await proxima(t.page);
  await t.page.locator('#quiz-area .btn-ghost', { hasText: 'Voltar ao início' }).click();
  await t.page.locator('#btn-jogar').waitFor();
  return fb;
}
await caso('caderno 1/3/7: erra no quiz (dia 0) → revisa no dia 1 → dia 4 → dia 11 → sai; nada aparece antes da hora; sobrevive a reload', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_usuario: { nome: 'Aluno', email: 'aluno.teste@example.com' } }, relogio: '2026-12-01T09:00:00' });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page, false); // ERRA no quiz normal
  const id = await t.page.evaluate(() => atual.id);
  await proxima(t.page);
  await irParaDia(t, '2026-12-01');
  let c = await cardCaderno(t);
  assert.match(c, /Próxima revisão amanhã/, 'dia 0: não cobra no mesmo dia');
  assert.match(c, /0 hoje 1 amanhã 0 até 7 dias 1 no caderno/);
  // dia 1: aparece
  await irParaDia(t, '2026-12-02');
  assert.match(await cardCaderno(t), /1 questão pra revisar hoje/);
  let fb = await revisarUma(t, true);
  assert.match(fb, /volta em 3 dias/);
  assert.deepEqual(await t.page.evaluate((id) => estado.revisao[id], id), { n: 1, p: '2026-12-05' });
  // dias 2, 3 e 4 (antes do 3º dia) não cobram; dia 5 (= +3) cobra
  for (const d of ['2026-12-03', '2026-12-04']) { await irParaDia(t, d); assert.doesNotMatch(await cardCaderno(t), /pra revisar hoje/, d); }
  await irParaDia(t, '2026-12-05');
  assert.match(await cardCaderno(t), /1 questão pra revisar hoje/);
  fb = await revisarUma(t, true);
  assert.match(fb, /volta em 7 dias/);
  assert.deepEqual(await t.page.evaluate((id) => estado.revisao[id], id), { n: 2, p: '2026-12-12' });
  await irParaDia(t, '2026-12-11'); assert.doesNotMatch(await cardCaderno(t), /pra revisar hoje/, 'dia 6 de 7: ainda não');
  await irParaDia(t, '2026-12-12');
  assert.match(await cardCaderno(t), /1 questão pra revisar hoje/);
  fb = await revisarUma(t, true);
  assert.match(fb, /fixou! Saiu do caderno/);
  assert.equal(await cardCaderno(t), null, 'caderno vazio: card some');
  assert.deepEqual(await t.page.evaluate(() => [estado.erradas.length, Object.keys(estado.revisao).length]), [0, 0]);
  await t.esperarEnvio();
  assert.equal(t.de('sessao_iniciada', 'revisao').length, 3);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});
await caso('caderno: erro NA revisão volta para 1 dia; erro no modo rápido do anúncio também entra no caderno', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 3, answeredIds: [1, 2, 3], erradas: [2], revisao: { 2: { n: 2, p: '2026-12-12' } } } }, relogio: '2026-12-12T09:00:00' });
  await t.page.goto(BASE + '/quiz.html');
  const fb = await revisarUma(t, false);
  assert.doesNotMatch(fb, /volta em/);
  assert.deepEqual(await t.page.evaluate(() => estado.revisao[2]), { n: 0, p: '2026-12-13' }, 'reset: volta amanhã');
  await irParaDia(t, '2026-12-13');
  assert.match(await cardCaderno(t), /1 questão pra revisar hoje/);
  await t.ctx.close();
  const a = await pagina({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 560 } }, relogio: '2026-12-12T09:00:00' });
  await a.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=peq_app_v2');
  await a.page.locator('.rap-btn').first().waitFor();
  await a.page.evaluate(() => document.querySelectorAll('.rap-btn')[1 - rapidoAtual.certa].click()); // erra a 1ª
  await a.page.locator('#rap-fb.show').waitFor();
  assert.deepEqual(await a.page.evaluate(() => [estado.erradas, estado.revisao[152]]), [[152], { n: 0, p: '2026-12-13' }]);
  await a.ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
