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

-- =====================================================================
-- [HISTÓRICO, SUPERADO EM 22/12/2026] TRÁFEGO DE TESTE — correção de dados
-- já gravados ANTES do PR "UTM no cadastro + teste separado".
-- Antes desse PR: (1) eventos de teste entravam como origem real
-- (ex.: origem 'instagram', campanha 'peq_app_teste') e contavam no funil;
-- (2) o cadastro não guardava UTM nenhuma (usuarios.origem é só o canal:
-- isca/quiz/google/webhook). Rode no SQL Editor do Neon, nesta ordem.
-- Nenhuma consulta mostra e-mail; nada de cliente é apagado.
-- =====================================================================

-- 0) Colunas novas (o app cria sozinho no 1º cadastro após o deploy; rodar
--    aqui também é seguro, é idempotente).
ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS utm_origem TEXT,
  ADD COLUMN IF NOT EXISTS utm_campanha TEXT,
  ADD COLUMN IF NOT EXISTS teste BOOLEAN NOT NULL DEFAULT false;

-- !!! PASSOS 1 e 2 ABAIXO ESTÃO OBSOLETOS (regra de 22/12/2026): NÃO RODE.
-- Eles tratavam qualquer campanha com "teste" no nome como teste. Ver a
-- seção "RECLASSIFICAÇÃO peq_app_teste" no fim deste arquivo.
-- 1) PRÉVIA (só leitura): quanto do funil é teste hoje.
-- SELECT origem, campanha, evento, SUM(contagem) AS total
-- FROM eventos_diarios
-- WHERE origem <> 'teste'
--   AND (campanha ~ '(^|[_.-])(teste|test)([_.-]|$)' OR origem ~ '(^|[_.-])(teste|test)([_.-]|$)')
-- GROUP BY 1,2,3 ORDER BY 1,2,3;

-- 2) MOVER eventos de teste para origem 'teste' (soma nas linhas que já
--    existirem; contagem total não muda). Transação: se der erro, nada muda.
-- BEGIN;
-- INSERT INTO eventos_diarios (dia, evento, origem, campanha, plataforma, detalhe, contagem)
-- SELECT dia, evento, 'teste', campanha, plataforma, detalhe, SUM(contagem)
-- FROM eventos_diarios
-- WHERE origem <> 'teste'
--   AND (campanha ~ '(^|[_.-])(teste|test)([_.-]|$)' OR origem ~ '(^|[_.-])(teste|test)([_.-]|$)')
-- GROUP BY dia, evento, campanha, plataforma, detalhe
-- ON CONFLICT (dia, evento, origem, campanha, plataforma, detalhe)
-- DO UPDATE SET contagem = eventos_diarios.contagem + EXCLUDED.contagem;
-- DELETE FROM eventos_diarios
-- WHERE origem <> 'teste'
--   AND (campanha ~ '(^|[_.-])(teste|test)([_.-]|$)' OR origem ~ '(^|[_.-])(teste|test)([_.-]|$)');
-- COMMIT;

-- 3) MARCAR suas contas de teste (troque pelos SEUS e-mails de teste; não
--    commite e-mail no repo). Não apaga a conta nem o progresso.
-- UPDATE usuarios SET teste = true
-- WHERE email IN (lower('SEU_EMAIL_DE_TESTE_AQUI'));

-- 4) CONFERIR (agregado, sem e-mail).
SELECT teste, COALESCE(utm_origem, 'sem_registro') AS utm_origem, COALESCE(utm_campanha, '-') AS utm_campanha, COUNT(*) AS contas
FROM usuarios GROUP BY 1,2,3 ORDER BY 1,2,3;
SELECT origem = 'teste' AS teste, SUM(contagem) AS eventos FROM eventos_diarios GROUP BY 1;

-- Limite honesto: eventos do seu aparelho ANTES de abrir com a UTM de teste
-- foram gravados como 'direto' e não dá para separá-los (não há id de
-- pessoa nos eventos, por desenho). Contas antigas ficam com utm_origem NULL
-- ("sem_registro"): a UTM delas nunca foi guardada e não será inventada.
-- Reverter a coluna: ALTER TABLE usuarios DROP COLUMN utm_origem,
--   DROP COLUMN utm_campanha, DROP COLUMN teste;

-- Oferta do e-book (Plano Essencial) após a 5ª questão: vistas, cliques e CTR
-- (por aparelho-dia), sem tráfego de teste. A venda acontece na página do
-- e-book (utm_campaign=peq_app_ebook; utm_content = origem do 1º acesso).
SELECT origem, campanha,
       SUM(contagem) FILTER (WHERE evento = 'oferta_ebook_vista')  AS vistas,
       SUM(contagem) FILTER (WHERE evento = 'oferta_ebook_clique') AS cliques,
       ROUND(100.0 * SUM(contagem) FILTER (WHERE evento = 'oferta_ebook_clique')
             / NULLIF(SUM(contagem) FILTER (WHERE evento = 'oferta_ebook_vista'), 0), 1) AS ctr_pct
FROM eventos_diarios
WHERE evento IN ('oferta_ebook_vista','oferta_ebook_clique') AND origem <> 'teste'
  AND dia >= current_date - 30
GROUP BY ROLLUP ((origem, campanha)) ORDER BY vistas DESC NULLS FIRST;

