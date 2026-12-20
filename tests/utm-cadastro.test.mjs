// UTM do 1º acesso no cadastro + tráfego de teste (ex.: utm_campaign=peq_app_teste)
// separado das métricas reais. Postgres LOCAL, dados fictícios (example.com).
//   TEST_DATABASE_URL=postgres://... node --import ./tests/registrar-loader.mjs --test tests/utm-cadastro.test.mjs
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
process.env.METRICAS_TOKEN = 'token-de-teste-com-mais-de-32-caracteres-ok';

const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const cadastro = (await import('../api/cadastro.js')).default;
const progresso = (await import('../api/progresso.js')).default;
const evento = (await import('../api/evento.js')).default;
const metricas = (await import('../api/metricas.js')).default;
const webhook = (await import('../api/webhook-kiwify.js')).default;
const _db = await import('../api/_db.js');

function chamar(handler, corpo, { metodo = 'POST', url = '/api/x', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const res = { statusCode: 0, setHeader() {}, end(t) { resolve({ status: this.statusCode, corpo: JSON.parse(t), texto: t }); } };
    Promise.resolve(handler({ method: metodo, url, headers, body: corpo }, res)).catch(reject);
  });
}
const painel = (q = '') => chamar(metricas, undefined, { metodo: 'GET', url: '/api/metricas?dias=30' + q, headers: { authorization: 'Bearer ' + process.env.METRICAS_TOKEN } });
const linhaUsuario = async (email) => (await consultar('SELECT origem, utm_origem, utm_campanha, teste FROM usuarios WHERE email = $1', [email]))[0];

beforeEach(async () => {
  await consultar('DROP TABLE IF EXISTS eventos_diarios');
  await consultar('DROP TABLE IF EXISTS usuarios');
  await consultar('DROP TABLE IF EXISTS assinaturas');
  _db.reiniciarTabelasParaTeste();
});
after(async () => { await fecharPool(); });

