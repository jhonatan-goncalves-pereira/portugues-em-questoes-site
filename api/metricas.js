// GET /api/metricas  (Authorization: Bearer <METRICAS_TOKEN>)
// Painel interno: devolve SÓ números agregados (eventos por dia/origem,
// assinaturas por status/produto, total de contas). Nunca e-mail, nome,
// documento ou linha individual.
// Desligado por padrão: sem a variável METRICAS_TOKEN (>= 32 caracteres) na
// Vercel, responde 404.
import crypto from 'node:crypto';
import { sql, responderJson, garantirTabelas } from './_db.js';
import { garantirTabelaEventos } from './_metricas.js';

function autorizado(req) {
  const esperado = process.env.METRICAS_TOKEN || '';
  if (esperado.length < 32) return null; // desligado
  const cab = String(req.headers.authorization || '');
  const recebido = cab.startsWith('Bearer ') ? cab.slice(7) : '';
  const a = crypto.createHash('sha256').update(recebido).digest();
  const b = crypto.createHash('sha256').update(esperado).digest();
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return responderJson(res, 405, { ok: false, erro: 'Use GET.' });
  const ok = autorizado(req);
  if (ok === null) return responderJson(res, 404, { ok: false, erro: 'Painel desativado.' });
  if (!ok) return responderJson(res, 401, { ok: false, erro: 'Token inválido.' });

  const url = new URL(req.url || '/', 'https://localhost');
  const dias = Math.min(90, Math.max(1, parseInt(url.searchParams.get('dias'), 10) || 30));
  // Tráfego de teste do dono (origem 'teste' / contas teste=true) fica FORA
  // por padrão; ?incluir_teste=1 mostra tudo junto.
  const incluir = url.searchParams.get('incluir_teste') === '1';
  try {
    await garantirTabelaEventos(true); // painel é raro: confere sempre
    const funil = await sql`
      SELECT evento, SUM(contagem)::int AS total
      FROM eventos_diarios
      WHERE dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${dias}::int
        AND (${incluir} OR origem <> 'teste')
      GROUP BY evento ORDER BY evento`;
    const porDia = await sql`
      SELECT to_char(dia, 'YYYY-MM-DD') AS dia, evento, SUM(contagem)::int AS total
      FROM eventos_diarios
      WHERE dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${dias}::int
        AND (${incluir} OR origem <> 'teste')
      GROUP BY dia, evento ORDER BY dia, evento`;
    const porOrigem = await sql`
      SELECT origem, campanha, evento, SUM(contagem)::int AS total
      FROM eventos_diarios
      WHERE dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${dias}::int
      GROUP BY origem, campanha, evento ORDER BY origem, campanha, evento`;
    const porDetalhe = await sql`
      SELECT evento, plataforma, detalhe, SUM(contagem)::int AS total
      FROM eventos_diarios
      WHERE dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${dias}::int
        AND (${incluir} OR origem <> 'teste')
      GROUP BY evento, plataforma, detalhe ORDER BY evento, plataforma, detalhe`;
    // Tabelas do app podem não existir ainda num banco novo.
    // Visão "de relance": aparelhos que abriram o app hoje / 7 dias (cada
    // aparelho conta 1x por dia, então 7d = aparelho-dias, não pessoas únicas).
    const [ab] = await sql`
      SELECT COALESCE(SUM(contagem) FILTER (WHERE dia = (now() AT TIME ZONE 'America/Sao_Paulo')::date), 0)::int AS hoje,
             COALESCE(SUM(contagem), 0)::int AS d7
      FROM eventos_diarios
      WHERE evento = 'app_aberto' AND origem <> 'teste'
        AND dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 6`;
    const resumo = { abriramHoje: ab.hoje, abriram7d: ab.d7 };
    let assinaturas = [], contas = [], cadastrosPorOrigem = [], cadastrosTeste = [];
    const teste = { eventos: 0, contas: 0 };
    const [ev] = await sql`
      SELECT COALESCE(SUM(contagem), 0)::int AS n FROM eventos_diarios
      WHERE dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${dias}::int AND origem = 'teste'`;
    teste.eventos = ev.n;
    try {
      await garantirTabelas(); // garante as colunas utm_* e teste (idempotente)
      assinaturas = await sql`
        SELECT produto, CASE WHEN lower(status) IN ('premium','ativo','active','paid','approved','aprovado')
                             THEN 'ativa' ELSE 'inativa' END AS situacao,
               COUNT(*)::int AS total
        FROM assinaturas GROUP BY 1, 2 ORDER BY 1, 2`;
      contas = await sql`
        SELECT plano, COUNT(*)::int AS total FROM usuarios
        WHERE ${incluir} OR NOT teste GROUP BY plano ORDER BY plano`;
      // Atribuição do cadastro (UTM do 1º acesso). NULL = conta anterior à medição.
      cadastrosPorOrigem = await sql`
        SELECT COALESCE(utm_origem, 'sem_registro') AS utm_origem, COALESCE(utm_campanha, '-') AS utm_campanha, COUNT(*)::int AS total
        FROM usuarios WHERE ${incluir} OR NOT teste
        GROUP BY 1, 2 ORDER BY total DESC, 1, 2`;
      const [c] = await sql`SELECT COUNT(*)::int AS n FROM usuarios WHERE teste`;
      teste.contas = c.n;
      // Contas de teste (ex.: peq_app_teste) sempre à parte, só contagem.
      cadastrosTeste = await sql`
        SELECT COALESCE(utm_origem, 'sem_registro') AS utm_origem, COALESCE(utm_campanha, '-') AS utm_campanha, COUNT(*)::int AS total
        FROM usuarios WHERE teste GROUP BY 1, 2 ORDER BY total DESC, 1, 2`;
      // Contas reais: ativas (sincronizaram progresso) hoje/7d, cadastros
      // hoje/7d/total e premium. Só números.
      const [r] = await sql`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE plano = 'premium')::int AS premium,
               COUNT(*) FILTER (WHERE ultimo_dia >= CURRENT_DATE)::int AS ativas_hoje,
               COUNT(*) FILTER (WHERE ultimo_dia >= CURRENT_DATE - 6)::int AS ativas_7d,
               COUNT(*) FILTER (WHERE (criado_em AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS novas_hoje,
               COUNT(*) FILTER (WHERE criado_em >= now() - interval '7 days')::int AS novas_7d
        FROM usuarios WHERE NOT teste`;
      const [a] = await sql`
        SELECT COUNT(DISTINCT email)::int AS n FROM assinaturas
        WHERE lower(status) IN ('premium','ativo','active','paid','approved','aprovado')
          AND email NOT IN (SELECT email FROM usuarios WHERE teste)`;
      Object.assign(resumo, {
        contas: r.total, premium: r.premium, ativasHoje: r.ativas_hoje, ativas7d: r.ativas_7d,
        cadastrosHoje: r.novas_hoje, cadastros7d: r.novas_7d, assinaturasAtivas: a.n,
      });
    } catch (e) { /* sem tabelas do app: só eventos */ }
    return responderJson(res, 200, { ok: true, dias, incluirTeste: incluir, funil, porDia, porOrigem, porDetalhe, assinaturas, contas, cadastrosPorOrigem, cadastrosTeste, resumo, teste });
  } catch (erro) {
    console.error('Erro em /api/metricas:', erro.message);
    return responderJson(res, 500, { ok: false, erro: 'Erro ao ler métricas.' });
  }
}
