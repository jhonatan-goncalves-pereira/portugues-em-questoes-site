---
name: projeto-decisoes-e-limites
description: Memória fixa do PEQ: fatos de produto, decisões tomadas e limites inegociáveis. Use no início de qualquer tarefa no repo para não reexplicar contexto nem repetir erro.
---

# projeto-decisoes-e-limites

Departamento: **Foco e memória do projeto** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Começo de sessão; antes de mexer em venda, acesso ou dados.

## Passos
1. Produto pago: Plano Gabarite, checkout Kiwify `pay.kiwify.com.br/Beender`. `dycCxLD` é o Plano Essencial (outro produto, não reutilizar).
2. App: `quiz.html` (questões, trilhas, caderno de erros, meta diária, ligas, convite). API serverless em `api/` com Neon Postgres. Arquivos `api/_*.js` não são rotas.
3. Liberação premium por e-mail da compra via webhook; ativação pelo aluno em `?acesso=1`.
4. Grátis: 2 questões sem cadastro, 10 com cadastro.
5. Métricas: só agregados anônimos (`eventos_diarios`). Painel protegido por `METRICAS_TOKEN`.
6. Recompensa por indicação: desligada (`INDICACAO_RECOMPENSAS_ATIVAS`).
7. App Android: TWA em `android/` (pacote `br.com.portuguesemquestoes.app`), APK em `/downloads/portugues-em-questoes.apk`, verificação por `/.well-known/assetlinks.json`. A chave de assinatura fica com o dono, fora do repo: ver `android/README.md`.
8. Arquitetura de comunidade: `docs/comunidade.md`. Isca por palavra-chave: `docs/isca-palavra-chave.md`.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não mudar preço, produto ou checkout. Não instalar pixel, conectar contas, gastar dinheiro ou automatizar Instagram.
- Não misturar marca, texto ou dados de outros projetos do dono no PEQ.
- Copy honesta ([vendas-copy-honesta](../vendas-copy-honesta/SKILL.md)).

## Como testar
- Antes de afirmar um fato daqui, confira no código (`grep`) que ele ainda vale; se mudou, atualize esta skill no mesmo PR.
