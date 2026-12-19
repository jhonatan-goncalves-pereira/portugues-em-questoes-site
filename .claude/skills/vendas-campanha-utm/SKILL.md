---
name: vendas-campanha-utm
description: Monta links de campanha (Meta Ads, bio, story, direct) para o app com UTM padronizada, para o funil e o checkout Kiwify saberem de onde veio a venda. Use antes de subir anúncio ou trocar link da bio.
---

# vendas-campanha-utm

Departamento: **Marketing e vendas** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Anúncio novo, link da bio, story, post fixado, mensagem de WhatsApp.

## Passos
1. Destino sempre `https://portugues-em-questoes-site.vercel.app/quiz.html` (nunca `abrir.html` nem `intent://`).
2. Padrão: `utm_source` (instagram, facebook, whatsapp), `utm_medium` (ads, story, bio, reels, direct), `utm_campaign` (tema_mes, ex. `gabarite_jan`), `utm_content` (criativo, ex. `crase_v2`).
3. Só letras minúsculas, números e `_`. Nada de e-mail, telefone ou nome de pessoa na UTM (o app troca por `outro`).
4. Registre a campanha numa planilha simples: link, data, verba, criativo.
5. Depois de 7 dias, compare no painel `/metricas.html` (ver [dados-ler-funil](../dados-ler-funil/SKILL.md)).

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não instalar pixel nem conectar conta de anúncio sem decisão do dono.
- O link de checkout é o do produto certo: Gabarite = `pay.kiwify.com.br/Beender`. `dycCxLD` é o Plano Essencial, outro produto.

## Como testar
- Abra o link num celular (ou `e2e-abrir.mjs` com a UTM) e confira, no app, que o botão de assinar leva a UTM até o checkout.
