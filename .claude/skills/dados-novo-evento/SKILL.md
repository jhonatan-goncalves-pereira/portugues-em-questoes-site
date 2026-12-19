---
name: dados-novo-evento
description: Adiciona um evento novo ao funil anônimo (cliente + lista permitida no servidor) sem coletar dado pessoal. Use quando uma decisão depender de medir algo que hoje não é contado.
---

# dados-novo-evento

Departamento: **Automação e dados** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Feature nova cuja adoção precisa ser medida.

## Passos
1. Acrescente o nome em `EVENTOS` em `api/_metricas.js` (o servidor descarta nomes fora da lista).
2. No `quiz.html`, chame `registrarEvento('nome', detalhe, 'sempre'|'dia'|'')` no ponto da ação.
3. `detalhe` curto e categórico (ex. canal, tema). Nunca e-mail, telefone, código pessoal.
4. Documente o evento no painel/consulta se for usado em decisão.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Só contagem diária agregada. Sem id de usuário, sem fbclid.
- Se mudar o que é coletado, atualize `privacidade.html`.

## Como testar
- Acrescente um caso em `tests/e2e-metricas.mjs` que confere o evento 1x e sem dado pessoal; rode `tests/metricas.test.mjs`.
