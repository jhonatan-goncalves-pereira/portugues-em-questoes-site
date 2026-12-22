// E2E: eventos do funil (1x, com a origem certa), caderno de erros, meta
// diária e painel interno — API simulada, dados fictícios.
//   python3 -m http.server 8765 --bind 127.0.0.1 &
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-metricas.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const EMAIL = 'aluno.teste@example.com';

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
function usuarioResp(plano, extra = {}) {
  return { ok: true, plano, usuario: { nome: 'Aluno', email: EMAIL, plano, ...extra }, progresso: { ...extra } };
}
async function pagina({ device = devices['Pixel 7'], storage, api = {} } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, storage);
  const page = await ctx.newPage();
  const eventos = [];
  const corpos = [];
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', async (route) => {
    const rota = new URL(route.request().url()).pathname;
    if (rota === '/api/evento') {
      const corpo = route.request().postData() || '{}';
      corpos.push(corpo);
      for (const e of JSON.parse(corpo).eventos || []) eventos.push(e);
      return route.fulfill({ json: { ok: true } });
    }
    const h = api[rota];
    if (!h) return route.fulfill({ status: 500, json: { ok: false } });
    return route.fulfill({ json: typeof h === 'function' ? h() : h });
  });
  const de = (nome) => eventos.filter((e) => e.e === nome);
  const esperarEnvio = () => page.evaluate(() => enviarEventos()).then(() => page.waitForTimeout(300));
  return { ctx, page, eventos, corpos, de, erros, esperarEnvio };
}
function ontem(n = 1) {
  const d = new Date(); d.setDate(d.getDate() - n);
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

await caso('anúncio → app: app_aberto e primeira_questao 1x, com utm do 1º acesso', async () => {
  const t = await pagina();
  await t.page.goto(BASE + '/quiz.html?utm_source=instagram&utm_campaign=dez_stories&fbclid=abc');
  // link de anúncio: direto na questão, sem boas-vindas
  await t.page.locator('[data-resposta]').first().waitFor();
  assert.equal(await t.page.locator('#onboarding.show').count(), 0);
  await responder(t.page, true);
  await t.esperarEnvio();
  assert.equal(t.de('primeira_questao_vista').length, 1);
  assert.equal(t.de('app_aberto').length, 1);
  assert.deepEqual(t.de('app_aberto')[0].o, { us: 'instagram', uc: 'dez_stories', src: '' });
  assert.equal(t.de('app_aberto')[0].x, 'dia0');
  assert.equal(t.de('primeira_questao').length, 1);
  assert.match(t.de('primeira_questao')[0].x, /^(<30s|30-60s|1-3min|>3min)$/);
  // volta sem utm (ex.: abriu pelo ícone): origem de 1º toque se mantém, sem repetir eventos
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page, true);
  await t.esperarEnvio();
  assert.equal(t.de('app_aberto').length, 1, 'app_aberto 1x por dia');
  assert.equal(t.de('primeira_questao').length, 1, 'primeira_questao 1x');
  assert.ok(t.corpos.every((c) => !c.includes('fbclid') && !c.includes('abc')), 'fbclid nunca vai para métricas');
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('paywall → checkout: paywall_visto e checkout_clicado com ponto de clique e origem', async () => {
  const t = await pagina({
    storage: { peq_onboarding: '1', peq_usuario: { nome: 'Aluno', email: EMAIL }, peq_estado: { respondidas: 10, xp: 50, acertos: 5, answeredIds: [] },
      peq_origem_primeira: { us: 'tiktok', uc: 'teste_a', src: '' } },
    api: { '/api/progresso': usuarioResp('gratis', { respondidas: 10 }) },
  });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#btn-jogar').click();
  await t.page.getByRole('heading', { name: /chegou nas 10 questões/ }).waitFor();
  // não navega de verdade para a Kiwify
  await t.page.route('https://pay.kiwify.com.br/**', (r) => r.fulfill({ body: 'checkout simulado' }));
  await t.page.getByRole('link', { name: 'Quero acesso total' }).click();
  await t.page.waitForURL(/pay\.kiwify\.com\.br\/Beender/);
  const destino = new URL(t.page.url());
  assert.equal(destino.searchParams.get('utm_content'), 'paywall_10', 'checkout continua com UTM');
  await t.page.waitForTimeout(400);
  assert.equal(t.de('paywall_visto').length, 1);
  assert.equal(t.de('paywall_visto')[0].x, 'paywall_10');
  assert.equal(t.de('checkout_clicado').length, 1);
  assert.equal(t.de('checkout_clicado')[0].x, 'paywall_10');
  assert.equal(t.de('checkout_clicado')[0].o.us, 'tiktok');
  assert.ok(t.corpos.every((c) => !c.includes('@')), 'sem e-mail nos eventos');
  await t.ctx.close();
});

await caso('ativação ?acesso=1 → acesso_ativado 1x (sem e-mail no evento)', async () => {
  const t = await pagina({ api: { '/api/cadastro': usuarioResp('premium'), '/api/progresso': usuarioResp('premium') } });
  await t.page.goto(BASE + '/quiz.html?acesso=1');
  assert.equal(await t.page.locator('#onboarding.show').count(), 0);
  await t.page.getByLabel('Seu nome').fill('Aluno');
  await t.page.getByLabel('E-mail usado na compra').fill(EMAIL);
  await t.page.getByRole('button', { name: 'Ativar meu acesso' }).click();
  await t.page.getByRole('heading', { name: 'Plano Gabarite ativo!' }).waitFor();
  await t.page.getByRole('button', { name: 'Começar a estudar agora' }).click();
  await responder(t.page, true);
  await t.esperarEnvio();
  assert.equal(t.de('acesso_ativado').length, 1);
  assert.equal(t.de('cadastro').length, 1);
  assert.equal(t.de('primeira_questao').length, 1);
  assert.ok(t.corpos.every((c) => !c.includes('@') && !c.includes('Aluno')));
  await t.ctx.close();
});

await caso('retorno D1 e D7 disparam 1x, com coorte', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { primeiroDia: ontem(1), coorte: 'novo', respondidas: 3, answeredIds: [] } } });
  await t.page.goto(BASE + '/quiz.html'); await t.esperarEnvio();
  await t.page.reload(); await t.esperarEnvio();
  assert.equal(t.de('retorno_d1').length, 1);
  assert.equal(t.de('retorno_d1')[0].x, 'novo');
  assert.equal(t.de('app_aberto')[0].x, 'retorno');
  await t.ctx.close();
  const t7 = await pagina({ storage: { peq_onboarding: '1', peq_estado: { primeiroDia: ontem(8), coorte: 'novo', respondidas: 3, answeredIds: [] } } });
  await t7.page.goto(BASE + '/quiz.html'); await t7.esperarEnvio();
  assert.equal(t7.de('retorno_d7').length, 1);
  assert.equal(t7.de('retorno_d1').length, 0);
  await t7.ctx.close();
});

