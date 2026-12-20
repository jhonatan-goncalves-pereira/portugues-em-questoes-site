// Métricas agregadas: /api/evento e /api/metricas contra Postgres LOCAL.
// Dados fictícios. Rode com --test-concurrency=1 (compartilha o banco).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL.');
process.env.DATABASE_URL = 'postgres://shim-de-teste';
delete process.env.METRICAS_TOKEN;

const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const evento = (await import('../api/evento.js')).default;
const metricas = (await import('../api/metricas.js')).default;
const TOKEN = 'token-de-teste-com-mais-de-32-caracteres-ok';

function chamar(handler, { metodo = 'POST', corpo, url = '/api/x', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const res = { statusCode: 0, setHeader() {}, end(t) { resolve({ status: this.statusCode, corpo: JSON.parse(t), texto: t }); } };
    Promise.resolve(handler({ method: metodo, url, headers, body: corpo }, res)).catch(reject);
  });
}
const ev = (e, extra = {}) => ({ e, o: { us: 'instagram', uc: 'dez_stories', src: '' }, p: 'android', x: '-', ...extra });
async function linhas() {
  return consultar('SELECT evento, origem, campanha, plataforma, detalhe, contagem FROM eventos_diarios ORDER BY evento, detalhe');
}

beforeEach(async () => {
  await consultar('DROP TABLE IF EXISTS eventos_diarios'); // o código recria sozinho
  await consultar('DROP TABLE IF EXISTS usuarios');
  await consultar('DROP TABLE IF EXISTS assinaturas');
});
after(async () => { await fecharPool(); });

test('evento válido vira contador agregado com origem/campanha/plataforma', async () => {
  const r = await chamar(evento, { corpo: { eventos: [ev('app_aberto', { x: 'dia0' }), ev('primeira_questao', { x: '<30s' })] } });
  assert.equal(r.status, 200); assert.equal(r.corpo.n, 2);
  assert.deepEqual(await linhas(), [
    { evento: 'app_aberto', origem: 'instagram', campanha: 'dez_stories', plataforma: 'android', detalhe: 'dia0', contagem: 1 },
    { evento: 'primeira_questao', origem: 'instagram', campanha: 'dez_stories', plataforma: 'android', detalhe: '<30s', contagem: 1 },
  ]);
});

test('mesmo evento de novo soma no contador (sem linha por pessoa)', async () => {
  await chamar(evento, { corpo: { eventos: [ev('app_aberto')] } });
  await chamar(evento, { corpo: { eventos: [ev('app_aberto')] } });
  const l = await linhas();
  assert.equal(l.length, 1); assert.equal(l[0].contagem, 2);
});

test('src tem prioridade como origem; sem origem vira "direto"', async () => {
  await chamar(evento, { corpo: { eventos: [ev('app_aberto', { o: { us: 'quiz_app', uc: '', src: 'bio' } }), ev('cadastro', { o: {} })] } });
  const l = await linhas();
  assert.equal(l.find((x) => x.evento === 'app_aberto').origem, 'bio');
  assert.equal(l.find((x) => x.evento === 'cadastro').origem, 'direto');
});

test('nada com cara de dado pessoal entra no banco (e-mail, telefone, texto livre)', async () => {
  await chamar(evento, { corpo: { eventos: [
    ev('app_aberto', { o: { us: 'fulano@example.com', uc: '88999990000', src: '' }, x: 'Maria Silva' }),
    ev('cadastro', { x: 'x@y.com' }),
  ] } });
  const texto = JSON.stringify(await linhas());
  assert.ok(!texto.includes('@') && !texto.includes('8899') && !texto.includes('Maria'), texto);
  assert.ok(texto.includes('"outro"'));
});

test('evento fora da lista e plataforma inválida são descartados/normalizados; lote limitado a 20', async () => {
  const r = await chamar(evento, { corpo: { eventos: [{ e: 'drop table', o: {} }, ev('cadastro', { p: 'hacker' })] } });
  assert.equal(r.corpo.n, 1);
  assert.equal((await linhas())[0].plataforma, 'outro');
  const muitos = Array.from({ length: 30 }, () => ev('app_aberto'));
  const r2 = await chamar(evento, { corpo: { eventos: muitos } });
  assert.equal(r2.corpo.n, 20);
});

