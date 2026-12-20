// Conexão com o Neon Postgres e criação das tabelas (idempotente).
// A DATABASE_URL é injetada pela integração Neon da Vercel — nunca
// escreva a connection string no código nem a exponha em respostas.
import { neon } from '@neondatabase/serverless';

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.NEON_DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL não configurada no projeto Vercel.');
}

export const sql = neon(connectionString);

let tabelasProntas = null;

// Cria as tabelas se não existirem. Roda uma vez por instância da função.
export function garantirTabelas() {
  if (!tabelasProntas) {
    tabelasProntas = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS usuarios (
          id SERIAL PRIMARY KEY,
          nome TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL UNIQUE,
          plano TEXT NOT NULL DEFAULT 'gratis',
          xp INTEGER NOT NULL DEFAULT 0,
          acertos INTEGER NOT NULL DEFAULT 0,
          respondidas INTEGER NOT NULL DEFAULT 0,
          streak INTEGER NOT NULL DEFAULT 0,
          ultimo_dia DATE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
          origem TEXT
        )`;
      // Bancos criados antes da coluna origem: adiciona sem apagar dados.
      // NULL = origem antiga não comprovada (nunca tratar como consentimento).
      await sql`
        ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS origem TEXT`;
      // UTM do 1º acesso no cadastro (atribuição, separada de 'origem', que
      // é prova de consentimento) e marca de conta de teste do dono.
      // Idempotente; reverter: ALTER TABLE usuarios DROP COLUMN utm_origem,
      // DROP COLUMN utm_campanha, DROP COLUMN teste;
      await sql`
        ALTER TABLE usuarios
          ADD COLUMN IF NOT EXISTS utm_origem TEXT,
          ADD COLUMN IF NOT EXISTS utm_campanha TEXT,
          ADD COLUMN IF NOT EXISTS teste BOOLEAN NOT NULL DEFAULT false`;
      await sql`
        CREATE TABLE IF NOT EXISTS assinaturas (
          email TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT '',
          produto TEXT NOT NULL DEFAULT '',
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (email, produto)
        )`;
    })();
  }
  return tabelasProntas;
}

// Origem do cadastro, lista fechada. Valor fora da lista ou ausente
// vira NULL (não comprovada) — nunca inventamos uma origem, porque é
// ela que prova o consentimento para e-mail de venda.
const ORIGENS_VALIDAS = ['isca', 'quiz', 'google', 'webhook'];
export function validarOrigem(valor) {
  const origem = String(valor || '').trim().toLowerCase();
  return ORIGENS_VALIDAS.includes(origem) ? origem : null;
}

// Só para testes locais que recriam as tabelas: força rodar o DDL de novo.
export function reiniciarTabelasParaTeste() { tabelasProntas = null; }

export function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function emailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Lê o corpo JSON de forma tolerante (objeto já parseado ou string).
export function lerCorpo(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export function responderJson(res, status, dados) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(dados));
}

// Formato público do usuário/progresso devolvido ao app.
export function usuarioPublico(linha) {
  if (!linha) return null;
  return {
    nome: linha.nome || '',
    email: linha.email,
    plano: linha.plano === 'premium' ? 'premium' : 'gratis',
    xp: Number(linha.xp) || 0,
    acertos: Number(linha.acertos) || 0,
    respondidas: Number(linha.respondidas) || 0,
    streak: Number(linha.streak) || 0,
    ultimo_dia: linha.ultimo_dia || null,
  };
}

// Se existe assinatura ativa para o e-mail, garante plano premium.
// Usado quando a pessoa assina antes de se cadastrar no app.
export async function sincronizarPlanoComAssinatura(email) {
  const ativas = await sql`
    SELECT 1 FROM assinaturas
    WHERE email = ${email}
      AND lower(status) IN ('premium', 'ativo', 'active', 'paid', 'approved', 'aprovado')
    LIMIT 1`;
  if (ativas.length > 0) {
    await sql`
      UPDATE usuarios SET plano = 'premium' WHERE email = ${email}`;
  }
}
