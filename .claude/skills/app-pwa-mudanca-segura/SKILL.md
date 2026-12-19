---
name: app-pwa-mudanca-segura
description: Faz mudanças no PWA (sw.js, manifest, ícones, splash) sem prender assinante em versão velha nem quebrar login. Use ao editar o service worker, o manifest ou os assets de instalação.
---

# app-pwa-mudanca-segura

Departamento: **Design e app** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Qualquer edição em `sw.js`, `manifest.json`, `icons/`, `splash/`.

## Passos
1. Em `sw.js`, suba `VERSION` (data + sufixo) a cada mudança.
2. HTML continua rede-primeiro; cópia só offline. `/api` nunca entra no cache.
3. Cache-primeiro só para arquivos versionados (ícones, splash, screenshots).
4. Não mude o `id` do manifest (`/quiz.html`): mudar cria "outro app" no celular de quem instalou.
5. Ícone novo: gere todos os tamanhos (any + maskable) a partir do logo e confira a área segura de 80%.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Se a estratégia de cache puder segurar alguém numa versão antiga, prefira o mínimo seguro.
- Para reverter: publique um `sw.js` que apaga os caches e se desregistra.

## Como testar
- `node tests/e2e-pwa.mjs` (instalabilidade com controle negativo, offline, deploy novo, `/api` nunca em cache).
