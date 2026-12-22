// E2E PONTA A PONTA da oferta do e-book (Plano Essencial) após a 5ª questão,
// com APIs REAIS (api/*.js) e Postgres LOCAL. A página de vendas externa é
// simulada (route) — nada sai para a internet. Dados fictícios.
//   TEST_DATABASE_URL=postgres://... NODE_PATH=$(npm root -g) \
//     node --import ./tests/registrar-loader.mjs tests/e2e-ebook.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { subirServidor } from './servidor-local.mjs';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
process.env.METRICAS_TOKEN = 'token-e2e-com-mais-de-32-caracteres-123';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const _db = await import('../api/_db.js');
const { BASE, fechar } = await subirServidor(['cadastro', 'progresso', 'evento', 'metricas']);
const UA_INSTAGRAM = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0 Android';
const PAGINA = 'https://questoes-portugues.vercel.app/';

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
function dia(n = 0) {
  const d = new Date(); d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
async function aparelho({ device = devices['Pixel 7'], storage = {} } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  // página de vendas simulada: registra a URL pedida
  const vendas = [];
  await ctx.route('https://questoes-portugues.vercel.app/**', (r) => { vendas.push(r.request().url()); r.fulfill({ contentType: 'text/html', body: '<h1>Página do e-book (simulada)</h1>' }); });
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem('__init')) return; sessionStorage.setItem('__init', '1');
    localStorage.setItem('peq_onboarding', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, storage);
  const page = await ctx.newPage();
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros, vendas };
}
async function responder(page) {
  await page.locator('.question').waitFor();
  await page.evaluate(() => document.querySelectorAll('.alts .alt')[LETRAS.indexOf(atual.gabarito)].click());
  await page.locator('#feedback.show').waitFor();
}
async function proxima(page) { await page.locator('#feedback > .btn-primary').click(); }
async function flush(page) { for (let i = 0; i < 3; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(300); } }
const eventosNoBanco = (ev) => consultar('SELECT origem, campanha, plataforma, detalhe, contagem FROM eventos_diarios WHERE evento = $1 ORDER BY origem', [ev]);
// aluno grátis com conta (o grátis sem conta para na 2ª; com conta vai até 10)
// (e-mail único por aparelho: o servidor real devolve o progresso do banco)
let nConta = 0;
const contaGratisFn = () => ({ peq_usuario: { nome: 'Aluno', email: `aluno.ebook${++nConta}@example.com` } });

await limparBanco();