test('cadastro grava a UTM do 1º acesso sem mexer na origem de consentimento', async () => {
  const r = await chamar(cadastro, { nome: 'Aluna', email: 'real@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'dez_stories', src: '' } });
  assert.equal(r.status, 200);
  assert.deepEqual(await linhaUsuario('real@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'dez_stories', teste: false });
});

test('peq_app_teste: cadastro marcado como teste e campanha preservada (não truncada)', async () => {
  await chamar(cadastro, { nome: 'Jhon teste', email: 'teste.dono@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'peq_app_teste', src: '' } });
  assert.deepEqual(await linhaUsuario('teste.dono@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'peq_app_teste', teste: true });
});

test('sem UTM no 1º acesso: grava "direto" (nunca fica sem origem); cliente antigo sem campo: NULL, não inventa', async () => {
  await chamar(cadastro, { nome: 'A', email: 'direto@example.com', origem: 'quiz', utm: { us: '', uc: '', src: '' } });
  assert.deepEqual(await linhaUsuario('direto@example.com'), { origem: 'quiz', utm_origem: 'direto', utm_campanha: '-', teste: false });
  await chamar(cadastro, { nome: 'B', email: 'antigo@example.com', origem: 'quiz' });
  const b = await linhaUsuario('antigo@example.com');
  assert.equal(b.utm_origem, null); assert.equal(b.teste, false);
});

test('1º toque não é sobrescrito: recadastro/progresso com outra UTM mantém a original', async () => {
  await chamar(cadastro, { nome: 'A', email: 'a@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'dez', src: '' } });
  await chamar(cadastro, { nome: 'A', email: 'a@example.com', origem: 'quiz', utm: { us: 'whatsapp', uc: 'outra', src: '' } });
  await chamar(progresso, { email: 'a@example.com', utm: { us: 'google', uc: 'x', src: '' } });
  const u = await linhaUsuario('a@example.com');
  assert.equal(u.utm_origem, 'instagram'); assert.equal(u.utm_campanha, 'dez');
});

test('comprador criado pelo webhook (sem UTM) recebe a UTM quando entra no app; plano intacto', async () => {
  await consultar('SELECT 1');
  await _db.garantirTabelas();
  await consultar("INSERT INTO usuarios (nome, email, plano, origem) VALUES ('C', 'comprador@example.com', 'premium', 'webhook')");
  await chamar(cadastro, { nome: 'C', email: 'comprador@example.com', origem: 'quiz', utm: { us: 'bio', uc: '-', src: '' } });
  const u = (await consultar("SELECT plano, origem, utm_origem FROM usuarios WHERE email='comprador@example.com'"))[0];
  assert.deepEqual(u, { plano: 'premium', origem: 'webhook', utm_origem: 'bio' });
  void webhook;
});

test('valor malicioso/pessoal na UTM vira "outro" (nada de e-mail no banco)', async () => {
  await chamar(cadastro, { nome: 'A', email: 'x@example.com', origem: 'quiz', utm: { us: 'fulano@example.com', uc: '<script>', src: '' } });
  const u = await linhaUsuario('x@example.com');
  assert.equal(u.utm_origem, 'outro'); assert.equal(u.utm_campanha, 'outro');
});

test('eventos de teste vão para origem "teste" e ficam fora do funil real; painel mostra à parte', async () => {
  const ev = (e, o, extra = {}) => ({ e, o, p: 'android', x: '-', ...extra });
  await chamar(evento, { eventos: [
    ev('app_aberto', { us: 'instagram', uc: 'dez', src: '' }),
    ev('app_aberto', { us: 'instagram', uc: 'peq_app_teste', src: '' }),
    ev('cadastro', { us: 'instagram', uc: 'peq_app_teste', src: '' }),
    ev('app_aberto', { us: '', uc: '', src: '' }, { t: 1 }), // aparelho marcado como teste
  ] });
  const l = await consultar("SELECT evento, origem, campanha, contagem FROM eventos_diarios ORDER BY origem, campanha, evento");
  assert.deepEqual(l, [
    { evento: 'app_aberto', origem: 'instagram', campanha: 'dez', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: '-', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
    { evento: 'cadastro', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
  ]);
  await chamar(cadastro, { nome: 'R', email: 'r@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'dez', src: '' } });
  await chamar(cadastro, { nome: 'T', email: 't@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'peq_app_teste', src: '' } });
  const p = await painel();
  assert.equal(p.status, 200);
  const funil = Object.fromEntries(p.corpo.funil.map((r) => [r.evento, r.total]));
  assert.deepEqual(funil, { app_aberto: 1 }, 'funil real sem teste');
  assert.deepEqual(p.corpo.contas, [{ plano: 'gratis', total: 1 }], 'contas reais sem teste');
  assert.deepEqual(p.corpo.cadastrosPorOrigem, [{ utm_origem: 'instagram', utm_campanha: 'dez', total: 1 }]);
  assert.deepEqual(p.corpo.teste, { eventos: 3, contas: 1 });
  assert.ok(!p.texto.includes('@'), 'painel sem e-mail');
  const comTeste = await painel('&incluir_teste=1');
  assert.equal(Object.fromEntries(comTeste.corpo.funil.map((r) => [r.evento, r.total])).app_aberto, 3);
});

test('migração idempotente: rodar garantirTabelas de novo num banco antigo não apaga nada', async () => {
  await consultar(`CREATE TABLE usuarios (id SERIAL PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', email TEXT NOT NULL UNIQUE,
    plano TEXT NOT NULL DEFAULT 'gratis', xp INTEGER NOT NULL DEFAULT 0, acertos INTEGER NOT NULL DEFAULT 0, respondidas INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0, ultimo_dia DATE, criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), origem TEXT)`);
  await consultar("INSERT INTO usuarios (nome, email, xp, origem) VALUES ('Velho', 'velho@example.com', 70, 'isca')");
  await _db.garantirTabelas(); await _db.garantirTabelas();
  const u = (await consultar("SELECT xp, origem, utm_origem, utm_campanha, teste FROM usuarios WHERE email='velho@example.com'"))[0];
  assert.deepEqual(u, { xp: 70, origem: 'isca', utm_origem: null, utm_campanha: null, teste: false });
});
