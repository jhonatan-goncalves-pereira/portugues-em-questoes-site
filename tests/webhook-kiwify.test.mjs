// Testes simulados do fluxo de pagamento:
//   webhook Kiwify -> assinaturas/usuarios -> plano no app (/api/cadastro,
//   /api/progresso). Rodam contra um Postgres LOCAL descartável, com dados
//   fictícios (example.com). Nunca use o banco de produção aqui.
//
// Como rodar (ver tests/README.md):
//   TEST_DATABASE_URL=postgres://... node --import ./tests/registrar-loader.mjs --test tests/
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('Defina TEST_DATABASE_URL (Postgres local de teste).');
}
// _db.js exige DATABASE_URL; o shim ignora o valor e usa TEST_DATABASE_URL.
process.env.DATABASE_URL = 'postgres://shim-de-teste';
delete process.env.KIWIFY_WEBHOOK_TOKEN;

const { consultar, fecharPool } = await import('./neon-pg-shim.mjs');
const webhook = (await import('../api/webhook-kiwify.js')).default;
const cadastro = (await import('../api/cadastro.js')).default;
const progresso = (await import('../api/progresso.js')).default;

const EMAIL = 'aluno.teste@example.com';

function chamar(handler, corpo, { metodo = 'POST', url = '/api/x', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 0,
      cabecalhos: {},
      setHeader(k, v) { this.cabecalhos[k] = v; },
      end(texto) { resolve({ status: this.statusCode, corpo: JSON.parse(texto) }); },
    };
    Promise.resolve(handler({ method: metodo, url, headers, body: corpo }, res)).catch(reject);
  });
}

// Formato do payload de pedido da Kiwify (campos fictícios), na ordem em
// que costumam vir: dados do pedido, Product, Customer, Commissions...
function pedidoKiwify({
  evento = 'order_approved',
  status = 'paid',
  email = EMAIL,
  produto = 'Plano Gabarite',
  assinatura = 'active',
  comissoesAntesDoCliente = false,
} = {}) {
  const pedido = {
    order_id: 'pedido-ficticio-1',
    order_ref: 'REF123',
    order_status: status,
    payment_method: 'pix',
    webhook_event_type: evento,
    Product: { product_id: 'prod-ficticio', product_name: produto },
  };
  const cliente = { full_name: 'Aluno Teste', first_name: 'Aluno', email, mobile: '+5500000000000' };
  const comissoes = {
    charge_amount: 990,
    commissioned_stores: [
      { id: 'loja', type: 'producer', custom_name: 'Produtor', email: 'produtor.ficticio@example.com', value: '9.00' },
    ],
  };
  if (comissoesAntesDoCliente) {
    pedido.Commissions = comissoes;
    pedido.Customer = cliente;
  } else {
    pedido.Customer = cliente;
    pedido.Commissions = comissoes;
  }
  pedido.TrackingParameters = { src: 'quiz_app', utm_source: 'quiz_app' };
  pedido.Subscription = { id: 'assinatura-ficticia', status: assinatura, plan: { name: 'Mensal', frequency: 'monthly' } };
  return pedido;
}

async function planoNoBanco(email = EMAIL) {
  const linhas = await consultar('SELECT plano FROM usuarios WHERE email = $1', [email]);
  return linhas[0] ? linhas[0].plano : null;
}

before(async () => {
  // Garante as tabelas pelo próprio código de produção (garantirTabelas).
  await chamar(webhook, { evento: 'ping' });
});

beforeEach(async () => {
  // As tabelas são recriadas aqui: o próximo garantirTabelas() roda o DDL de
  // novo (ALTERs idempotentes, ex.: colunas utm_* e teste).
  (await import('../api/_db.js')).reiniciarTabelasParaTeste();
  await consultar('DROP TABLE IF EXISTS usuarios');
  await consultar('DROP TABLE IF EXISTS assinaturas');
  // Recria com o DDL do _db.js (mesmo texto) para cada teste começar limpo.
  await consultar(`CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', email TEXT NOT NULL UNIQUE,
    plano TEXT NOT NULL DEFAULT 'gratis', xp INTEGER NOT NULL DEFAULT 0,
    acertos INTEGER NOT NULL DEFAULT 0, respondidas INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0, ultimo_dia DATE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), origem TEXT)`);
  await consultar(`CREATE TABLE assinaturas (
    email TEXT NOT NULL, status TEXT NOT NULL DEFAULT '', produto TEXT NOT NULL DEFAULT '',
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (email, produto))`);
});

after(async () => {
  await fecharPool();
});

test('compra aprovada (order_approved/paid) cria usuário premium e assinatura', async () => {
  const r = await chamar(webhook, pedidoKiwify());
  assert.equal(r.status, 200);
  assert.equal(r.corpo.plano, 'premium');
  assert.equal(await planoNoBanco(), 'premium');
  const ass = await consultar('SELECT email, status, produto FROM assinaturas');
  assert.deepEqual(ass, [{ email: EMAIL, status: 'premium', produto: 'Plano Gabarite' }]);
  const u = await consultar('SELECT nome, origem FROM usuarios');
  assert.deepEqual(u, [{ nome: 'Aluno Teste', origem: 'webhook' }]);
});

test('resposta do webhook não devolve e-mail, nome nem payload', async () => {
  const r = await chamar(webhook, pedidoKiwify());
  const texto = JSON.stringify(r.corpo);
  assert.ok(!texto.includes(EMAIL));
  assert.ok(!texto.includes('Aluno'));
});

