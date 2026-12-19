---
name: dados-indicacao-recompensa
description: Passo a passo para ligar a recompensa por indicação (hoje desligada por flag) com regras antifraude. Use só depois de decisão do dono e com volume de convites que justifique.
---

# dados-indicacao-recompensa

Departamento: **Automação e dados** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- O dono decidiu dar recompensa por indicação.

## Passos
1. Leia `docs/comunidade.md` (o que existe e o que falta).
2. Migração idempotente e reversível: tabelas `convites` e `indicacoes`; coluna `premium_ate`.
3. Endpoint que liga o código do aparelho à conta no cadastro.
4. Passo extra **depois** da liberação no webhook, com teste antes/depois ([assinante-webhook-kiwify](../assinante-webhook-kiwify/SKILL.md)).
5. Segredos na Vercel: `INDICACAO_SEGREDO`; só então `INDICACAO_RECOMPENSAS_ATIVAS=1`.
6. Só depois disso a copy pode citar a recompensa, com regras visíveis.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Regras de `api/_indicacao.js`: sem autoindicação, 1 recompensa por convidado, exige pagamento fora da garantia, teto por período.
- Nenhuma tela promete prêmio enquanto a flag estiver desligada.

## Como testar
- `node --test tests/indicacao.test.mjs` e `tests/e2e-comunidade.mjs` (verifica que a UI não promete recompensa).
