---
name: assinante-liberar-acesso
description: Diagnostica e resolve o caso 'paguei e não liberou' do Plano Gabarite sem expor dados do cliente. Use quando um assinante disser que pagou e continua no plano grátis.
---

# assinante-liberar-acesso

Departamento: **Operações e assinante** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Mensagem de suporte: pagou, não liberou.

## Passos
1. Peça ao aluno para abrir `/quiz.html?acesso=1` e digitar o e-mail usado **na compra** (não o do Google, se forem diferentes).
2. Se aparecer "não encontrado": confirme na Kiwify (painel do dono) se a venda está aprovada e com qual e-mail. Pix Automático pode levar alguns minutos.
3. Se aprovada e ainda não liberou: veja nos logs da Vercel se o webhook `api/webhook-kiwify.js` recebeu o evento e respondeu 200.
4. Webhook falhou: reenvie o evento pelo painel da Kiwify. Não edite o banco à mão.
5. Responda o aluno com prazo real e o passo que ele faz.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- O dono consulta Kiwify/Neon; esta skill não acessa banco de produção.
- Não colar e-mail/nome do cliente em issue, PR, commit ou chat com IA.

## Como testar
- Reproduza com dados fictícios: `tests/webhook-kiwify.test.mjs` (Postgres local) e `tests/e2e-acesso.mjs`.
