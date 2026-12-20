---
name: dados-ler-funil
description: Lê o funil anônimo do PEQ (abriu app → 1ª questão → paywall → checkout → ativação → D1/D7) e escolhe a próxima ação pelo pior passo. Use toda semana ou depois de uma campanha.
---

# dados-ler-funil

Departamento: **Automação e dados** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Revisão semanal; fim de campanha; antes de decidir o que construir.

## Passos
1. Abra `/metricas.html` com o `METRICAS_TOKEN` (configurado na Vercel, 32+ caracteres).
2. Calcule as taxas passo a passo e por origem (`utm_source`/`utm_campaign`).
3. Ache o passo com a maior queda relativa. Esse é o gargalo da semana.
4. Escolha a skill do departamento do gargalo (ver [projeto-comecar-pelo-gargalo](../projeto-comecar-pelo-gargalo/SKILL.md)).
5. Veja "Questões respondidas por tema" (tema com % de acerto baixo = conteúdo a reforçar) e "Sessões por modo" (revisão iniciada vs. completa).
6. Para análises fora do painel, use as consultas de `docs/metricas.sql`.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Só agregados. Volume pequeno (dezenas) = tendência, não conclusão.

## Como testar
- `tests/metricas.test.mjs` e `tests/e2e-metricas.mjs` garantem que o painel só mostra contagens.
