---
name: assinante-webhook-kiwify
description: Regras para mexer no webhook da Kiwify (api/webhook-kiwify.js) com teste antes e depois. Use só quando houver bug provado ou evento novo da Kiwify a tratar.
---

# assinante-webhook-kiwify

Departamento: **Operações e assinante** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Bug confirmado na liberação, cancelamento ou reembolso.
- Kiwify mudou o formato do payload.

## Passos
1. Escreva primeiro o teste que falha com um payload fictício (`example.com`) em `tests/webhook-kiwify.test.mjs`.
2. Campos usados: `webhook_event_type`, `order_status`, `Customer` (e-mail do comprador tem prioridade sobre `Commissions`), `TrackingParameters`.
3. Corrija o mínimo. Rode a suíte inteira.
4. No PR, mostre "antes: falha / depois: passa".

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Nunca mudar produto, preço ou checkout aqui.
- Não registrar payload real em log.

## Como testar
- `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres node --import ./tests/registrar-loader.mjs --test --test-concurrency=1 tests/*.test.mjs`
