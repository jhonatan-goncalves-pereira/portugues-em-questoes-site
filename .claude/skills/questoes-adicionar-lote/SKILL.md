---
name: questoes-adicionar-lote
description: Adiciona um lote de questões comentadas ao app (array QUESTOES do quiz.html) sem quebrar progresso, trilhas nem limite grátis. Use quando houver 5+ questões revisadas para subir.
---

# questoes-adicionar-lote

Departamento: **Questões e conteúdo** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Lote de questões já revisadas com [questoes-revisar-comentada](../questoes-revisar-comentada/SKILL.md).

## Passos
1. Gere os objetos no mesmo formato: `{"alternativas":[5],"comentario","dificuldade","enunciado","gabarito","id","tema"}`.
2. `id` = maior id atual + 1, em sequência.
3. Acrescente ao fim do array (não reordene: a ordem define o que o grátis vê primeiro).
4. Se criar um tema novo, ele vira trilha nova automaticamente; confira o nome (acentos iguais em todas).
5. Atualize textos que citam o total só se forem estáticos (o app calcula `QUESTOES.length` na maior parte).

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não mudar o limite grátis (`limite()`: 2 sem cadastro, 10 com cadastro) junto com o lote: é decisão de produto separada.

## Como testar
- Validador rápido:
  `node -e "const h=require('fs').readFileSync('quiz.html','utf8');const Q=JSON.parse(h.match(/const QUESTOES=(\[.*?\]);/s)[1]);const ids=new Set(Q.map(q=>q.id));if(ids.size!==Q.length)throw 'id repetido';Q.forEach(q=>{if(q.alternativas.length!==5||!'ABCDE'.includes(q.gabarito))throw q.id});console.log(Q.length,'ok')"`
- Teste do banco: `node --test tests/questoes.test.mjs` (comentário ≥ 90 caracteres, 5 alternativas distintas, gabarito A–E, sem banca/ano).
- Regressão: `e2e-acesso.mjs` e `e2e-metricas.mjs` (ver [testes-rodar-regressao](../testes-rodar-regressao/SKILL.md)).
