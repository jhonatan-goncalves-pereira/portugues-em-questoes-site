// POST /api/webhook-kiwify
// Recebe os webhooks da Kiwify (Plano Gabarite R$ 9,90/mês e demais
// produtos) e sincroniza o plano do aluno no banco:
//   aprovado/pago/renovado  -> plano 'premium'
//   cancelado/reembolsado/chargeback/expirado -> plano 'gratis'
//
// A extração é tolerante a formatos: a Kiwify já mudou o payload entre
// versões (campos em Customer.email, order_status, subscription_status,
// webhook_event_type etc.), então procuramos as chaves conhecidas em
// qualquer nível do JSON.
//
// Segurança opcional: defina KIWIFY_WEBHOOK_TOKEN nas variáveis de
// ambiente da Vercel e cadastre a URL do webhook com ?token=SEU_TOKEN
// (ou envie o header x-kiwify-token). Sem a variável, aceita sem token.
// Nunca devolvemos segredos nem o payload recebido na resposta.
import {
  sql,
  garantirTabelas,
  normalizarEmail,
  emailValido,
  lerCorpo,
  responderJson,
} from './_db.js';

// Procura recursivamente a primeira string cuja chave esteja na lista.
function buscarPorChaves(obj, chaves, profundidade = 0) {
  if (!obj || typeof obj !== 'object' || profundidade > 6) return '';
  // Prioriza a ordem da lista de chaves (ex.: full_name antes de name,
  // para não pegar o nome do produto no lugar do nome do comprador).
  for (const chaveBuscada of chaves) {
    for (const [chave, valor] of Object.entries(obj)) {
      if (
        chave.toLowerCase() === chaveBuscada &&
        typeof valor === 'string' &&
        valor.trim()
      ) {
        return valor.trim();
      }
    }
  }
  for (const valor of Object.values(obj)) {
    if (valor && typeof valor === 'object') {
      const achado = buscarPorChaves(valor, chaves, profundidade + 1);
      if (achado) return achado;
    }
  }
  return '';
}

// E-mail do COMPRADOR primeiro: o payload da Kiwify também traz e-mails
// de produtor/afiliado (Commissions.commissioned_stores[].email). Se esse
// bloco vier antes de Customer, a busca genérica pegaria o e-mail errado e
// o cliente pagante ficaria sem premium.
const CHAVES_COMPRADOR = ['customer', 'buyer', 'cliente', 'comprador', 'client'];
function emailDoComprador(corpo) {
  if (!corpo || typeof corpo !== 'object') return '';
  const fontes = [corpo, corpo.data, corpo.order].filter(
    (o) => o && typeof o === 'object',
  );
  for (const fonte of fontes) {
    for (const [chave, valor] of Object.entries(fonte)) {
      if (
        CHAVES_COMPRADOR.includes(chave.toLowerCase()) &&
        valor &&
        typeof valor === 'object'
      ) {
        const email = normalizarEmail(
          buscarPorChaves(valor, ['email', 'customer_email', 'buyer_email']),
        );
        if (emailValido(email)) return email;
      }
    }
  }
  return '';
}

function extrairEmail(corpo) {
  const doComprador = emailDoComprador(corpo);
  if (doComprador) return doComprador;
  const direto = buscarPorChaves(corpo, [
    'email',
    'customer_email',
    'buyer_email',
    'client_email',
    'user_email',
  ]);
  if (emailValido(normalizarEmail(direto))) return normalizarEmail(direto);
  // Último recurso: qualquer string com cara de e-mail no payload.
  const texto = JSON.stringify(corpo || {});
  const match = texto.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return match ? normalizarEmail(match[0]) : '';
}

function extrairStatus(corpo) {
  const partes = [
    buscarPorChaves(corpo, ['webhook_event_type', 'event', 'event_type', 'type']),
    buscarPorChaves(corpo, [
      'order_status',
      'subscription_status',
      'status',
      'payment_status',
    ]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return partes;
}

function extrairProduto(corpo) {
  return (
    buscarPorChaves(corpo, ['product_name', 'produto', 'product', 'plan_name', 'name']) ||
    'Plano Gabarite'
  ).slice(0, 160);
}

function extrairNome(corpo) {
  return buscarPorChaves(corpo, [
    'full_name',
    'customer_name',
    'buyer_name',
    'name',
  ]).slice(0, 120);
}

// Classifica o evento: 'premium', 'gratis' ou null (ignorar).
function classificar(status) {
  const s = status.toLowerCase();
  // Cancelamentos primeiro: "subscription_canceled" também contém
  // "subscription", então a ordem importa.
  if (
    /(cancel|refund|reembols|chargeback|expired|expirad|overdue|inadimpl|failed|recusad|refused|declined)/.test(
      s,
    )
  ) {
    return 'gratis';
  }
  if (
    /(approved|aprovad|paid|pago|active|ativo|renewed|renovad|completed|conclu|order_approved|subscription_renewed)/.test(
      s,
    )
  ) {
    return 'premium';
  }
  return null;
}

function tokenConfere(req) {
  const esperado = process.env.KIWIFY_WEBHOOK_TOKEN;
  if (!esperado) return true; // token opcional, não configurado
  const url = new URL(req.url || '/', 'https://localhost');
  const recebido =
    url.searchParams.get('token') ||
    req.headers['x-kiwify-token'] ||
    req.headers['x-webhook-token'] ||
    '';
  return recebido === esperado;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return responderJson(res, 405, { ok: false, erro: 'Use POST.' });
  }
  if (!tokenConfere(req)) {
    return responderJson(res, 401, { ok: false, erro: 'Token inválido.' });
  }

  const corpo = lerCorpo(req);
  const email = extrairEmail(corpo);
  const statusBruto = extrairStatus(corpo);
  const produto = extrairProduto(corpo);
  const nome = extrairNome(corpo);
  const plano = classificar(statusBruto);

  // Sem e-mail ou evento desconhecido: responde 200 para a Kiwify não
  // ficar reenviando, mas não altera nada.
  if (!emailValido(email) || !plano) {
    return responderJson(res, 200, { ok: true, ignorado: true });
  }

  try {
    await garantirTabelas();

    // Garante o usuário (a pessoa pode assinar antes de abrir o app).
    await sql`
      INSERT INTO usuarios (nome, email, plano, origem)
      VALUES (${nome}, ${email}, ${plano}, 'webhook')
      ON CONFLICT (email) DO UPDATE SET
        plano = EXCLUDED.plano,
        origem = COALESCE(usuarios.origem, EXCLUDED.origem),
        nome = CASE WHEN usuarios.nome = '' THEN EXCLUDED.nome ELSE usuarios.nome END`;

    await sql`
      INSERT INTO assinaturas (email, status, produto, atualizado_em)
      VALUES (${email}, ${plano === 'premium' ? 'premium' : statusBruto || 'gratis'}, ${produto}, now())
      ON CONFLICT (email, produto) DO UPDATE SET
        status = EXCLUDED.status,
        atualizado_em = now()`;

    return responderJson(res, 200, { ok: true, plano });
  } catch (erro) {
    console.error('Erro em /api/webhook-kiwify:', erro.message);
    // 500 faz a Kiwify reenviar o webhook depois — comportamento desejado
    // se o banco estiver momentaneamente indisponível.
    return responderJson(res, 500, {
      ok: false,
      erro: 'Erro ao processar o webhook.',
    });
  }
}
