// E2E: "Comece pelo que mais te trava" (card de gargalo no Início).
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-trilhas.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 5).join(' | ')]); }
}
async function pagina(estado, device = devices['Pixel 7'], extra = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.addInitScript(([e, x]) => {
    if (sessionStorage.getItem('__init')) return; sessionStorage.setItem('__init', '1');
    localStorage.setItem('peq_onboarding', '1');
    if (e) localStorage.setItem('peq_estado', JSON.stringify(e));
    for (const [k, v] of Object.entries(x)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [estado, extra]);
  const page = await ctx.newPage();
  const eventos = [], erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', async (r) => {
    if (new URL(r.request().url()).pathname === '/api/evento') for (const e of JSON.parse(r.request().postData() || '{}').eventos || []) eventos.push(e);
    return r.fulfill({ json: { ok: true } });
  });
  await page.goto(BASE + '/quiz.html');
  return { ctx, page, eventos, erros };
}
// ids reais por tema, lidos do próprio app
async function idsPorTema(page) { return page.evaluate(() => { const m = {}; QUESTOES.forEach((q) => (m[q.tema] ||= []).push(q.id)); return m; }); }

await caso('aluno novo: sem card de gargalo (nada inventado)', async () => {
  const t = await pagina(null);
  assert.equal(await t.page.locator('#card-gargalo').isHidden(), true);
  assert.equal(await t.page.locator('.gargalo-selo').count(), 0);
  await t.ctx.close();
});

await caso('1 erro só: ainda não aponta gargalo', async () => {
  const b = await pagina(null); const ids = await idsPorTema(b.page); await b.ctx.close();
  const t = await pagina({ respondidas: 2, acertos: 1, answeredIds: [ids.Crase[0], ids['Vírgula'][0]], erradas: [ids.Crase[0]] });
  assert.equal(await t.page.locator('#card-gargalo').isHidden(), true);
  await t.ctx.close();
});

await caso('tema com mais erros pendentes vira o gargalo; card, selo na trilha e botão levam à trilha', async () => {
  const b = await pagina(null); const ids = await idsPorTema(b.page); await b.ctx.close();
  const cr = ids.Crase.slice(0, 3), vg = ids['Vírgula'].slice(0, 2), cv = ids['Concordância verbal'].slice(0, 1);
  const t = await pagina({ xp: 40, respondidas: 6, acertos: 0, answeredIds: [...cr, ...vg, ...cv], erradas: [...cr, ...vg, ...cv] }, devices['Pixel 7'], { peq_usuario: { nome: 'Teste', email: 'teste@example.com' } });
  const card = t.page.locator('#card-gargalo');
  await card.waitFor();
  const txt = await card.innerText();
  assert.match(txt, /Comece pelo que mais te trava: Crase/);
  assert.match(txt, /3 erros/);
  assert.match(txt, new RegExp(`mais ${ids.Crase.length - 3} questões novas`));
  assert.ok(!/garant|aprova/i.test(txt), 'sem promessa');
  assert.equal(await t.page.locator('.trail[data-tema="Crase"] .gargalo-selo').count(), 1);
  assert.equal(await t.page.locator('.gargalo-selo').count(), 1);
  const btn = card.getByRole('button', { name: 'Treinar Crase' });
  const caixa = await btn.boundingBox();
  assert.ok(caixa.height >= 44, 'alvo de toque ' + caixa.height);
  await btn.click();
  await t.page.locator('.question').waitFor();
  assert.match(await t.page.locator('#view-quiz').innerText(), /Crase/);
  const q = await t.page.evaluate(() => atual && atual.tema);
  assert.equal(q, 'Crase', 'abre questão nova do tema');
  await t.page.evaluate(() => enviarEventos()); await t.page.waitForTimeout(300);
  const ev = t.eventos.filter((e) => e.e === 'gargalo_treino');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].x, 'crase', 'tema normalizado, sem dado pessoal');
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('empate: vence o tema com menos progresso; trilha já completa não é sugerida', async () => {
  const b = await pagina(null); const ids = await idsPorTema(b.page); await b.ctx.close();
  const fl = ids['Funções da linguagem'];      // 3 questões: completa
  const cr = ids.Crase.slice(0, 2);
  const vg = ids['Vírgula'].slice(0, 4);       // 2 erros, mais progresso que Crase
  const erradas = [...fl, cr[0], cr[1], vg[0], vg[1]];
  const t = await pagina({ respondidas: 9, answeredIds: [...fl, ...cr, ...vg], erradas }, devices['iPhone 13']);
  await t.page.locator('#card-gargalo').waitFor();
  assert.match(await t.page.locator('#card-gargalo h2').innerText(), /Crase$/);
  await t.ctx.close();
});

await caso('revisar erros tira o tema do gargalo quando cai abaixo de 2', async () => {
  const b = await pagina(null); const ids = await idsPorTema(b.page); await b.ctx.close();
  const cr = ids.Crase.slice(0, 2);
  const t = await pagina({ respondidas: 2, answeredIds: cr, erradas: cr });
  await t.page.locator('#card-gargalo').waitFor();
  await t.page.evaluate((id) => { estado.erradas = estado.erradas.filter((x) => x !== id); salvar(); renderInicio(); }, cr[0]);
  assert.equal(await t.page.locator('#card-gargalo').isHidden(), true);
  await t.ctx.close();
});

await caso('grátis no limite: botão leva ao paywall normal (sem burlar limite)', async () => {
  const b = await pagina(null); const ids = await idsPorTema(b.page); await b.ctx.close();
  const cr = ids.Crase.slice(0, 2);
  const t = await pagina({ respondidas: 2, answeredIds: cr, erradas: cr });
  await t.page.locator('#card-gargalo').getByRole('button').click();
  await t.page.waitForTimeout(400);
  assert.equal(await t.page.locator('.question').count(), 0, 'não pode abrir questão além do limite grátis');
  assert.match(await t.page.locator('#view-quiz').innerText(), /Você já fez 2 questões grátis/);
  await t.ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
