// UTM do 1º acesso no cadastro + tráfego de teste SÓ explícito (utm_source=teste
// ou aparelho marcado t:1) separado das métricas reais; peq_app_teste é campanha real. Postgres LOCAL, dados fictícios (example.com).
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

test('peq_app_teste é campanha REAL: conta não é teste; teste só com utm_source=teste ou t:1', async () => {
  await chamar(cadastro, { nome: 'Aluna', email: 'anuncio@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'peq_app_teste', src: '' } });
  assert.deepEqual(await linhaUsuario('anuncio@example.com'), { origem: 'quiz', utm_origem: 'instagram', utm_campanha: 'peq_app_teste', teste: false });
  await chamar(cadastro, { nome: 'Dono', email: 'dono1@example.com', origem: 'quiz', utm: { us: 'teste', uc: 'qualquer', src: '' } });
  assert.equal((await linhaUsuario('dono1@example.com')).teste, true, 'utm_source=teste');
  await chamar(cadastro, { nome: 'Dono', email: 'dono2@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'dez', src: '', t: 1 } });
  assert.equal((await linhaUsuario('dono2@example.com')).teste, true, 'aparelho marcado (?peq_teste=1)');
  await chamar(cadastro, { nome: 'X', email: 'x@example.com', origem: 'quiz', utm: { us: 'qa_test', uc: 'teste_ads', src: 'test' } });
  assert.equal((await linhaUsuario('x@example.com')).teste, false, '"test"/"teste" no meio do nome não é teste');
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

test('eventos: peq_app_teste conta como real; só utm_source=teste ou t:1 vão para "teste"; painel separa', async () => {
  const ev = (e, o, extra = {}) => ({ e, o, p: 'inapp', x: '-', ...extra });
  await chamar(evento, { eventos: [
    ev('app_aberto', { us: 'instagram', uc: 'dez', src: '' }),
    ev('app_aberto', { us: 'instagram', uc: 'peq_app_teste', src: '' }),
    ev('primeira_questao', { us: 'instagram', uc: 'peq_app_teste', src: '' }),
    ev('app_aberto', { us: 'teste', uc: 'peq_app_teste', src: '' }), // dono com utm_source=teste
    ev('app_aberto', { us: '', uc: '', src: '' }, { t: 1 }), // aparelho marcado com ?peq_teste=1
  ] });
  const l = await consultar("SELECT evento, origem, campanha, contagem FROM eventos_diarios ORDER BY origem, campanha, evento");
  assert.deepEqual(l, [
    { evento: 'app_aberto', origem: 'instagram', campanha: 'dez', contagem: 1 },
    { evento: 'app_aberto', origem: 'instagram', campanha: 'peq_app_teste', contagem: 1 },
    { evento: 'primeira_questao', origem: 'instagram', campanha: 'peq_app_teste', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: '-', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
  ]);
  await chamar(cadastro, { nome: 'R', email: 'r@example.com', origem: 'quiz', utm: { us: 'instagram', uc: 'peq_app_teste', src: '' } });
  await chamar(cadastro, { nome: 'T', email: 't@example.com', origem: 'quiz', utm: { us: 'teste', uc: 'peq_app_teste', src: '' } });
  const p = await painel();
  assert.equal(p.status, 200);
  const funil = Object.fromEntries(p.corpo.funil.map((r) => [r.evento, r.total]));
  assert.deepEqual(funil, { app_aberto: 2, primeira_questao: 1 }, 'funil real inclui peq_app_teste, sem o teste');
  assert.deepEqual(p.corpo.contas, [{ plano: 'gratis', total: 1 }], 'contas reais sem teste');
  assert.deepEqual(p.corpo.cadastrosPorOrigem, [{ utm_origem: 'instagram', utm_campanha: 'peq_app_teste', total: 1 }]);
  assert.deepEqual(p.corpo.cadastrosTeste, [{ utm_origem: 'teste', utm_campanha: 'peq_app_teste', total: 1 }]);
  assert.deepEqual(p.corpo.teste, { eventos: 2, contas: 1 });
  assert.ok(!p.texto.includes('@'), 'painel sem e-mail');
  const comTeste = await painel('&incluir_teste=1');
  assert.equal(Object.fromEntries(comTeste.corpo.funil.map((r) => [r.evento, r.total])).app_aberto, 4);
});

test('docs/metricas.sql: reclassificação peq_app_teste move para real (menos o cadastro de teste), é idempotente e reversível', async () => {
  const { readFile } = await import('node:fs/promises');
  const sqlDoc = await readFile(new URL('../docs/metricas.sql', import.meta.url), 'utf8');
  const secao = sqlDoc.slice(sqlDoc.indexOf('-- R1) BACKUP'));
  const trecho = (de, ate) => secao.slice(secao.indexOf(de), secao.indexOf(ate));
  const comandos = (txt) => txt.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((c) => c.trim()).filter(Boolean);
  const descomentar = (txt) => txt.split('\n').map((l) => l.replace(/^-- ?/, '')).join('\n');
  const rodar = async (txt) => { for (const c of comandos(txt)) await consultar(c); };
  // estado histórico: regra antiga gravou o anúncio real como 'teste'
  const ev = (e, o, extra = {}) => ({ e, o, p: 'inapp', x: '-', ...extra });
  await chamar(evento, { eventos: [
    ev('app_aberto', { us: 'instagram', uc: 'peq_app_teste', src: '' }, { t: 1 }),
    ev('app_aberto', { us: 'instagram', uc: 'peq_app_teste', src: '' }, { t: 1 }),
    ev('primeira_questao', { us: 'instagram', uc: 'peq_app_teste', src: '' }, { t: 1 }),
    ev('cadastro', { us: 'instagram', uc: 'peq_app_teste', src: '' }, { t: 1 }), // conta de teste conhecida
    ev('app_aberto', { us: 'teste', uc: 'outra', src: '' }), // teste explícito: fica
  ] });
  await consultar('DROP TABLE IF EXISTS eventos_teste_backup_20261222');
  const R12 = trecho('-- R1) BACKUP', '-- R3) CONTAS');
  await rodar(R12);
  const depois = await consultar('SELECT evento, origem, campanha, contagem FROM eventos_diarios ORDER BY origem, campanha, evento');
  assert.deepEqual(depois, [
    { evento: 'app_aberto', origem: 'reclassificado', campanha: 'peq_app_teste', contagem: 2 },
    { evento: 'primeira_questao', origem: 'reclassificado', campanha: 'peq_app_teste', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: 'outra', contagem: 1 },
    { evento: 'cadastro', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
  ]);
  await rodar(trecho('-- R2) RECLASSIFICAR', '-- R3) CONTAS')); // de novo: não move nada
  assert.deepEqual(await consultar('SELECT evento, origem, campanha, contagem FROM eventos_diarios ORDER BY origem, campanha, evento'), depois, 'idempotente');
  const p = await painel();
  assert.equal(Object.fromEntries(p.corpo.funil.map((r) => [r.evento, r.total])).app_aberto, 2, 'reclassificado entra no funil real');
  // desfazer volta exatamente ao estado anterior
  const desfazer = descomentar(trecho('-- DESFAZER R2', '-- DESFAZER R3'));
  await rodar(desfazer.slice(desfazer.indexOf('BEGIN')));
  assert.deepEqual(await consultar("SELECT evento, origem, campanha, contagem FROM eventos_diarios ORDER BY origem, campanha, evento"), [
    { evento: 'app_aberto', origem: 'teste', campanha: 'outra', contagem: 1 },
    { evento: 'app_aberto', origem: 'teste', campanha: 'peq_app_teste', contagem: 2 },
    { evento: 'cadastro', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
    { evento: 'primeira_questao', origem: 'teste', campanha: 'peq_app_teste', contagem: 1 },
  ]);
  await consultar('DROP TABLE IF EXISTS eventos_teste_backup_20261222');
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