test('criação da tabela é idempotente (tabela já existente não quebra)', async () => {
  await chamar(evento, { corpo: { eventos: [ev('app_aberto')] } });
  await consultar(`CREATE TABLE IF NOT EXISTS eventos_diarios (dia DATE)`); // simula outra instância
  const r = await chamar(evento, { corpo: { eventos: [ev('app_aberto')] } });
  assert.equal(r.status, 200);
});

test('painel: desligado sem METRICAS_TOKEN (404), recusa token errado (401)', async () => {
  assert.equal((await chamar(metricas, { metodo: 'GET' })).status, 404);
  process.env.METRICAS_TOKEN = 'curto';
  assert.equal((await chamar(metricas, { metodo: 'GET' })).status, 404, 'token curto = desligado');
  process.env.METRICAS_TOKEN = TOKEN;
  try {
    assert.equal((await chamar(metricas, { metodo: 'GET', headers: { authorization: 'Bearer errado' } })).status, 401);
    assert.equal((await chamar(metricas, { metodo: 'GET', url: '/api/metricas?token=' + TOKEN })).status, 401, 'token na URL não vale');
  } finally { delete process.env.METRICAS_TOKEN; }
});

test('painel com token: só agregados, nenhum e-mail/nome mesmo com clientes no banco', async () => {
  // um assinante fictício, gravado como o webhook grava
  await consultar(`CREATE TABLE usuarios (id SERIAL PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', email TEXT NOT NULL UNIQUE, plano TEXT NOT NULL DEFAULT 'gratis')`);
  await consultar(`CREATE TABLE assinaturas (email TEXT NOT NULL, status TEXT NOT NULL DEFAULT '', produto TEXT NOT NULL DEFAULT '', PRIMARY KEY (email, produto))`);
  await consultar(`INSERT INTO usuarios (nome, email, plano) VALUES ('Cliente Ficticio', 'cliente.ficticio@example.com', 'premium')`);
  await consultar(`INSERT INTO assinaturas (email, status, produto) VALUES ('cliente.ficticio@example.com', 'premium', 'Plano Gabarite')`);
  await chamar(evento, { corpo: { eventos: [ev('app_aberto'), ev('checkout_clicado', { x: 'paywall_10' })] } });
  process.env.METRICAS_TOKEN = TOKEN;
  try {
    const r = await chamar(metricas, { metodo: 'GET', headers: { authorization: 'Bearer ' + TOKEN } });
    assert.equal(r.status, 200);
    assert.ok(!r.texto.includes('@') && !r.texto.includes('Ficticio'), r.texto);
    assert.deepEqual(r.corpo.assinaturas, [{ produto: 'Plano Gabarite', situacao: 'ativa', total: 1 }]);
    assert.deepEqual(r.corpo.contas, [{ plano: 'premium', total: 1 }]);
    assert.equal(r.corpo.funil.find((f) => f.evento === 'checkout_clicado').total, 1);
  } finally { delete process.env.METRICAS_TOKEN; }
});

test('painel funciona em banco sem as tabelas do app', async () => {
  process.env.METRICAS_TOKEN = TOKEN;
  try {
    const r = await chamar(metricas, { metodo: 'GET', headers: { authorization: 'Bearer ' + TOKEN } });
    assert.equal(r.status, 200); assert.deepEqual(r.corpo.assinaturas, []);
  } finally { delete process.env.METRICAS_TOKEN; }
});

test('medição por questão e sessão: acerto/erro por tema e modo viram contadores agregados', async () => {
  const r = await chamar(evento, { corpo: { eventos: [
    ev('questao_respondida', { x: 'a_crase' }), ev('questao_respondida', { x: 'a_crase' }),
    ev('questao_respondida', { x: 'e_concordancia_verbal' }),
    ev('sessao_iniciada', { x: 'revisao' }), ev('sessao_completa', { x: 'revisao' }),
    ev('questao_respondida', { x: 'e_Concordância verbal' }), // tema cru (com acento/espaço) não passa
  ] } });
  assert.equal(r.status, 200);
  const l = await linhas();
  const de = (e, d) => (l.find((x) => x.evento === e && x.detalhe === d) || {}).contagem;
  assert.equal(de('questao_respondida', 'a_crase'), 2);
  assert.equal(de('questao_respondida', 'e_concordancia_verbal'), 1);
  assert.equal(de('questao_respondida', 'outro'), 1);
  assert.equal(de('sessao_iniciada', 'revisao'), 1);
  assert.equal(de('sessao_completa', 'revisao'), 1);
  assert.ok(l.every((x) => x.origem === 'instagram' && x.campanha === 'dez_stories'), 'origem/UTM em todos');
});
