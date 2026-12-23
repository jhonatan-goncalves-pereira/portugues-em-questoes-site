// E2E mobile (Playwright) da jornada do assinante no quiz.html, com a API
// SIMULADA (page.route) — nenhum dado real, nenhum banco.
// Uso: sirva a raiz do repo (ex.: python3 -m http.server 8765) e rode
//   BASE_URL=http://127.0.0.1:8765 node tests/e2e-acesso.mjs
import { createRequire } from 'node:module';
// require() respeita NODE_PATH (Playwright instalado globalmente na máquina de teste).
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const EMAIL = 'assinante.teste@example.com';
const UA_INSTAGRAM =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0 Android';

function respostaUsuario(plano, extra = {}) {
  return {
    ok: true,
    plano,
    usuario: { nome: 'Assinante Teste', email: EMAIL, plano, xp: 0, acertos: 0, respondidas: 0, streak: 0, ...extra },
    progresso: { xp: 0, acertos: 0, respondidas: 0, streak: 0, ...extra },
  };
}

async function novaPagina(browser, { device = devices['iPhone 13'], api = {}, userAgent, storage } = {}) {
  const ctx = await browser.newContext({ ...device, ...(userAgent ? { userAgent } : {}), serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('https://accounts.google.com/**', (r) => r.abort());
  const chamadas = [];
  await page.route('**/api/**', async (route) => {
    const rota = new URL(route.request().url()).pathname;
    chamadas.push(rota);
    const h = api[rota];
    if (!h) return route.fulfill({ status: 500, json: { ok: false } });
    const r = typeof h === 'function' ? h(chamadas) : h;
    return route.fulfill({ status: r.status || 200, json: r.json });
  });
  if (storage) {
    await ctx.addInitScript((s) => {
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    }, storage);
  }
  return { ctx, page, erros, chamadas };
}

const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try {
    await fn();
    resultados.push(['ok', nome, Date.now() - t0]);
  } catch (e) {
    resultados.push(['FALHOU', nome, Date.now() - t0, e.message]);
  }
}

const browser = await chromium.launch();

await caso('link do paywall: Kiwify Beender + src/utm quiz_app (sem campanha)', async () => {
  const { page, ctx, erros } = await novaPagina(browser);
  await page.goto(BASE + '/quiz.html');
  const href = await page.locator('#banner-plano a.btn-primary').getAttribute('href');
  const u = new URL(href);
  assert.equal(u.origin + u.pathname, 'https://pay.kiwify.com.br/Beender');
  assert.equal(u.searchParams.get('src'), 'quiz_app');
  assert.equal(u.searchParams.get('utm_source'), 'quiz_app');
  assert.equal(u.searchParams.get('utm_medium'), 'paywall');
  assert.equal(u.searchParams.get('utm_content'), 'banner_inicio');
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('link do paywall preserva UTM/src/fbclid da campanha de entrada', async () => {
  const { page, ctx } = await novaPagina(browser);
  await page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=stories_dez&src=bio&fbclid=abc123');
  const u = new URL(await page.locator('#banner-plano a.btn-primary').getAttribute('href'));
  assert.equal(u.pathname, '/Beender');
  assert.equal(u.searchParams.get('utm_source'), 'instagram');
  assert.equal(u.searchParams.get('utm_campaign'), 'stories_dez');
  assert.equal(u.searchParams.get('src'), 'bio');
  assert.equal(u.searchParams.get('fbclid'), 'abc123');
  // Navegação interna não perde a origem (fica na sessão).
  await page.goto(BASE + '/quiz.html');
  const u2 = new URL(await page.locator('#banner-plano a.btn-primary').getAttribute('href'));
  assert.equal(u2.searchParams.get('utm_campaign'), 'stories_dez');
  await ctx.close();
});

await caso('pós-compra ?acesso=1 → e-mail da compra → premium → 1ª questão (mede tempo)', async () => {
  const { page, ctx, erros, chamadas } = await novaPagina(browser, {
    api: { '/api/cadastro': { json: respostaUsuario('premium') }, '/api/progresso': { json: respostaUsuario('premium') } },
  });
  const t0 = Date.now();
  await page.goto(BASE + '/quiz.html?acesso=1');
  await page.getByRole('heading', { name: /Ative seu Plano Gabarite/ }).waitFor();
  await page.getByLabel('Seu nome').fill('Assinante');
  await page.getByLabel('E-mail usado na compra').fill('  Assinante.Teste@Example.com ');
  await page.getByRole('button', { name: 'Ativar meu acesso' }).click();
  await page.getByRole('heading', { name: 'Plano Gabarite ativo!' }).waitFor();
  assert.ok(chamadas.includes('/api/cadastro'));
  // e-mail enviado normalizado
  const salvo = await page.evaluate(() => JSON.parse(localStorage.getItem('peq_usuario')).email);
  assert.equal(salvo, 'assinante.teste@example.com');
  await page.getByRole('button', { name: 'Começar a estudar agora' }).click();
  await page.locator('.question').waitFor();
  const ms = Date.now() - t0;
  console.log('   tempo (automatizado) do link de acesso até a 1ª questão:', ms, 'ms');
  assert.equal(await page.evaluate(() => localStorage.getItem('peq_plano')), 'premium');
  assert.deepEqual(erros, []);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/acesso-questao.png' });
  await ctx.close();
});

await caso('e-mail diferente do da compra → orientação clara, verificar de novo libera', async () => {
  let premiumNoServidor = false;
  const { page, ctx, erros } = await novaPagina(browser, {
    device: devices['Pixel 7'],
    api: {
      '/api/cadastro': { json: respostaUsuario('gratis') },
      '/api/progresso': () => ({ json: respostaUsuario(premiumNoServidor ? 'premium' : 'gratis') }),
    },
  });
  await page.goto(BASE + '/quiz.html?acesso=1');
  await page.getByLabel('Seu nome').fill('Assinante');
  await page.getByLabel('E-mail usado na compra').fill(EMAIL);
  await page.getByRole('button', { name: 'Ativar meu acesso' }).click();
  await page.getByRole('heading', { name: 'Ainda não encontramos sua assinatura' }).waitFor();
  const texto = await page.locator('#modal-acesso').innerText();
  assert.ok(texto.includes(EMAIL), 'mostra qual e-mail foi usado');
  assert.ok(/mesmo e-mail da compra/i.test(texto));
  const wa = await page.getByRole('link', { name: 'Falar no WhatsApp' }).getAttribute('href');
  assert.ok(wa.startsWith('https://wa.me/'));
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/nao-encontrado.png' });
  // Toques mínimos de 44px nos botões do modal.
  const alturas = await page.$$eval('#modal-acesso .btn', (bs) => bs.map((b) => b.offsetHeight)); // offsetHeight ignora a animação de entrada (scale)
  assert.ok(alturas.every((h) => h >= 44), 'alvos de toque >= 44px: ' + alturas);
  premiumNoServidor = true; // webhook chegou
  await page.getByRole('button', { name: 'Verificar de novo' }).click();
  await page.getByRole('heading', { name: 'Plano Gabarite ativo!' }).waitFor();
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('"Entrar com o e-mail da compra" troca a conta sem beco sem saída', async () => {
  const { page, ctx } = await novaPagina(browser, {
    api: { '/api/progresso': { json: respostaUsuario('gratis') } },
    storage: { peq_usuario: JSON.stringify({ nome: 'Assinante', email: 'errado@example.com' }) },
  });
  await page.goto(BASE + '/quiz.html?acesso=1');
  await page.getByRole('heading', { name: 'Ainda não encontramos sua assinatura' }).waitFor();
  await page.getByRole('button', { name: 'Entrar com o e-mail da compra' }).click();
  await page.getByRole('heading', { name: /Ative seu Plano Gabarite/ }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('peq_usuario')), null);
  await ctx.close();
});

await caso('API fora do ar → mensagem de falha de conexão com "Tentar de novo"', async () => {
  const { page, ctx } = await novaPagina(browser, {
    api: {},
    storage: { peq_usuario: JSON.stringify({ nome: 'Assinante', email: EMAIL }) },
  });
  await page.goto(BASE + '/quiz.html?acesso=1');
  await page.getByRole('heading', { name: 'Não consegui verificar agora' }).waitFor();
  await page.getByRole('button', { name: 'Tentar de novo' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal-acesso.show').count(), 0, 'Esc fecha o modal');
  await ctx.close();
});

await caso('assinante já logado: ao abrir, banner de venda vira "Plano Gabarite ativo" sem trocar de aba', async () => {
  const { page, ctx } = await novaPagina(browser, {
    api: { '/api/progresso': { json: respostaUsuario('premium') } },
    storage: { peq_usuario: JSON.stringify({ nome: 'Assinante', email: EMAIL }) },
  });
  await page.goto(BASE + '/quiz.html');
  await page.getByRole('heading', { name: 'Plano Gabarite ativo' }).waitFor();
  assert.equal(await page.locator('#banner-plano a.btn-primary').count(), 0);
  await ctx.close();
});

await caso('fluxo grátis no Instagram: direto na questão, 3 questões → "Salve seu progresso" com dica do e-mail da compra → cadastro libera 10', async () => {
  const { page, ctx, erros } = await novaPagina(browser, {
    userAgent: UA_INSTAGRAM,
    device: devices['Pixel 7'],
    api: { '/api/cadastro': { json: respostaUsuario('gratis') }, '/api/progresso': { json: respostaUsuario('gratis') } },
  });
  await page.goto(BASE + '/quiz.html');
  // Navegador do Instagram = tráfego de anúncio: sem boas-vindas, direto na questão;
  // pedido de cadastro só depois da 3ª resposta.
  await page.locator('.rap-btn').first().waitFor();
  assert.equal(await page.locator('#onboarding.show').count(), 0);
  for (let i = 0; i < 3; i++) {
    await page.locator('.rap-btn').first().click();
    await page.locator('#rap-fb.show .btn').click();
  }
  await page.getByRole('heading', { name: 'Salve seu progresso' }).waitFor();
  assert.ok(await page.locator('#btn-sem-cadastro').isVisible(), 'cadastro opcional: dá para seguir sem');
  await page.locator('#btn-salvar-progresso').click();
  assert.ok(/e-mail da compra/.test(await page.locator('#quiz-area').innerText()));
  // erro compreensível
  await page.getByRole('button', { name: 'Salvar progresso' }).click();
  assert.ok(/nome e seu e-mail/.test(await page.locator('#erro-gate').innerText()));
  await page.getByLabel('Seu nome').fill('Aluno');
  await page.getByLabel('Seu melhor e-mail').fill('aluno@exemplo');
  await page.getByRole('button', { name: 'Salvar progresso' }).click();
  assert.ok(/parece incompleto/.test(await page.locator('#erro-gate').innerText()));
  await page.getByLabel('Seu melhor e-mail').fill('aluno@example.com');
  await page.getByRole('button', { name: 'Salvar progresso' }).click();
  await page.locator('.question').waitFor();
  assert.ok(/10 questões/.test(await page.locator('#toast').innerText()));
  assert.deepEqual(erros, []);
  await ctx.close();
});

await caso('paywall das 10 questões tem checkout rastreado e "Já assinei"', async () => {
  const { page, ctx } = await novaPagina(browser, {
    api: { '/api/progresso': { json: respostaUsuario('gratis', { respondidas: 10 }) } },
    storage: {
      peq_usuario: JSON.stringify({ nome: 'Aluno', email: 'aluno@example.com' }),
      peq_estado: JSON.stringify({ respondidas: 10, xp: 50, acertos: 5, answeredIds: [] }),
    },
  });
  await page.goto(BASE + '/quiz.html');
  await page.locator('#btn-jogar').click();
  await page.getByRole('heading', { name: /chegou nas 10 questões/ }).waitFor();
  const u = new URL(await page.getByRole('link', { name: 'Quero acesso total' }).getAttribute('href'));
  assert.equal(u.pathname, '/Beender');
  assert.equal(u.searchParams.get('utm_content'), 'paywall_10');
  await page.getByRole('button', { name: 'Já assinei · verificar meu acesso' }).waitFor();
  await ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