await caso('quem já usava o app antes das métricas entra como coorte "legado"', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { respondidas: 30, answeredIds: [] } } });
  await t.page.goto(BASE + '/quiz.html');
  assert.equal(await t.page.evaluate(() => estado.coorte), 'legado');
  await t.ctx.close();
});

await caso('caderno de erros: errou → agenda amanhã → revisar hoje → acertou avança (3 dias); persiste', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  assert.equal(await t.page.locator('#card-caderno').isVisible(), false, 'vazio não aparece');
  await t.page.locator('#btn-jogar').click();
  await responder(t.page, false);
  assert.match(await t.page.locator('#feedback').innerText(), /revisa essa amanhã/);
  const idErrada = await t.page.evaluate(() => atual.id);
  await t.page.locator('.quiz-head .icon-btn').click();
  await t.page.locator('#card-caderno').waitFor();
  // revisão espaçada: o erro de hoje só volta amanhã
  assert.match(await t.page.locator('#card-caderno').innerText(), /Revisão de hoje em dia/);
  assert.match(await t.page.locator('#card-caderno').innerText(), /Próxima revisão amanhã/);
  // simula a chegada de amanhã
  await t.page.evaluate((id) => { estado.revisao[id].p = hoje(); salvar(); }, idErrada);
  await t.page.reload();
  await t.page.locator('#card-caderno').waitFor();
  assert.match(await t.page.locator('#card-caderno').innerText(), /1 questão pra revisar hoje/);
  await t.page.getByRole('button', { name: /Revisar hoje/ }).click();
  assert.equal(await t.page.evaluate(() => atual.id), idErrada);
  const xpAntes = await t.page.evaluate(() => estado.xp);
  await responder(t.page, true);
  assert.match(await t.page.locator('#feedback').innerText(), /volta em 3 dias/);
  assert.equal(await t.page.evaluate(() => estado.xp), xpAntes + 5);
  await t.page.getByRole('button', { name: 'Ver resultado' }).click();
  await t.page.getByRole('heading', { name: /Revisão de hoje: 1 de 1/ }).waitFor();
  await t.page.reload();
  assert.deepEqual(await t.page.evaluate(() => estado.erradas), [idErrada], 'continua no caderno até fixar');
  assert.equal(await t.page.evaluate((id) => estado.revisao[id].n, idErrada), 1);
  assert.match(await t.page.locator('#card-caderno').innerText(), /Próxima revisão em 3 dias/);
  // revisão não consome o limite grátis
  assert.equal(await t.page.evaluate(() => estado.respondidas), 1);
  await t.esperarEnvio();
  assert.equal(t.de('revisao_erros').length, 1);
  await t.ctx.close();
});

