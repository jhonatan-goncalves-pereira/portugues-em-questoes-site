---
name: app-auditar-tela-mobile
description: Audita uma tela do PEQ no celular (quiz, paywall, perfil, página de vendas): toque, leitura, contraste, tempo até a 1ª questão. Use antes de mudar layout ou quando um aluno reclamar de algo visual.
---

# app-auditar-tela-mobile

Departamento: **Design e app** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Antes e depois de mexer em layout.
- Reclamação de "não consigo clicar", "cortou", "não aparece".

## Passos
1. Abra a tela em 360x800 (Android) e 390x844 (iPhone), com Playwright ou no aparelho.
2. Confira: alvos de toque ≥ 44px, texto ≥ 14px no corpo, nada sob a barra de status/notch (safe-area), botão principal visível sem rolar.
3. Meça o tempo até a 1ª questão a partir de `/quiz.html` (meta: 1 toque).
4. Teste dentro do Instagram (UA in-app): nada pode tentar abrir app externo.
5. Liste achados por impacto no funil (bloqueia compra > atrapalha estudo > estética).

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Auditoria não muda paywall, preço ou fluxo de `?acesso=1`; vira tarefa separada com teste.

## Como testar
- `SHOTS=/pasta` nos E2E gera capturas. Compare antes/depois.