await caso('5 questões → oferta aparece → clique leva à página com UTM → vista e clique gravados no banco', async () => {
  const t = await aparelho({ storage: contaGratisFn() });
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez_stories');
  await t.page.locator('#btn-jogar').click();
  for (let i = 1; i <= 4; i++) {
    await responder(t.page);
    assert.equal(await t.page.locator('#oferta-ebook').count(), 0, `não aparece na ${i}ª`);
    await proxima(t.page);
  }
  await responder(t.page); // 5ª
  const card = t.page.locator('#oferta-ebook');
  await card.waitFor();
  const txt = (await card.innerText()).replace(/\s+/g, ' ');
  for (const re of [/100 questões comentadas em PDF \(51 páginas\)/, /Mapas mentais/, /Flashcards/, /R\$ 19,90 · pagamento único/, /em PDF: não inclui este app/, /O app completo .* é o Plano Gabarite/])
    assert.match(txt, re);
  assert.doesNotMatch(txt, /vitalíci|garantia|depoimento|aprova/i, 'sem promessa fora do produto');
  // não trava: seguir no quiz continua visível
  assert.ok(await t.page.locator('#feedback > .btn-primary').isVisible(), 'botão do quiz visível');
  assert.ok(await card.getByRole('button', { name: 'Continuar treinando' }).isVisible());
  const [popup] = await Promise.all([t.page.waitForEvent('popup'), card.getByRole('link', { name: 'Ver o e-book' }).click()]);
  await popup.waitForLoadState();
  const u = new URL(popup.url());
  assert.equal(u.origin + u.pathname, PAGINA);
  assert.equal(u.searchParams.get('utm_source'), 'app');
  assert.equal(u.searchParams.get('utm_medium'), 'quiz');
  assert.equal(u.searchParams.get('utm_campaign'), 'peq_app_ebook');
  assert.equal(u.searchParams.get('utm_content'), 'instagram.dez_stories', 'origem do 1º acesso preservada');
  await flush(t.page);
  assert.deepEqual(await eventosNoBanco('oferta_ebook_vista'), [{ origem: 'instagram', campanha: 'dez_stories', plataforma: 'android', detalhe: 'quiz', contagem: 1 }]);
  assert.deepEqual(await eventosNoBanco('oferta_ebook_clique'), [{ origem: 'instagram', campanha: 'dez_stories', plataforma: 'android', detalhe: 'quiz', contagem: 1 }]);
  // volta ao app (a página de vendas abriu em outra aba) e o quiz segue.
  // Teclado em vez de mouse: com a aba-popup aberta no mesmo contexto, o Chromium headless
  // deixa o clique do Playwright esperando "stable" para sempre (o botão está parado).
  // O clique de mouse no mesmo botão é coberto no caso "dispensar".
  await popup.close(); await t.page.bringToFront();
  await card.getByRole('button', { name: 'Continuar treinando' }).focus();
  await t.page.keyboard.press('Enter');
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('dispensar (×) não repete no mesmo dia, nem recarregando; volta no dia seguinte', async () => {
  const t = await aparelho({ storage: { ...contaGratisFn(), peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4], acertos: 4, xp: 40 } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page); // 5ª
  await t.page.locator('#oferta-ebook').waitFor();
  await t.page.getByRole('button', { name: 'Dispensar oferta' }).click();
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0);
  assert.ok(await t.page.locator('#feedback > .btn-primary').isVisible());
  await proxima(t.page); await responder(t.page); // 6ª
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0, 'não repete no dia');
  await t.page.reload();
  await t.page.locator('#btn-jogar').click(); await responder(t.page); // 7ª
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0, 'não repete após recarregar');
  // amanhã: pode aparecer de novo (1x por dia)
  await t.page.evaluate((ontem) => localStorage.setItem('peq_oferta_dia', JSON.stringify({ d: ontem, o: 'ebook' })), dia(-1));
  await proxima(t.page); await responder(t.page); // 8ª
  await t.page.locator('#oferta-ebook').waitFor();
  // "Continuar treinando" (clique real de mouse) fecha o card e abre a próxima questão
  await t.page.locator('#oferta-ebook').getByRole('button', { name: 'Continuar treinando' }).click();
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0);
  await t.ctx.close();
});

