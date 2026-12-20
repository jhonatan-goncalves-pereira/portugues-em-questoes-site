-- Consultas agregadas do funil (rodar no console do Neon). Nenhuma retorna
-- e-mail/nome: só contagens. A tabela é criada sozinha por /api/evento.
-- Reverter a instrumentação no banco: DROP TABLE eventos_diarios;

-- Funil dos últimos 30 dias
SELECT evento, SUM(contagem) AS total
FROM eventos_diarios WHERE dia >= current_date - 30
GROUP BY evento ORDER BY total DESC;

-- Conversão paywall -> checkout por ponto de clique
SELECT detalhe AS ponto, SUM(contagem) AS cliques
FROM eventos_diarios WHERE evento = 'checkout_clicado' AND dia >= current_date - 30
GROUP BY detalhe ORDER BY cliques DESC;

-- Origem (anúncio/campanha) até a 1ª questão, checkout e ativação
SELECT origem, campanha, evento, SUM(contagem) AS total
FROM eventos_diarios
WHERE evento IN ('app_aberto','primeira_questao','checkout_clicado','acesso_ativado')
  AND dia >= current_date - 30
GROUP BY 1,2,3 ORDER BY 1,2,3;

-- Tempo até a 1ª questão (faixas)
SELECT detalhe AS faixa, SUM(contagem) AS total
FROM eventos_diarios WHERE evento = 'primeira_questao' GROUP BY detalhe;

-- Retenção (coorte 'novo' = 1º acesso já com métricas; 'legado' = antes)
SELECT evento, detalhe AS coorte, SUM(contagem) AS total
FROM eventos_diarios WHERE evento IN ('retorno_d1','retorno_d7') GROUP BY 1,2;

-- Assinaturas por situação (sem e-mail)
SELECT produto,
  CASE WHEN lower(status) IN ('premium','ativo','active','paid','approved','aprovado') THEN 'ativa' ELSE 'inativa' END AS situacao,
  COUNT(*) AS total
FROM assinaturas GROUP BY 1,2;

-- Acerto por tema (questao_respondida: detalhe a_<tema> = acerto, e_<tema> = erro)
SELECT substr(detalhe, 3) AS tema,
       SUM(contagem) AS respostas,
       SUM(contagem) FILTER (WHERE detalhe LIKE 'a\_%') AS acertos,
       ROUND(100.0 * SUM(contagem) FILTER (WHERE detalhe LIKE 'a\_%') / NULLIF(SUM(contagem), 0)) AS pct_acerto
FROM eventos_diarios
WHERE evento = 'questao_respondida' AND dia >= current_date - 30 AND detalhe <> 'outro'
GROUP BY 1 ORDER BY respostas DESC;

-- Respostas por origem/campanha (qual anúncio traz gente que estuda)
SELECT origem, campanha, SUM(contagem) AS respostas
FROM eventos_diarios WHERE evento = 'questao_respondida' AND dia >= current_date - 30
GROUP BY 1,2 ORDER BY respostas DESC;

-- Sessões por modo (quiz, trilha, revisao, dia, duelo): iniciadas x completas
SELECT detalhe AS modo,
       SUM(contagem) FILTER (WHERE evento = 'sessao_iniciada') AS iniciadas,
       SUM(contagem) FILTER (WHERE evento = 'sessao_completa') AS completas
FROM eventos_diarios
WHERE evento IN ('sessao_iniciada','sessao_completa') AND dia >= current_date - 30
GROUP BY 1 ORDER BY 1;

-- Decisão "Revisar hoje aberto" (reavaliar em 20/01/2027):
-- oferta vista x clique no checkout (revisao_fim) e retorno D1 no período.
SELECT
  SUM(contagem) FILTER (WHERE evento = 'oferta_vista'     AND detalhe = 'revisao_fim') AS oferta_vista,
  SUM(contagem) FILTER (WHERE evento = 'checkout_clicado' AND detalhe = 'revisao_fim') AS clique_oferta,
  SUM(contagem) FILTER (WHERE evento = 'revisao_erros')                                AS revisoes_feitas,
  SUM(contagem) FILTER (WHERE evento = 'app_aberto'       AND detalhe = 'dia0')        AS aparelhos_novos,
  SUM(contagem) FILTER (WHERE evento = 'retorno_d1'       AND detalhe = 'novo')        AS voltaram_d1,
  SUM(contagem) FILTER (WHERE evento = 'acesso_ativado')                               AS ativacoes
FROM eventos_diarios WHERE dia >= DATE '2026-12-20';
