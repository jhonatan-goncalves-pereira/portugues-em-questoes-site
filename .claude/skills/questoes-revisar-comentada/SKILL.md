---
name: questoes-revisar-comentada
description: Revisa uma questão comentada do PEQ antes de publicar no app ou no Instagram: gabarito único, comentário que cita a regra, distratores plausíveis. Use ao criar, corrigir ou receber reclamação sobre uma questão.
---

# questoes-revisar-comentada

Departamento: **Questões e conteúdo** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Questão nova antes de entrar no array `QUESTOES` do `quiz.html` ou virar post.
- Aluno diz que o gabarito está errado.

## Passos
1. Leia enunciado, 5 alternativas, `gabarito` (A–E) e `comentario`.
2. Resolva sem olhar o gabarito. Se chegar a outra letra ou a duas possíveis, a questão volta para correção.
3. O comentário deve: dizer por que a certa é certa, citar a regra (ex.: crase antes de palavra masculina) e derrubar pelo menos dois distratores.
4. Confira `tema` (igual a um tema existente, para cair na trilha certa) e `dificuldade` (`facil` / `media` / `dificil`).
5. Linguagem: frases curtas, sem "pegadinha" gratuita, sem citar banca ou ano sem fonte.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não copiar questão de banca, apostila ou perfil de terceiros sem fonte e licença. Adaptar a regra, escrever a frase do zero.
- `id` novo nunca reaproveita um existente (o progresso do aluno guarda ids).

## Como testar
- `node -e` que carrega o array e confere: ids únicos, `gabarito` em A–E, 5 alternativas, `tema` não vazio (ver [questoes-adicionar-lote](../questoes-adicionar-lote/SKILL.md)).
- `node --test tests/questoes.test.mjs` precisa passar (comentário curto ou alternativa repetida reprova).
- Abra `/quiz.html`, jogue a trilha do tema e veja a questão e o comentário no celular.
