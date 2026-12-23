// E2E do funil app → cadastro → oferta e-book/Gabarite → checkout, com APIs
// REAIS (api/*.js) e Postgres LOCAL. Kiwify e a página de vendas externa são
// simuladas (route): nada sai para a internet. Dados fictícios.
//   TEST_DATABASE_URL=postgres://... NODE_PATH=$(npm root -g) \
//     node --import ./tests/registrar-loader.mjs tests/e2e-funil.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { subirServidor } from './servidor-local.mjs';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
const TOKEN = 'token-e2e-funil-com-mais-de-32-caracteres';
process.env.METRICAS_TOKEN = TOKEN;

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const _db = await import('../api/_db.js');
const { BASE, fechar } = await subirServidor(['cadastro', 'progresso', 'evento', 'metricas']);
const UA_INSTAGRAM = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0 Android';
const SHOTS = process.env.SHOTS || '/tmp';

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
async function aparelho({ device = devices['Pixel 7'], storage = {}, session = {} } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  // tudo que não é o servidor local é bloqueado; Kiwify e página do e-book simuladas
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  await ctx.route('https://questoes-portugues.vercel.app/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>e-book (simulado)</h1>' }));
  await ctx.route('https://pay.kiwify.com.br/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>checkout (simulado)</h1>' }));
  await ctx.addInitScript(([s, ss]) => {
    if (sessionStorage.getItem('__init')) return; sessionStorage.setItem('__init', '1');
    localStorage.setItem('peq_onboarding', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    for (const [k, v] of Object.entries(ss)) sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [storage, session]);
  const page = await ctx.newPage();
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
// vale para os dois formatos: modo rápido do anúncio (2 botões) e questão normal
async function responder(page) {
  await page.locator('[data-resposta]').first().waitFor();
  await page.evaluate(() => {
    if (rapidoAtual) document.querySelectorAll('.rap-btn')[rapidoAtual.certa].click();
    else document.querySelectorAll('.alts .alt')[LETRAS.indexOf(atual.gabarito)].click();
  });
  await page.locator('#rap-fb.show, #feedback.show').first().waitFor();
}
// Depois de reload, o clique de mouse do Playwright às vezes fica preso em
// "stable" no Chromium headless (botão parado). Teclado aciona o mesmo botão.
async function jogarPeloTeclado(page) { await page.locator('#btn-jogar').focus(); await page.keyboard.press('Enter'); }
async function proxima(page) { await page.locator('#rap-fb.show .btn, #feedback.show > .btn-primary').first().click(); }
async function flush(page) { for (let i = 0; i < 3; i++) { await page.evaluate(() => enviarEventos()); await page.waitForTimeout(300); } }
const totalEvento = async (ev, detalhe) => {
  const r = await consultar(`SELECT COALESCE(SUM(contagem),0)::int AS n FROM eventos_diarios WHERE evento = $1 ${detalhe ? 'AND detalhe = $2' : ''}`, detalhe ? [ev, detalhe] : [ev]);
  return r[0].n;
};
async function semEstouro(page) {
  const vw = page.viewportSize().width;
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= vw, 'estouro horizontal');
}

await limparBanco();

// ---------- 2) fricção do cadastro ----------
await caso('anúncio: direto na questão, gate "Salve seu progresso" só após a 3ª: "10 grátis, sem cartão, sem senha", sugestão de e-mail, volta na questão 4, UTM gravada', async () => {
  const t = await aparelho();
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez_reels');
  for (let i = 0; i < 3; i++) { await responder(t.page); await proxima(t.page); }
  await t.page.getByRole('heading', { name: 'Salve seu progresso' }).waitFor();
  let txt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
  for (const re of [/Você já respondeu 3 questões/, /libera 10 questões/, /segue até a 5ª questão/]) assert.match(txt, re);
  await t.page.locator('#btn-salvar-progresso').click(); // cadastro opcional: escolhe salvar
  txt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
  for (const re of [/sem senha/i, /questão 4/i, /e-mail da compra/]) assert.match(txt, re);
  await t.page.getByLabel('Seu nome').fill('Aluna');
  await t.page.getByLabel('Seu nome').press('Enter'); // Enter no nome vai para o e-mail
  assert.equal(await t.page.evaluate(() => document.activeElement.id), 'email-gate');
  await t.page.getByLabel('Seu melhor e-mail').fill('aluna.funil@gmial.com');
  await t.page.getByLabel('Seu melhor e-mail').press('Enter'); // Enter envia
  assert.match(await t.page.locator('#erro-gate').innerText(), /Você quis dizer aluna\.funil@gmail\.com/);
  assert.equal((await consultar('SELECT COUNT(*)::int AS n FROM usuarios'))[0].n, 0, 'não salvou o e-mail com erro');
  await t.page.getByRole('button', { name: 'Sim, corrigir' }).click();
  assert.equal(await t.page.getByLabel('Seu melhor e-mail').inputValue(), 'aluna.funil@gmail.com');
  await t.page.locator('#btn-cadastrar-gate').click();
  await t.page.locator('.question').waitFor();
  assert.equal(await t.page.locator('.quiz-head .count').innerText(), 'Questão 4', 'volta no ponto exato');
  assert.match(await t.page.locator('#toast').innerText(), /10 questões/);
  const [u] = await consultar("SELECT plano, utm_origem, utm_campanha, teste FROM usuarios WHERE email = 'aluna.funil@gmail.com'");
  assert.deepEqual(u, { plano: 'gratis', utm_origem: 'instagram', utm_campanha: 'dez_reels', teste: false });
  await flush(t.page);
  assert.equal(await totalEvento('cadastro', 'email'), 1);
  assert.equal(await totalEvento('cadastro_pedido', 'opcional_3'), 1); assert.equal(await totalEvento('cadastro_escolha', 'salvar'), 1);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('sugestão não trava: mandar de novo o mesmo e-mail segue (domínio próprio)', async () => {
  const t = await aparelho({ storage: { peq_estado: { respondidas: 2, answeredIds: [1, 2] } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await t.page.getByLabel('Seu nome').fill('Prof');
  await t.page.getByLabel('Seu melhor e-mail').fill('prof@hotmial.com');
  await t.page.getByRole('button', { name: 'Criar conta grátis e continuar' }).click();
  assert.match(await t.page.locator('#erro-gate').innerText(), /hotmail\.com/);
  await t.page.getByRole('button', { name: 'Criar conta grátis e continuar' }).click();
  await t.page.locator('.question').waitFor();
  assert.equal((await consultar("SELECT COUNT(*)::int AS n FROM usuarios WHERE email = 'prof@hotmial.com'"))[0].n, 1);
  // e-mail comum correto não recebe sugestão
  assert.equal(await t.page.evaluate(() => sugestaoEmail('a@gmail.com') + sugestaoEmail('a@empresa.com.br') + sugestaoEmail('a@mail.com')), '');
  assert.equal(await t.page.evaluate(() => sugestaoEmail('a@gmail.com.br')), 'a@gmail.com');
  await t.ctx.close();
});

await caso('Instagram (navegador interno): sem botão do Google que falharia; aviso + e-mail direto', async () => {
  const t = await aparelho({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: UA_INSTAGRAM }, storage: { peq_estado: { respondidas: 3, answeredIds: [1, 2, 3] } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await t.page.getByRole('heading', { name: 'Salve seu progresso' }).waitFor();
  await t.page.locator('#btn-salvar-progresso').click();
  assert.equal(await t.page.locator('#google-btn-gate').count(), 0);
  assert.match(await t.page.locator('#google-aviso-gate').innerText(), /Instagram o login com Google não funciona/);
  await semEstouro(t.page);
  await t.page.locator('#quiz-area').screenshot({ path: `${SHOTS}/funil-gate-instagram-360.png` }).catch(() => {});
  await t.ctx.close();
});

// ---------- 4) UTM ponta a ponta até o checkout ----------
await caso('Gabarite: volta dias depois SEM UTM (ícone) e o checkout ainda leva utm/src/sck do anúncio; ponto = paywall_10', async () => {
  const anuncio = { utm_source: 'instagram', utm_medium: 'paid', utm_campaign: 'dez_ads', utm_content: 'criativo7', src: 'ig_ads', sck: 'abc123' };
  const t = await aparelho({ storage: { peq_usuario: { nome: 'A', email: 'volta.funil@example.com' } } });
  await t.page.goto(BASE + '/quiz.html?' + new URLSearchParams(anuncio));
  // nova aba = nova sessão, sem nada na URL (como abrir pelo ícone)
  const p2 = await t.ctx.newPage();
  await p2.goto(BASE + '/quiz.html');
  assert.equal(await p2.evaluate(() => sessionStorage.getItem('peq_origem')), null);
  await p2.evaluate(() => { estado.respondidas = 10; salvar(); });
  await p2.locator('#btn-jogar').click();
  const link = p2.getByRole('link', { name: 'Quero acesso total' });
  await link.waitFor();
  const u = new URL(await link.getAttribute('href'));
  assert.equal(u.origin + u.pathname, 'https://pay.kiwify.com.br/Beender');
  for (const [k, v] of Object.entries(anuncio)) assert.equal(u.searchParams.get(k), v, k);
  await link.click();
  await p2.waitForURL(/pay\.kiwify\.com\.br/);
  await t.page.bringToFront(); await flush(t.page);
  assert.equal(await totalEvento('checkout_clicado', 'paywall_10'), 1, 'ponto do clique não vira o utm_content do anúncio');
  assert.equal(await totalEvento('checkout_clicado', 'criativo7'), 0);
  await t.ctx.close();
});

await caso('Gabarite: último toque com mais de 30 dias não vale; sem campanha → src=quiz_app', async () => {
  const velho = { utm_source: 'instagram', utm_campaign: 'velha', ts: Date.now() - 31 * 864e5 };
  const t = await aparelho({ storage: { peq_origem_ultima: velho } });
  await t.page.goto(BASE + '/quiz.html');
  const u = new URL(await t.page.evaluate(() => linkCheckoutGabarite('paywall_10')));
  assert.equal(u.searchParams.get('src'), 'quiz_app');
  assert.equal(u.searchParams.get('utm_campaign'), null);
  assert.equal(u.searchParams.get('utm_content'), 'paywall_10');
  await t.ctx.close();
});

await caso('e-book: link leva utm fixas + origem no utm_content + src/sck do anúncio; texto diferencia do Gabarite', async () => {
  const t = await aparelho({ storage: { peq_usuario: { nome: 'E', email: 'ebook.funil@example.com' }, peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez_ads&src=ig_ads&sck=xyz9');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page);
  const card = t.page.locator('#oferta-ebook');
  await card.waitFor();
  const u = new URL(await card.getByRole('link', { name: 'Ver o e-book' }).getAttribute('href'));
  assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'app', utm_medium: 'quiz', utm_campaign: 'peq_app_ebook', utm_content: 'ig_ads.dez_ads', src: 'ig_ads', sck: 'xyz9' });
  const txt = (await card.innerText()).replace(/\s+/g, ' ');
  assert.match(txt, /em PDF: não inclui este app\. O app completo \(todas as 152 questões\) é o Plano Gabarite, R\$ 9,90\/mês/);
  await t.ctx.close();
});

// ---------- 3) clareza + canibalização medível ----------
await caso('paywall Gabarite: só o que o app tem (sem flashcards/mapas), diferencia do e-book; coorte "viu e-book" medida', async () => {
  const t = await aparelho({ storage: { peq_usuario: { nome: 'C', email: 'coorte.funil@example.com' }, peq_estado: { respondidas: 4, answeredIds: [1, 2, 3, 4] } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page); // 5ª: vê o e-book
  await t.page.locator('#oferta-ebook').waitFor();
  await t.page.evaluate(() => { estado.respondidas = 10; salvar(); });
  await t.page.reload(); await jogarPeloTeclado(t.page);
  await t.page.getByRole('heading', { name: /chegou nas 10 questões/ }).waitFor();
  const txt = (await t.page.locator('#quiz-area').innerText()).replace(/\s+/g, ' ');
  assert.doesNotMatch(txt, /flashcard|mapas mentais/i, 'paywall não promete o que é do e-book');
  assert.match(txt, /Caderno de erros com revisão em 1, 3 e 7 dias/);
  assert.match(txt, /Não é o e-book em PDF/);
  assert.match(txt, /7 dias para desistir com reembolso \(Código de Defesa do Consumidor\)/);
  assert.doesNotMatch(txt, /dycCxLD|R\$ 19,90/);
  await t.page.getByRole('link', { name: 'Quero acesso total' }).click();
  await t.page.waitForURL(/pay\.kiwify/);
  await t.page.goBack(); await flush(t.page);
  assert.equal(await totalEvento('paywall_apos_ebook', 'paywall_10'), 1);
  assert.equal(await totalEvento('checkout_apos_ebook', 'paywall_10'), 1);
  await t.ctx.close();
});

// ---------- 1) painel ----------
await caso('API: sem token → 401 sem números; token desligado → 404', async () => {
  const r = await fetch(BASE + '/api/metricas');
  assert.equal(r.status, 401);
  const corpo = await r.text();
  assert.doesNotMatch(corpo, /resumo|funil|\d{2,}/);
  process.env.METRICAS_TOKEN = '';
  assert.equal((await fetch(BASE + '/api/metricas')).status, 404);
  process.env.METRICAS_TOKEN = TOKEN;
});

await caso('painel desligado: a página diz o passo único na Vercel e gera um token só no navegador', async () => {
  process.env.METRICAS_TOKEN = '';
  try {
    const t = await aparelho({ device: { viewport: { width: 390, height: 844 } } });
    await t.page.goto(BASE + '/metricas.html');
    await t.page.getByText('Status: painel desligado').waitFor();
    const txt = (await t.page.locator('#setup').innerText()).replace(/\s+/g, ' ');
    for (const re of [/Settings/, /Environment Variables/, /METRICAS_TOKEN/, /Production/, /Redeploy/]) assert.match(txt, re);
    assert.match(await t.page.locator('#token-novo').innerText(), /^[0-9a-f]{48}$/);
    await semEstouro(t.page);
    await t.ctx.close();
  } finally { process.env.METRICAS_TOKEN = TOKEN; }
});

await caso('painel ligado: de relance, funil por origem, CTR e-book, canibalização, cadastros de teste à parte, sem e-mail', async () => {
  // conta e evento de teste EXPLÍCITO (?peq_teste=1) para ver a separação
  const t0 = await aparelho({ storage: { peq_estado: { respondidas: 3, answeredIds: [1, 2, 3] } } });
  await t0.page.goto(BASE + '/quiz.html?peq_teste=1&utm_campaign=peq_app_teste');
  await t0.page.locator('#btn-jogar').click();
  if (await t0.page.locator('#btn-salvar-progresso').count()) await t0.page.locator('#btn-salvar-progresso').click();
  await t0.page.getByLabel('Seu nome').fill('Teste');
  await t0.page.getByLabel('Seu melhor e-mail').fill('dono.teste@example.com');
  await t0.page.locator('#btn-cadastrar-gate').click();
  await t0.page.locator('.question').waitFor(); await flush(t0.page);
  await t0.ctx.close();
  await consultar("UPDATE usuarios SET plano = 'premium' WHERE email = 'volta.funil@example.com'");

  const api = await (await fetch(BASE + '/api/metricas?dias=7', { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
  assert.equal(api.ok, true);
  const reais = (await consultar('SELECT COUNT(*)::int AS n FROM usuarios WHERE NOT teste'))[0].n;
  assert.equal(api.resumo.contas, reais);
  assert.equal(api.resumo.premium, 1);
  assert.equal(api.resumo.cadastrosHoje, reais);
  assert.ok(api.resumo.abriramHoje >= 1);
  assert.deepEqual(api.cadastrosTeste, [{ utm_origem: 'direto', utm_campanha: 'peq_app_teste', total: 1 }]);
  assert.ok(!JSON.stringify(api).includes('@'), 'sem e-mail na API');

  const t = await aparelho({ device: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } });
  await t.page.goto(BASE + '/metricas.html');
  await t.page.getByText('Status: painel ligado').waitFor();
  await t.page.locator('#token').fill(TOKEN);
  await t.page.getByRole('button', { name: 'Carregar' }).click();
  await t.page.getByRole('heading', { name: 'De relance' }).waitFor();
  const txt = (await t.page.locator('main').innerText()).replace(/\s+/g, ' ');
  for (const re of [/contas premium \(Gabarite\)/, /CTR oferta e-book/, /Funil por origem \/ campanha/, /instagram \/ dez_reels 1 1 1 1 0 0 0 0 0/, /E-book x Gabarite \(canibalização\)/,
    /Viu a oferta do e-book 1 1 0 100%/, /Cadastros de teste \(sempre à parte\) .*direto peq_app_teste 1/])
    assert.match(txt, re);
  assert.doesNotMatch(txt.split('Funil por origem')[1].split('E-book x Gabarite')[0], /peq_app_teste/, 'teste fora do funil por origem');
  assert.ok(!txt.includes('@'));
  await semEstouro(t.page);
  await t.page.screenshot({ path: `${SHOTS}/funil-painel-360.png`, fullPage: false }).catch(() => {});
  await t.ctx.close();
});

// ---------- 4) site → checkout ----------
await caso('site: index/grátis/e-book repassam utm/src/sck aos links Kiwify, à página do e-book e ao app', async () => {
  const q = 'utm_source=instagram&utm_medium=bio&utm_campaign=dez_bio&src=bio&sck=k1';
  const t = await aparelho();
  await t.page.goto(BASE + '/index.html?' + q);
  const hrefs = await t.page.$$eval('a[href*="pay.kiwify.com.br"]', (as) => as.map((a) => a.href));
  assert.ok(hrefs.length >= 4);
  for (const h of hrefs) { const u = new URL(h); assert.equal(u.searchParams.get('utm_campaign'), 'dez_bio', h); assert.equal(u.searchParams.get('sck'), 'k1', h); }
  assert.ok(hrefs.some((h) => h.startsWith('https://pay.kiwify.com.br/dycCxLD?')), 'Essencial');
  // navega para o grátis na mesma aba, sem UTM na URL: a origem continua (sessionStorage)
  await t.page.goto(BASE + '/gratis.html');
  const gab = new URL(await t.page.locator('a[href*="/Beender"]').first().getAttribute('href'));
  assert.equal(gab.searchParams.get('src'), 'bio');
  const vendas = new URL(await t.page.locator('a[href^="https://questoes-portugues.vercel.app"]').first().getAttribute('href'));
  assert.equal(vendas.searchParams.get('utm_campaign'), 'dez_bio');
  const app = new URL(await t.page.locator('a[href*="/quiz.html"]').first().getAttribute('href'));
  assert.equal(app.searchParams.get('utm_source'), 'instagram');
  // e-book.html: query antes do #planos (antes caía dentro do hash)
  await t.page.goto(BASE + '/e-book.html?' + q);
  const planos = new URL(await t.page.locator('#planos').getAttribute('href'));
  assert.equal(planos.searchParams.get('utm_campaign'), 'dez_bio');
  assert.equal(planos.hash, '#planos');
  assert.equal(new URL(await t.page.locator('#cta').getAttribute('href')).searchParams.get('sck'), 'k1');
  // sem UTM na chegada (aba nova): links ficam como estão
  const p2 = await t.ctx.newPage();
  await p2.goto(BASE + '/index.html');
  assert.equal(await p2.locator('a[href*="pay.kiwify.com.br/dycCxLD"]').first().getAttribute('href'), 'https://pay.kiwify.com.br/dycCxLD');
  await t.ctx.close();
});

// ---------- 4) varredura mobile ----------
for (const [nome, device] of [['360px Instagram', { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, userAgent: UA_INSTAGRAM }], ['430px', { ...devices['Pixel 7'], viewport: { width: 430, height: 900 } }], ['iPhone 13', devices['iPhone 13']]]) {
  await caso(`mobile ${nome}: gate, paywall e páginas de venda sem estouro; botões ≥ 44px`, async () => {
    const t = await aparelho({ device, storage: { peq_estado: { respondidas: 3, answeredIds: [1, 2, 3] } } });
    await t.page.goto(BASE + '/quiz.html');
    await t.page.locator('#btn-jogar').click();
    await t.page.getByRole('heading', { name: /Salve seu progresso|Você já fez 3 questões grátis!/ }).waitFor();
    await semEstouro(t.page);
    if (await t.page.locator('#btn-salvar-progresso').count()) { await t.page.locator('#btn-salvar-progresso').click(); await semEstouro(t.page); }
    for (const b of await t.page.locator('#quiz-area .auth button.btn, #quiz-area .auth input').all()) {
      const r = await b.boundingBox(); if (r) assert.ok(r.height >= 44, 'toque no gate');
    }
    await t.page.locator('#quiz-area').screenshot({ path: `${SHOTS}/funil-gate-${nome.replace(/\W+/g, '-')}.png` }).catch(() => {});
    await t.page.evaluate(() => { localStorage.setItem('peq_usuario', JSON.stringify({ nome: 'M', email: 'mobile.funil@example.com' })); estado.respondidas = 10; salvar(); });
    await t.page.reload(); await jogarPeloTeclado(t.page);
    await t.page.getByRole('heading', { name: /chegou nas 10 questões/ }).waitFor();
    await semEstouro(t.page);
    for (const b of await t.page.locator('#quiz-area .auth .btn').all()) { const r = await b.boundingBox(); if (r) assert.ok(r.height >= 44, 'toque no paywall'); }
    await t.page.locator('#quiz-area').screenshot({ path: `${SHOTS}/funil-paywall-${nome.replace(/\W+/g, '-')}.png` }).catch(() => {});
    for (const pg of ['/index.html', '/gratis.html', '/e-book.html']) { await t.page.goto(BASE + pg); await semEstouro(t.page); }
    assert.deepEqual(t.erros, []);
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
