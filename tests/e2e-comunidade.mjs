// E2E: convite por link, atribuição, autoindicação, compartilhar resultado,
// ligas/semanas sem usuários falsos e assinatura do desenvolvedor.
//   NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-comunidade.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765';
const EMAIL = 'aluno.teste@example.com';
const NOME = 'Aluno Teste';

const browser = await chromium.launch();
const resultados = [];
async function caso(nome, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push(['ok', nome, Date.now() - t0]); }
  catch (e) { resultados.push(['FALHOU', nome, Date.now() - t0, e.message.split('\n').slice(0, 6).join(' | ')]); }
}
async function pagina({ storage, device = devices['Pixel 7'] } = {}) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, storage);
  // captura de compartilhamentos (sem Web Share no desktop headless)
  await ctx.addInitScript(() => {
    window.__copiado = []; window.__aberto = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copiado.push(t); return Promise.resolve(); } } });
    window.open = (u) => { window.__aberto.push(u); return null; };
  });
  const page = await ctx.newPage();
  const eventos = [];
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route('**/api/**', async (route) => {
    const rota = new URL(route.request().url()).pathname;
    if (rota === '/api/evento') { for (const e of JSON.parse(route.request().postData() || '{}').eventos || []) eventos.push(e); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { ok: true, plano: 'gratis', usuario: { nome: NOME, email: EMAIL, plano: 'gratis' }, progresso: {} } });
  });
  const enviar = () => page.evaluate(() => enviarEventos()).then(() => page.waitForTimeout(300));
  return { ctx, page, eventos, erros, enviar, de: (n) => eventos.filter((e) => e.e === n) };
}
const LOGADO = { peq_onboarding: '1', peq_usuario: { nome: NOME, email: EMAIL } };

await caso('código de convite: formato seguro, estável no aparelho e diferente entre aparelhos', async () => {
  const a = await pagina({ storage: LOGADO });
  await a.page.goto(BASE + '/quiz.html');
  const c1 = await a.page.evaluate(() => codigoConvite());
  assert.match(c1, /^[0-9A-HJKMNP-TV-Z]{8}$/);
  await a.page.reload();
  assert.equal(await a.page.evaluate(() => codigoConvite()), c1, 'estável');
  const link = await a.page.evaluate(() => linkConvite());
  const u = new URL(link);
  assert.equal(u.searchParams.get('convite'), c1);
  assert.equal(u.searchParams.get('utm_source'), 'convite');
  assert.ok(!link.includes('@') && !link.includes('Aluno'), 'link não carrega dados de quem convida');
  const b = await pagina();
  await b.page.goto(BASE + '/quiz.html');
  const outros = new Set([c1]);
  for (let i = 0; i < 50; i++) outros.add(await b.page.evaluate(() => { localStorage.removeItem('peq_convite_codigo'); return codigoConvite(); }));
  assert.equal(outros.size, 51, 'códigos não se repetem');
  await a.ctx.close(); await b.ctx.close();
});

await caso('quem chega pelo convite: origem "convite" no funil e no checkout, evento 1x, 1º convite vale', async () => {
  const t = await pagina();
  await t.page.goto(BASE + '/quiz.html?convite=K7M2Q9XA&utm_source=convite&utm_medium=indicacao&utm_campaign=convite_app');
  await t.page.getByText(/chegou por convite/).waitFor();
  await t.page.getByRole('button', { name: 'Responder a 1ª questão' }).click();
  await t.page.locator('.question').waitFor();
  await t.enviar();
  assert.equal(t.de('convite_recebido').length, 1);
  assert.equal(t.de('convite_recebido')[0].o.us, 'convite');
  assert.equal(t.de('convite_recebido')[0].x, '-', 'o código não vai para as métricas');
  assert.equal(t.de('app_aberto')[0].o.uc, 'convite_app');
  const href = await t.page.evaluate(() => linkCheckoutGabarite('paywall_10'));
  assert.equal(new URL(href).searchParams.get('utm_source'), 'convite');
  assert.equal(new URL(href).pathname, '/Beender');
  // segundo convite não sobrescreve o primeiro nem gera outro evento
  await t.page.goto(BASE + '/quiz.html?convite=ZZZZ9999');
  await t.enviar();
  assert.equal(JSON.parse(await t.page.evaluate(() => localStorage.getItem('peq_convite_recebido'))).codigo, 'K7M2Q9XA');
  assert.equal(t.de('convite_recebido').length, 1);
  assert.deepEqual(t.erros, []);
  await t.ctx.close();
});

await caso('autoindicação no mesmo aparelho e código inválido são ignorados', async () => {
  const t = await pagina({ storage: LOGADO });
  await t.page.goto(BASE + '/quiz.html');
  const meu = await t.page.evaluate(() => codigoConvite());
  await t.page.goto(BASE + '/quiz.html?convite=' + meu);
  await t.page.goto(BASE + '/quiz.html?convite=abc<script>');
  await t.enviar();
  assert.equal(await t.page.evaluate(() => localStorage.getItem('peq_convite_recebido')), null);
  assert.equal(t.de('convite_recebido').length, 0);
  await t.ctx.close();
});

await caso('compartilhar convite: WhatsApp e copiar levam o link; texto honesto, sem prometer prêmio', async () => {
  const t = await pagina({ storage: LOGADO });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#nav-perfil').click();
  await t.page.getByRole('button', { name: 'WhatsApp' }).click();
  await t.page.getByRole('button', { name: 'Copiar link' }).click();
  const [aberto, copiado] = await t.page.evaluate(() => [window.__aberto, window.__copiado]);
  assert.match(decodeURIComponent(aberto[0]), /^https:\/\/wa\.me\/\?text=.*convite=/);
  assert.match(copiado[0], /\?convite=[0-9A-Z]{8}&utm_source=convite/);
  const tudo = decodeURIComponent(aberto[0]) + (await t.page.locator('#view-perfil').innerText());
  assert.ok(!/ganhe|ganha |prêmio|recompensa|dias grátis|dias premium/i.test(tudo), 'não promete recompensa inativa');
  await t.enviar();
  assert.deepEqual(t.de('convite_compartilhado').map((e) => e.x).sort(), ['copiar', 'whatsapp']);
  await t.ctx.close();
});