await caso('assinante Gabarite nunca vê a oferta (nem evento)', async () => {
  await consultar("INSERT INTO usuarios (nome, email, plano, origem) VALUES ('P', 'premium.ebook@example.com', 'premium', 'quiz') ON CONFLICT (email) DO UPDATE SET plano='premium'");
  const antes = (await eventosNoBanco('oferta_ebook_vista')).reduce((a, r) => a + r.contagem, 0);
  const t = await aparelho({ storage: { peq_plano: 'premium', peq_usuario: { nome: 'P', email: 'premium.ebook@example.com' }, peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  for (let i = 0; i < 3; i++) { await responder(t.page); assert.equal(await t.page.locator('#oferta-ebook').count(), 0); await proxima(t.page); }
  await flush(t.page);
  assert.equal((await eventosNoBanco('oferta_ebook_vista')).reduce((a, r) => a + r.contagem, 0), antes);
  await t.ctx.close();
});

await caso('na 10ª (vai para o paywall do Gabarite) a oferta não compete; paywall Gabarite intacto', async () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const t = await aparelho({ storage: { ...contaGratisFn(), peq_estado: { respondidas: 9, answeredIds: ids } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page);
  assert.equal(await t.page.locator('#oferta-ebook').count(), 0);
  await t.page.locator('#feedback > .btn-primary', { hasText: 'Ver meu plano' }).click();
  const gab = t.page.locator('#quiz-area a[href*="pay.kiwify.com.br/Beender"]').first();
  await gab.waitFor();
  assert.equal(await t.page.locator('#quiz-area a[href*="dycCxLD"]').count(), 0, 'paywall não mistura o Essencial');
  await t.ctx.close();
});

await caso('convivência: 1 oferta por dia — revisão viu Gabarite hoje → sem e-book; e-book hoje → fim da revisão sem oferta', async () => {
  // a) oferta do fim da revisão já apareceu hoje
  const a = await aparelho({ storage: { ...contaGratisFn(), peq_oferta_dia: { d: dia(0), o: 'revisao' }, peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
  await a.page.goto(BASE + '/quiz.html');
  await a.page.locator('#btn-jogar').click(); await responder(a.page);
  assert.equal(await a.page.locator('#oferta-ebook').count(), 0);
  await a.ctx.close();
  // b) e-book apareceu hoje → revisão termina sem o card do Gabarite
  const b = await aparelho({ storage: { ...contaGratisFn(), peq_oferta_dia: { d: dia(0), o: 'ebook' }, peq_estado: { respondidas: 6, answeredIds: [1, 2, 3, 4, 5, 6], erradas: [3], revisao: { 3: { n: 0, p: dia(0) } } } } });
  await b.page.goto(BASE + '/quiz.html');
  await b.page.getByRole('button', { name: /Revisar hoje · 1/ }).click();
  await responder(b.page);
  await b.page.getByRole('button', { name: 'Ver resultado' }).click();
  await b.page.getByRole('heading', { name: /Revisão de hoje/ }).waitFor();
  assert.equal(await b.page.locator('.oferta-rev').count(), 0);
  await b.ctx.close();
});

await caso('tráfego de teste EXPLÍCITO (?peq_teste=1): evento vai para origem "teste", UTM do destino marca o teste; painel exclui por padrão', async () => {
  const t = await aparelho({ storage: { ...contaGratisFn(), peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
  await t.page.goto(BASE + '/quiz.html?peq_teste=1&utm_source=instagram&utm_campaign=peq_app_teste');
  await t.page.locator('#btn-jogar').click(); await responder(t.page);
  const href = await t.page.locator('#oferta-ebook-link').getAttribute('href');
  assert.equal(new URL(href).searchParams.get('utm_content'), 'instagram.peq_app_teste.teste');
  await flush(t.page);
  assert.ok((await eventosNoBanco('oferta_ebook_vista')).some((r) => r.origem === 'teste' && r.campanha === 'peq_app_teste'));
  await t.ctx.close();
  // painel
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(BASE + '/metricas.html');
  await page.getByLabel('Token do painel').fill(process.env.METRICAS_TOKEN);
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByRole('heading', { name: /Oferta do e-book/ }).waitFor();
  const texto = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  const reais = (await consultar("SELECT evento, SUM(contagem)::int AS n FROM eventos_diarios WHERE origem <> 'teste' AND evento LIKE 'oferta_ebook_%' GROUP BY 1"));
  const v = reais.find((r) => r.evento === 'oferta_ebook_vista').n, c = reais.find((r) => r.evento === 'oferta_ebook_clique').n;
  const ctr = Math.round(c / v * 1000) / 10 + '%';
  assert.match(texto, new RegExp(`Oferta do e-book.*Vistas Cliques CTR ${v} ${c} ${ctr.replace('.', '\\.')}`));
  assert.match(texto, /instagram \/ dez_stories 1 1 100%/);
  assert.doesNotMatch(texto.split('Oferta do e-book')[1].split('Por origem / campanha')[0], /peq_app_teste/, 'teste fora da seção');
  await page.locator('#teste').check();
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByText(/Incluindo tráfego de teste/).first().waitFor();
  assert.match((await page.locator('main').innerText()).replace(/\s+/g, ' '), /teste \/ peq_app_teste 1 0 0%/);
  assert.ok(!texto.includes('@'));
  await ctx.close();
});

for (const [nome, device] of [['360px Instagram', { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: UA_INSTAGRAM }], ['430px', { ...devices['Pixel 7'], viewport: { width: 430, height: 900 } }], ['iPhone 13', devices['iPhone 13']]]) {
  await caso(`mobile ${nome}: card cabe, sem estouro, botões ≥ 44px`, async () => {
    const t = await aparelho({ device, storage: { ...contaGratisFn(), peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
    await t.page.goto(BASE + '/quiz.html');
    await t.page.locator('#btn-jogar').click(); await responder(t.page);
    const card = t.page.locator('#oferta-ebook');
    await card.scrollIntoViewIfNeeded();
    const vw = t.page.viewportSize().width;
    assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth) <= vw, 'estouro horizontal');
    const box = await card.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= vw + 1);
    for (const b of await card.locator('a, button').all()) {
      const r = await b.boundingBox();
      assert.ok(r.height >= 44 && r.width >= 44, 'área de toque');
    }
    await card.screenshot({ path: `${process.env.SHOTS || '/tmp'}/ebook-${nome.replace(/\W+/g, '-')}.png` }).catch(() => {});
    await t.ctx.close();
  });
}

await browser.close();
await fechar();
await fecharPool();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
