---
name: vendas-copy-honesta
description: Checklist para revisar copy de anúncio, post, paywall ou página de vendas do PEQ antes de publicar. Use sempre que um texto falar de preço, resultado, aprovação, bônus ou recompensa.
---

# vendas-copy-honesta

Departamento: **Marketing e vendas** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Qualquer texto que vende ou promete algo.

## Passos
1. Preço e produto batem com o checkout Kiwify ativo.
2. Nenhuma promessa de aprovação, nota ou "garantido". Fale do que o app faz: questões comentadas, trilhas, caderno de erros, meta diária.
3. Números citados (quantidade de questões, temas) batem com o app hoje.
4. Recompensa só se estiver ligada de verdade (indicação está desligada: ver [dados-indicacao-recompensa](../dados-indicacao-recompensa/SKILL.md)).
5. Prova social só real e com permissão. Nada de "milhares de alunos" sem dado.
6. Urgência só se for verdadeira (prazo real de oferta).

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não usar marca, arte ou texto de outro perfil ou projeto (nada de outros produtos do dono misturados no PEQ).

## Como testar
- Leia em voz alta pensando no aluno que comprou e vai cobrar cada frase. Se uma frase não se sustenta com um print do app, corte.
