# Testes

Nada aqui toca produção: o webhook roda contra um Postgres **local e descartável** e o E2E simula a API no navegador. Todos os dados são fictícios (`example.com`).

## 1. Webhook Kiwify → assinaturas → plano (node:test)

```bash
npm install --no-save pg@8
TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres \
  node --import ./tests/registrar-loader.mjs --test tests/*.test.mjs
```

`registrar-loader.mjs` troca `@neondatabase/serverless` por `neon-pg-shim.mjs` (mesma interface `sql\`...\``) só durante o teste. Os testes apagam e recriam as tabelas `usuarios` e `assinaturas`: **use só um banco de teste vazio**.

## 2. Jornada do assinante no celular (Playwright)

```bash
python3 -m http.server 8765 --bind 127.0.0.1 &
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-acesso.mjs
```

Requer o Playwright instalado globalmente. Defina `SHOTS=/pasta` para salvar capturas.