-- E-book x Gabarite (canibalização): Gabarite em aparelhos que VIRAM a oferta
-- do e-book (eventos *_apos_ebook) contra todos (o resto = não viram).
-- Só a partir da versão que criou esses eventos. Sem teste. Volume baixo
-- (< ~30 paywalls por grupo) = sinal, não conclusão.
WITH t AS (
  SELECT
    SUM(contagem) FILTER (WHERE evento = 'paywall_visto')                            AS paywall_total,
    SUM(contagem) FILTER (WHERE evento = 'paywall_apos_ebook')                       AS paywall_viu,
    SUM(contagem) FILTER (WHERE evento = 'checkout_clicado' AND detalhe <> 'essencial') AS checkout_total,
    SUM(contagem) FILTER (WHERE evento = 'checkout_apos_ebook')                      AS checkout_viu
  FROM eventos_diarios WHERE origem <> 'teste' AND dia >= current_date - 30
)
SELECT 'viu e-book' AS grupo, paywall_viu AS paywall, checkout_viu AS checkout,
       ROUND(100.0 * checkout_viu / NULLIF(paywall_viu, 0), 1) AS checkout_pct FROM t
UNION ALL
SELECT 'não viu', paywall_total - paywall_viu, checkout_total - checkout_viu,
       ROUND(100.0 * (checkout_total - checkout_viu) / NULLIF(paywall_total - paywall_viu, 0), 1) FROM t;

-- =====================================================================
-- RECLASSIFICAÇÃO peq_app_teste (regra de 22/12/2026) — rodar UMA vez no
-- SQL Editor do Neon, na ordem. Só agregados; nenhum e-mail; nada apagado
-- sem backup. Idempotente: rodar de novo não move nada.
--
-- Regra nova: teste é SÓ explícito (?peq_teste=1 ou utm_source=teste).
-- utm_campaign=peq_app_teste é anúncio REAL. Pela regra antiga, os eventos
-- dessa campanha foram gravados com origem 'teste' — a origem verdadeira
-- (instagram etc.) foi SOBRESCRITA e não dá para recuperar. Por isso eles
-- voltam como origem 'reclassificado', campanha 'peq_app_teste': entram nas
-- métricas reais e o painel mostra a linha "reclassificado / peq_app_teste".
--
-- O que continua fora (teste): eventos com campanha diferente de
-- peq_app_teste (ex.: utm_source=teste) e o evento 'cadastro' de
-- peq_app_teste, que é a conta de teste conhecida (domingo, 20/12/2026).
-- Os demais eventos do aparelho de teste (abertura, 1ª questão) NÃO são
-- separáveis sem dado pessoal: o erro residual é de ~1 por evento por dia
-- em que o teste rodou, desprezível perto de ~400 aberturas.
-- =====================================================================

-- R0) PRÉVIA (só leitura): o que será movido, por dia e evento.
SELECT dia, evento, SUM(contagem) AS total
FROM eventos_diarios
WHERE origem = 'teste' AND campanha = 'peq_app_teste' AND evento <> 'cadastro'
GROUP BY 1, 2 ORDER BY 1, 2;

-- R1) BACKUP de todas as linhas de teste (para desfazer).
CREATE TABLE IF NOT EXISTS eventos_teste_backup_20261222 AS
  SELECT * FROM eventos_diarios WHERE origem = 'teste';

-- R2) RECLASSIFICAR (transação: se der erro, nada muda).
BEGIN;
INSERT INTO eventos_diarios (dia, evento, origem, campanha, plataforma, detalhe, contagem)
SELECT dia, evento, 'reclassificado', campanha, plataforma, detalhe, contagem
FROM eventos_diarios
WHERE origem = 'teste' AND campanha = 'peq_app_teste' AND evento <> 'cadastro'
ON CONFLICT (dia, evento, origem, campanha, plataforma, detalhe)
DO UPDATE SET contagem = eventos_diarios.contagem + EXCLUDED.contagem;
DELETE FROM eventos_diarios
WHERE origem = 'teste' AND campanha = 'peq_app_teste' AND evento <> 'cadastro';
COMMIT;

-- R3) CONTAS (opcional; ids não são dado pessoal). Pela regra antiga, quem
-- se cadastrou vindo de peq_app_teste ficou com teste=true. A conta de
-- teste conhecida é a de domingo (20/12/2026) e continua teste. Prévia:
SELECT (criado_em AT TIME ZONE 'America/Sao_Paulo')::date AS dia, teste, COUNT(*) AS contas
FROM usuarios WHERE utm_campanha = 'peq_app_teste' GROUP BY 1, 2 ORDER BY 1, 2;
-- Se houver contas fora de 20/12/2026, desmarque só elas (com backup):
-- CREATE TABLE IF NOT EXISTS usuarios_teste_backup_20261222 AS SELECT id FROM usuarios WHERE teste;
-- UPDATE usuarios SET teste = false
-- WHERE teste AND utm_campanha = 'peq_app_teste' AND utm_origem IS DISTINCT FROM 'teste'
--   AND (criado_em AT TIME ZONE 'America/Sao_Paulo')::date <> DATE '2026-12-20';

-- R4) CONFERIR (agregado).
SELECT origem, campanha, evento, SUM(contagem) AS total
FROM eventos_diarios WHERE campanha = 'peq_app_teste'
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

-- DESFAZER R2 (volta ao estado do backup):
-- BEGIN;
-- DELETE FROM eventos_diarios WHERE origem = 'reclassificado' AND campanha = 'peq_app_teste';
-- INSERT INTO eventos_diarios SELECT * FROM eventos_teste_backup_20261222
--   ON CONFLICT (dia, evento, origem, campanha, plataforma, detalhe) DO UPDATE SET contagem = EXCLUDED.contagem;
-- COMMIT;
-- DESFAZER R3: UPDATE usuarios SET teste = true WHERE id IN (SELECT id FROM usuarios_teste_backup_20261222);
-- Limpar backups depois de conferir: DROP TABLE eventos_teste_backup_20261222; DROP TABLE usuarios_teste_backup_20261222;