await caso('meta diária: escolher 3 no Perfil persiste, aparece no início e dispara meta_batida 1x', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_usuario: { nome: 'Aluno', email: EMAIL } }, api: { '/api/progresso': usuarioResp('gratis') } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#nav-perfil').click();
  await t.page.getByRole('button', { name: '3', exact: true }).click();
  assert.equal(await t.page.getByRole('button', { name: '3', exact: true }).getAttribute('aria-pressed'), 'true');
  await t.page.reload();
  assert.equal(await t.page.evaluate(() => metaDiaria()), 3);
  assert.match(await t.page.locator('#nivel-sub').innerText(), /de 3 questões/);
  await t.page.locator('#btn-jogar').click();
  for (let i = 0; i < 4; i++) {
    await responder(t.page, i % 2 === 0);
    if (i === 2) { // 3ª questão fecha a meta: celebração aparece 1x e fecha sem travar
      await t.page.locator('#modal-meta.show').waitFor();
      await t.page.getByRole('button', { name: 'Continuar', exact: true }).click();
    }
    await t.page.locator('#rap-fb.show .btn, #feedback.show > .btn').first().click();
  }
  assert.equal(await t.page.locator('#modal-meta.show').count(), 0, 'celebra só 1x por dia');
  await t.esperarEnvio();
  assert.equal(t.de('meta_batida').length, 1);
  assert.equal(t.de('meta_batida')[0].x, '3');
  await t.ctx.close();
});

await caso('offline: eventos ficam na fila e vão quando a internet volta', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  await t.esperarEnvio();
  const antes = t.eventos.length;
  await t.ctx.setOffline(true);
  await t.page.locator('#btn-jogar').click();
  await responder(t.page, true);
  await t.page.waitForTimeout(1800);
  assert.equal(t.eventos.length, antes);
  assert.ok((await t.page.evaluate(() => JSON.parse(localStorage.getItem('peq_ev_fila')).length)) >= 1);
  await t.ctx.setOffline(false);
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await t.page.waitForTimeout(2200);
  assert.equal(t.de('primeira_questao').length, 1);
  assert.equal(await t.page.evaluate(() => JSON.parse(localStorage.getItem('peq_ev_fila')).length), 0);
  await t.ctx.close();
});

await caso('painel interno: mostra funil a partir de agregados e não contém @; 404 explica como ligar', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  let status = 404;
  await page.route('**/api/metricas**', (r) => {
    if (r.request().headers().authorization !== 'Bearer tok-teste') status = status === 404 ? 404 : 401;
    if (status === 404) return r.fulfill({ status: 404, json: { ok: false } });
    return r.fulfill({ json: { ok: true, dias: 30,
      funil: [{ evento: 'app_aberto', total: 40 }, { evento: 'primeira_questao', total: 30 }, { evento: 'paywall_visto', total: 6 }, { evento: 'checkout_clicado', total: 2 }],
      porDia: [], porOrigem: [{ origem: 'instagram', campanha: 'dez', evento: 'app_aberto', total: 40 }], porDetalhe: [],
      assinaturas: [{ produto: 'Plano Gabarite', situacao: 'ativa', total: 1 }], contas: [{ plano: 'premium', total: 1 }] } });
  });
  await page.goto(BASE + '/metricas.html');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
  await page.getByLabel('Token do painel').fill('tok-teste');
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByText(/Painel desativado/).waitFor();
  status = 200;
  await page.getByRole('button', { name: 'Carregar' }).click();
  await page.getByRole('heading', { name: /^Funil \(/ }).waitFor();
  const texto = await page.locator('main').innerText();
  assert.match(texto, /Respondeu a 1ª questão/);
  assert.match(texto, /75% da anterior/);
  assert.ok(!texto.includes('@'));
  await ctx.close();
});

