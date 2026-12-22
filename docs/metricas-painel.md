# Painel de métricas (`/metricas.html`)

Painel interno do PEQ. Mostra **só números agregados** (contagens por dia, evento, origem e campanha). Nenhum nome, e-mail ou linha individual sai da API.

## Ligar e acessar

1. A variável `METRICAS_TOKEN` (32+ caracteres) fica na Vercel, em **Production**.
2. Ela só vale a partir do **próximo deploy de produção**. Um merge na `main` já dispara esse deploy automaticamente.
3. Abra `https://portugues-em-questoes-site.vercel.app/metricas.html`.
   - "Status: painel ligado" → cole o token e toque em **Carregar**.
   - "Status: painel desligado" → o deploy ainda não pegou a variável, ou ela não está em Production. O próprio painel mostra o passo a passo.
4. O token fica só na aba (`sessionStorage`). Guarde-o num gerenciador de senhas. Se vazar, troque o valor na Vercel e faça um novo deploy.

Sem o token, `/api/metricas` responde 401 (ou 404 se o painel estiver desligado) e não devolve nenhum número.

Histórico: token rotacionado na Vercel em 22/12/2026 (valor antigo invalidado; o valor nunca vai para o repositório).

## Filtros

- **Período:** 7, 30 ou 90 dias.
- **Incluir tráfego de teste:** desmarcado por padrão. O tráfego de teste (só explícito: aparelho aberto com `?peq_teste=1` ou `utm_source=teste`; desde 22/12/2026 a campanha `peq_app_teste` é tráfego REAL) fica fora de todos os números e aparece só no aviso e na tabela "Cadastros de teste".

## Como ler

**De relance**
- Aparelhos que abriram o app hoje e em 7 dias. O número de 7 dias soma aparelho-dia, não pessoas únicas.
- Contas ativas: sincronizaram o progresso no dia.
- Cadastros hoje, em 7 dias e no total.
- Contas premium e assinaturas ativas na Kiwify.
- CTR da oferta do e-book, cliques no checkout do Gabarite e acessos ativados.

**Funil**: abriu → 1ª questão → pedido de cadastro → cadastro → paywall (10 questões) → checkout → ativou. A porcentagem é em relação à etapa anterior. **O pior passo é onde agir primeiro** (ver a skill `dados-ler-funil`).

**Funil por origem / campanha do 1º acesso**: o mesmo funil por canal, com as colunas da oferta do e-book. Serve para comparar o Instagram orgânico, os anúncios e a bio.

**Oferta do e-book (Plano Essencial)**
- Vistas, cliques e CTR do card que aparece depois da 5ª questão.
- A venda acontece na página do e-book (`utm_campaign=peq_app_ebook`) e não é medida aqui: confira na Kiwify.

**E-book x Gabarite (canibalização)**
- Compara "checkout ÷ paywall" do Gabarite entre os aparelhos que viram a oferta do e-book e os que não viram.
- Se o grupo que viu ficar bem abaixo, a oferta está tirando venda do Gabarite.
- Com menos de ~30 paywalls em cada grupo, trate como sinal, não como conclusão.

**Cadastros por origem**: UTM do 1º acesso de cada conta.
- `sem_registro` = conta anterior a essa medição.
- `direto` = a pessoa chegou sem UTM.

## Limites (de propósito)

- Os eventos contam no máximo 1x por aparelho, ou 1x por dia, conforme o evento. São aproximações de pessoas, não identificações.
- Sem pixel, sem id de pessoa, sem IP. Não dá para seguir uma pessoa no funil, só contar etapas.
- Consultas equivalentes para rodar direto no banco: `docs/metricas.sql`.

## 1ª questão (desde 22/12/2026)

- "Viu a 1ª questão na tela" (`primeira_questao_vista`, 1x por aparelho, com faixa de tempo `<1s`/`1-3s`/`3-5s`/`>5s`) e "Respondeu a 1ª questão" (`primeira_questao`, enviado na hora).
- Meta: abriu → respondeu ≥ 15%; questão na tela em até 3s.
- Linhas com origem `reclassificado` = eventos de `peq_app_teste` gravados como teste pela regra antiga e devolvidos ao real pelo bloco R2 de `docs/metricas.sql`.
