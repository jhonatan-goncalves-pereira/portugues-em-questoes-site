---
name: sites-link-instagram-seguro
description: Garante que links do PEQ abertos dentro do Instagram/Facebook vão direto para o app web, sem aviso 'você está saindo do app' e sem perder UTM. Use ao criar página de redirecionamento, botão 'abrir no app' ou link da bio.
---

# sites-link-instagram-seguro

Departamento: **Sites e testes** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Página nova de entrada, botão de abrir app, link de bio/anúncio.

## Passos
1. Link público aponta para `/quiz.html?utm_...` direto.
2. Redirecionamento, se necessário: mesma origem, https, `location.replace(destino + location.search + location.hash)`, sem atraso.
3. Nada de `intent://`, esquema customizado, `window.open` automático ou tela intermediária.
4. `intent://` só em botão que a pessoa toca **fora** do navegador interno, e só se o app estiver instalado.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não quebrar `?acesso=1`, `?convite=`, `?atalho=`: preserve a query inteira.

## Como testar
- `tests/e2e-abrir.mjs` (UA Instagram Android/iOS, Chrome, Safari; captura toda navegação via CDP).