await caso('painel: "Lembrar token" é opt-in, só salva após 200, auto-carrega ao reabrir, 401 esquece, "Esquecer token" apaga; token nunca na URL', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const urls = [];
  let valido = 'tok-lembrar-ficticio-0001';
  const consoleMsgs = [];
  const abrir = async (sufixo = '') => {
    const page = await ctx.newPage();
    page.on('console', (m) => consoleMsgs.push(m.text()));
    page.on('request', (r) => urls.push(r.url()));
    await page.route('**/api/metricas**', (r) => {
      if (r.request().headers().authorization !== 'Bearer ' + valido) return r.fulfill({ status: 401, json: { ok: false } });
      return r.fulfill({ json: { ok: true, dias: 30, funil: [{ evento: 'app_aberto', total: 5 }], porDia: [], porOrigem: [], porDetalhe: [], assinaturas: [], contas: [] } });
    });
    await page.goto(BASE + '/metricas.html' + sufixo);
    return page;
  };
  const salvo = (page) => page.evaluate(() => localStorage.getItem('peq_metricas_token_lembrado'));
  const estado = (page) => page.evaluate(() => document.body.dataset.estado);

  // 1) sem token salvo: campo vazio, não carrega nada, estado sem-token
  let p = await abrir();
  assert.equal(await p.locator('#token').inputValue(), '');
  assert.equal(await p.locator('#lembrar').isChecked(), false, 'opt-in: desmarcado por padrão');
  await p.waitForTimeout(300);
  assert.equal(await estado(p), 'sem-token');
  await p.getByRole('button', { name: 'Carregar' }).click();
  assert.match(await p.locator('#erro').innerText(), /Sem token/);
  // 2) token errado + lembrar marcado: NÃO salva
  await p.getByLabel('Token do painel').fill('tok-errado');
  await p.getByLabel('Lembrar token neste navegador').check();
  await p.getByRole('button', { name: 'Carregar' }).click();
  await p.getByText(/Token inválido/).waitFor();
  assert.equal(await salvo(p), null, 'não salva token que falhou');
  // 3) token certo sem lembrar: carrega e não salva
  await p.getByLabel('Lembrar token neste navegador').uncheck();
  await p.getByLabel('Token do painel').fill(valido);
  await p.getByRole('button', { name: 'Carregar' }).click();
  await p.getByRole('heading', { name: /^Funil \(/ }).waitFor();
  assert.equal(await salvo(p), null, 'sem opt-in, nada no localStorage');
  // 4) com lembrar: salva só depois do 200
  await p.getByLabel('Lembrar token neste navegador').check();
  await p.getByRole('button', { name: 'Carregar' }).click();
  await p.waitForFunction(() => document.body.dataset.estado === 'ok');
  assert.equal(await salvo(p), valido);
  await p.close();
  // 5) reabrir (aba nova, mesmo perfil): auto-carrega sem digitar
  p = await abrir();
  await p.getByRole('heading', { name: /^Funil \(/ }).waitFor();
  assert.equal(await estado(p), 'ok');
  assert.equal(await p.locator('#lembrar').isChecked(), true);
  assert.match(await p.locator('#status').innerText(), /dados carregados/);
  await p.close();
  // 6) token rotacionado na Vercel: 401 apaga o lembrado
  valido = 'tok-lembrar-ficticio-0002';
  p = await abrir();
  await p.getByText(/token lembrado não vale mais/).waitFor();
  assert.equal(await estado(p), 'token-invalido');
  assert.equal(await salvo(p), null);
  // 7) "Esquecer token" apaga tudo
  await p.getByLabel('Token do painel').fill(valido);
  await p.getByLabel('Lembrar token neste navegador').check();
  await p.getByRole('button', { name: 'Carregar' }).click();
  await p.waitForFunction(() => document.body.dataset.estado === 'ok');
  await p.getByRole('button', { name: 'Esquecer token' }).click();
  assert.equal(await salvo(p), null);
  assert.equal(await p.evaluate(() => sessionStorage.getItem('peq_metricas_token')), null);
  assert.equal(await p.locator('#token').inputValue(), '');
  assert.equal(await estado(p), 'sem-token');
  await p.close();
  p = await abrir();
  await p.waitForTimeout(300);
  assert.equal(await estado(p), 'sem-token', 'depois de esquecer, não auto-carrega');
  // 8) token na URL é ignorado e some da barra
  await p.close();
  p = await abrir('?token=' + valido);
  await p.waitForTimeout(300);
  assert.equal(new URL(p.url()).search, '', 'token tirado da URL');
  assert.equal(await p.locator('#token').inputValue(), '', 'token da URL não é usado');
  // nenhum pedido levou token na URL; nada no console
  assert.ok(urls.filter((u) => u.includes('/api/')).every((u) => !u.includes('tok-')), 'token nunca vai na URL da API');
  assert.ok(consoleMsgs.every((m) => !m.includes('tok-')), 'token nunca no console');
  await ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