test('reentrega do mesmo webhook é idempotente (não duplica nem rebaixa)', async () => {
  for (let i = 0; i < 3; i++) await chamar(webhook, pedidoKiwify());
  assert.equal(await planoNoBanco(), 'premium');
  assert.equal((await consultar('SELECT count(*)::int AS n FROM usuarios'))[0].n, 1);
  assert.equal((await consultar('SELECT count(*)::int AS n FROM assinaturas'))[0].n, 1);
});

test('e-mail com maiúsculas e espaços é normalizado', async () => {
  await chamar(webhook, pedidoKiwify({ email: '  Aluno.Teste@EXAMPLE.com  ' }));
  assert.equal(await planoNoBanco(EMAIL), 'premium');
});

test('cliente que se cadastra DEPOIS da compra entra premium (mesmo e-mail, outra caixa)', async () => {
  await chamar(webhook, pedidoKiwify());
  // Simula o app: o aluno digita o e-mail com maiúscula e espaço.
  await consultar('DELETE FROM usuarios'); // usuário ainda não existe no app
  const r = await chamar(cadastro, { nome: 'Aluno', email: ' ALUNO.teste@example.com ', origem: 'quiz' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.plano, 'premium');
});

test('cliente que já tinha conta grátis vira premium e o app descobre via /api/progresso', async () => {
  await chamar(cadastro, { nome: 'Aluno', email: EMAIL, origem: 'quiz', xp: 40, respondidas: 10 });
  assert.equal(await planoNoBanco(), 'gratis');
  await chamar(webhook, pedidoKiwify());
  const r = await chamar(progresso, { email: EMAIL, xp: 40, respondidas: 10 });
  assert.equal(r.corpo.plano, 'premium');
  assert.equal(r.corpo.progresso.xp, 40, 'progresso anterior preservado');
});

test('e-mail diferente do da compra continua grátis (comportamento esperado, depende de orientação na UX)', async () => {
  await chamar(webhook, pedidoKiwify());
  const r = await chamar(cadastro, { nome: 'Aluno', email: 'outro.email@example.com', origem: 'quiz' });
  assert.equal(r.corpo.plano, 'gratis');
});

test('Pix gerado / aguardando pagamento é ignorado e não rebaixa quem já pagou', async () => {
  await chamar(webhook, pedidoKiwify());
  const r = await chamar(webhook, pedidoKiwify({ evento: 'pix_created', status: 'waiting_payment' }));
  assert.equal(r.corpo.ignorado, true);
  assert.equal(await planoNoBanco(), 'premium');
});

test('renovação de assinatura mantém premium', async () => {
  await chamar(webhook, pedidoKiwify());
  await chamar(webhook, pedidoKiwify({ evento: 'subscription_renewed', status: 'paid' }));
  assert.equal(await planoNoBanco(), 'premium');
});

for (const [evento, status] of [
  ['order_refunded', 'refunded'],
  ['chargeback', 'chargedback'],
  ['subscription_canceled', 'paid'],
]) {
  test(`${evento} rebaixa para grátis (usuário e assinatura)`, async () => {
    await chamar(webhook, pedidoKiwify());
    const r = await chamar(webhook, pedidoKiwify({ evento, status, assinatura: 'canceled' }));
    assert.equal(r.corpo.plano, 'gratis');
    assert.equal(await planoNoBanco(), 'gratis');
    // E o app não volta a liberar premium no próximo sync.
    const p = await chamar(progresso, { email: EMAIL });
    assert.equal(p.corpo.plano, 'gratis');
  });
}

test('payload sem e-mail ou com evento desconhecido responde 200 e não altera nada', async () => {
  const r = await chamar(webhook, { webhook_event_type: 'order_approved', order_status: 'paid' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.ignorado, true);
  assert.equal((await consultar('SELECT count(*)::int AS n FROM usuarios'))[0].n, 0);
});

test('token: com KIWIFY_WEBHOOK_TOKEN definido, recusa sem token e aceita com ?token=', async () => {
  process.env.KIWIFY_WEBHOOK_TOKEN = 'token-de-teste';
  try {
    const sem = await chamar(webhook, pedidoKiwify());
    assert.equal(sem.status, 401);
    const com = await chamar(webhook, pedidoKiwify(), { url: '/api/webhook-kiwify?token=token-de-teste' });
    assert.equal(com.status, 200);
    assert.equal(await planoNoBanco(), 'premium');
  } finally {
    delete process.env.KIWIFY_WEBHOOK_TOKEN;
  }
});

test('BUG CORRIGIDO: se Commissions vier antes de Customer, o premium vai para o COMPRADOR, não para o produtor', async () => {
  await chamar(webhook, pedidoKiwify({ comissoesAntesDoCliente: true }));
  assert.equal(await planoNoBanco(EMAIL), 'premium', 'comprador precisa ficar premium');
  assert.equal(await planoNoBanco('produtor.ficticio@example.com'), null, 'produtor não pode ser criado/premiado');
});

test('cartão recusado em OUTRO produto não deixa o assinante sem premium após o sync do app', async () => {
  await chamar(webhook, pedidoKiwify());
  await chamar(webhook, pedidoKiwify({ evento: 'order_rejected', status: 'refused', produto: 'Outro produto' }));
  // O webhook rebaixa usuarios.plano na hora (comportamento atual)...
  assert.equal(await planoNoBanco(), 'gratis');
  // ...mas a assinatura do Gabarite continua ativa e o próximo sync do app restaura.
  const p = await chamar(progresso, { email: EMAIL });
  assert.equal(p.corpo.plano, 'premium');
});
