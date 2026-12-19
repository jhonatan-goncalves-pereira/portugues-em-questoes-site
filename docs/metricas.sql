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
