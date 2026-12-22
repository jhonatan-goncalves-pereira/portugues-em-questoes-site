---
name: testes-rodar-regressao
description: Roda a regressão completa do PEQ (webhook, métricas, indicação, skills, jornada mobile, PWA, comunidade, abrir.html) antes de abrir ou mesclar PR. Use em toda mudança.
---

# testes-rodar-regressao

Departamento: **Sites e testes** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Antes de abrir PR; depois de resolver conflito; antes de publicar.

## Passos
1. Servidor estático: `python3 -m http.server 8765 --bind 127.0.0.1`
2. Node (Postgres local de teste, nunca produção; com `ANDROID_HOME` também verifica o APK):
   `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres node --import ./tests/registrar-loader.mjs --test --test-concurrency=1 tests/*.test.mjs`
3. E2E (Playwright global):
   `for t in acesso pwa metricas comunidade abrir trilhas apk visual-mobile duet; do NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-$t.mjs; done`
4. Ponta a ponta com APIs reais + Postgres local (UTM de teste → cadastro → painel):
   `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-utm-teste.mjs`
   `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-ebook.mjs` (oferta do e-book)
   `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-funil.mjs` (funil inteiro: cadastro, UTM até o checkout, painel, mobile)
   `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-anuncio.mjs` (chegada por anúncio/Instagram: direto na questão, 5 alternativas no 1º viewport 360-430px, < 3s, gate na 3ª, teste só explícito, app_aberto sem duplicar)
5. Se um teste falhar, não pule nem desative: investigue ou reporte com a saída.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Testes só com dados fictícios (`example.com`). Nunca apontar para o banco de produção.

## Como testar
- Esta skill é o teste. Detalhes em `tests/README.md`.