await caso('compartilhar resultado: texto e card sem nome/e-mail, com link de convite; card PNG 1080x1350', async () => {
  const t = await pagina({ storage: { ...LOGADO, peq_estado: { xp: 120, acertos: 9, respondidas: 12, streak: 4, lastDay: (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(), answeredIds: [] } } });
  await t.page.goto(BASE + '/quiz.html');
  const textos = await t.page.evaluate(async () => {
    const escritos = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (txt, ...r) { escritos.push(String(txt)); return orig.call(this, txt, ...r); };
    const blob = await gerarCardResultado();
    const bmp = await createImageBitmap(blob);
    return { escritos, w: bmp.width, h: bmp.height, tipo: blob.type };
  });
  assert.equal(textos.tipo, 'image/png');
  assert.deepEqual([textos.w, textos.h], [1080, 1350]);
  const noCard = textos.escritos.join(' | ');
  assert.match(noCard, /9\/12/); assert.match(noCard, /120 XP/); assert.match(noCard, /4 dias/);
  assert.ok(!noCard.includes('Aluno') && !noCard.includes('@'), noCard);
  await t.page.locator('#nav-ranking').click();
  await t.page.getByRole('button', { name: 'Compartilhar meu resultado' }).click();
  await t.page.waitForFunction(() => window.__copiado.length > 0);
  const texto = await t.page.evaluate(() => window.__copiado[0]);
  assert.match(texto, /9\/12 acertos/);
  assert.match(texto, /\?convite=[0-9A-Z]{8}/);
  assert.ok(!texto.includes('Aluno') && !texto.includes('@'), texto);
  await t.enviar();
  assert.equal(t.de('resultado_compartilhado')[0].x, 'texto');
  await t.ctx.close();
});

await caso('ligas: semana anterior vai para o histórico, recorde calculado, sem usuários falsos', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1', peq_estado: { xp: 300, respondidas: 20, answeredIds: [], semanaXP: { semana: '2026-12-07', xp: 130 } } } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.evaluate(() => { ganharXP(10); salvar(); });
  const hist = await t.page.evaluate(() => estado.historicoLigas);
  assert.deepEqual(hist, [{ semana: '2026-12-07', xp: 130, liga: 'Ouro' }]);
  assert.equal(await t.page.evaluate(() => estado.recordeSemanaXP), 130);
  await t.page.locator('#nav-ranking').click();
  assert.equal(await t.page.locator('.semana-item').count(), 1);
  assert.match(await t.page.locator('#ranking-semanas').innerText(), /recorde semanal \(130 XP\)/);
  const comunidade = await t.page.locator('#ranking-comunidade').innerText();
  assert.match(comunidade, /não vamos inventar um placar/);
  assert.equal(await t.page.locator('#ranking-comunidade .semana-item, #ranking-comunidade li').count(), 0, 'nenhuma lista de outras pessoas');
  await t.ctx.close();
});

await caso('ligas: estado vazio digno para quem ainda não tem semana', async () => {
  const t = await pagina({ storage: { peq_onboarding: '1' } });
  await t.page.goto(BASE + '/quiz.html');
  await t.page.locator('#nav-ranking').click();
  assert.match(await t.page.locator('#ranking-semanas').innerText(), /Responda questões esta semana/);
  await t.page.getByRole('button', { name: 'Convidar alguém' }).waitFor();
  await t.ctx.close();
});

await caso('marca do desenvolvedor: discreta no Perfil, abre "Sobre" com contato; fora do Início e do quiz', async () => {
  const t = await pagina({ storage: LOGADO, device: devices['iPhone 13'] });
  await t.page.goto(BASE + '/quiz.html');
  assert.equal(await t.page.locator('#view-inicio').getByText('Desenvolvido por').count(), 0);
  await t.page.locator('#nav-perfil').click();
  const assinatura = t.page.getByRole('button', { name: /Desenvolvido por Jhon/ });
  const estilo = await assinatura.evaluate((b) => ({ fs: parseFloat(getComputedStyle(b).fontSize), h: b.offsetHeight }));
  assert.ok(estilo.fs <= 13.5, 'texto pequeno: ' + estilo.fs);
  assert.ok(estilo.h >= 44, 'mas com alvo de toque >= 44px: ' + estilo.h);
  await assinatura.click();
  const sobre = await t.page.locator('#modal-sobre').innerText();
  assert.match(sobre, /Desenvolvido por Jhon/);
  assert.equal(await t.page.locator('#modal-sobre a[href^="https://wa.me/"]').count(), 1);
  await t.page.keyboard.press('Escape');
  assert.equal(await t.page.locator('#modal-sobre.show').count(), 0);
  // sem perfil logado também tem
  await t.page.evaluate(() => { localStorage.removeItem('peq_usuario'); renderPerfil(); });
  await t.page.getByRole('button', { name: /Desenvolvido por Jhon/ }).waitFor();
  const html = await t.page.content();
  assert.ok(!/encontrando o ouro/i.test(html));
  await t.ctx.close();
});

await browser.close();
for (const r of resultados) console.log(r[0].padEnd(7), r[1], `(${r[2]} ms)`, r[3] ? '\n        ' + r[3] : '');
const falhas = resultados.filter((r) => r[0] !== 'ok').length;
console.log(`\n${resultados.length - falhas} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
