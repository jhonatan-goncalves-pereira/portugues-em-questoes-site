# Painel de métricas (`/metricas.html`)

Painel interno do PEQ. Mostra **só números agregados** (contagens por dia, evento, origem e campanha). Nenhum nome, e-mail ou linha individual sai da API.

## Ligar e acessar

1. A variável `METRICAS_TOKEN` (32+ caracteres) fica na Vercel, em **Production**.
2. Ela só vale a partir do **próximo deploy de produção**. Um merge na `main` já dispara esse deploy automaticamente.
3. Abra `https://portugues-em-questoes-site.vercel.app/metricas.html`.
   - "Status: painel ligado" → cole o token e toque em **Carregar**.
   - "Status: painel desligado" → o deploy ainda não pegou a variável, ou ela não está em Production. O próprio painel mostra o passo a passo.
4. O token fica só na aba (`sessionStorage`). Guarde-o num gerenciador de senhas. Se vazar, troque o valor na Vercel e faça um novo deploy.
4. Por padrão o token fica só na aba (`sessionStorage`). Para a rotina ou para não colar toda vez, veja "Lembrar token" abaixo. Guarde-o num gerenciador de senhas. Se vazar, troque o valor na Vercel e faça um novo deploy.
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

## Lembrar token e leitura pela rotina (desde 22/12/2026)

**No painel:**
- **Lembrar token neste navegador** vem desmarcado (opt-in).
  - Se você marcar, o token é salvo no `localStorage` deste navegador, e **só depois** de um carregamento com sucesso (HTTP 200). Token errado nunca é salvo.
- Ao abrir o painel com token lembrado, ele preenche o campo e **carrega sozinho**.
- Se a API responder 401 (token rotacionado na Vercel), o token lembrado é **apagado** e o painel pede o atual.
- **Esquecer token** apaga o lembrado e o da aba, e limpa a tela. Use em computador compartilhado ou ao rotacionar.
- Token **nunca** vai em URL:
  - se alguém abrir `/metricas.html?token=...`, o painel ignora o valor e o tira da barra;
  - mesmo assim o servidor registra essa URL no log, então **não faça isso**.
  - O token também não vai para console, código nem arquivo.

**Instrução operacional da rotina (leitura do funil):**
1. Uma vez, por uma pessoa: abra `/metricas.html` **no mesmo perfil de navegador que a rotina usa**. Cole o `METRICAS_TOKEN` da Vercel, marque **Lembrar token neste navegador** e toque em **Carregar**.
2. A rotina abre `/metricas.html` nesse mesmo perfil e espera alguns segundos. Depois lê o atributo `data-estado` do `<body>`:
   - `ok`: dados carregados; ler "De relance" e o funil;
   - `sem-token`: **campo vazio, não há token salvo neste perfil**. A rotina **não inventa, não procura e não pede token em chat ou arquivo**: registra "painel sem token neste navegador" e avisa o dono para repetir o passo 1;
   - `token-invalido`: o token foi rotacionado e já foi esquecido; avisar o dono para repetir o passo 1;
   - `desligado`: `METRICAS_TOKEN` não está configurado na Vercel;
   - `erro`: falha de rede ou da API; tentar de novo mais tarde.
3. Ao rotacionar o token na Vercel: no navegador da rotina, a próxima abertura dá 401 e esquece o token sozinha. Repita o passo 1 com o token novo.

**Risco aceito:** o token lembrado fica legível por qualquer script deste domínio nesse navegador. Por isso o lembrar é opt-in e deve ser usado só num perfil de navegador dedicado e de confiança. O token só dá leitura de números agregados, sem nome nem e-mail.

## Limites (de propósito)

- Os eventos contam no máximo 1x por aparelho, ou 1x por dia, conforme o evento. São aproximações de pessoas, não identificações.
- Sem pixel, sem id de pessoa, sem IP. Não dá para seguir uma pessoa no funil, só contar etapas.
- Consultas equivalentes para rodar direto no banco: `docs/metricas.sql`.

## 1ª questão (desde 22/12/2026)

- "Viu a 1ª questão na tela" (`primeira_questao_vista`), regra desde 23/12/2026. Conta só quando tudo isto é verdade:
  - o aparelho **ainda não respondeu nenhuma** questão (quem volta depois de responder não entra, senão inflava o denominador);
  - **1x por sessão**: aba atual, ou outra aba/webview do mesmo aparelho nos últimos 30 min. Fechar o Instagram e tocar de novo no anúncio não duplica;
  - página visível, não pré-renderizada, com as respostas na tela e nada por cima;
  - **alguém olhando**: a página tem foco ou houve toque, rolagem ou tecla. Um webview pré-carregado pode dizer "visível" sem estar na frente, então não conta. Quem toca direto na resposta conta no próprio toque.
  - A faixa de tempo (`<1s`, `1-3s`, `3-5s`, `>5s`) conta a partir do momento em que a página ficou visível.
  - Antes desta correção, contava também página pré-carregada ou oculta (por exemplo, o preload do Instagram), o que inflava o "viu". Compare só dias depois do deploy.
- "Respondeu a 1ª questão" (`primeira_questao`, enviado na hora) continua contando 1x por aparelho.
- Visitante de anúncio vê primeiro o **modo rápido**: só "Toque na resposta certa", a pergunta e 2 botões. As 3 questões vêm do banco (#152, #25 e #13), mostradas com a certa e um erro comum da própria questão. Depois da 3ª vem "Salve seu progresso", **opcional** (veja abaixo).
- Meta: abriu → respondeu ≥ 15%; questão na tela em até 3s.
- Linhas com origem `reclassificado` = eventos de `peq_app_teste` gravados como teste pela regra antiga e devolvidos ao real pelo bloco R2 de `docs/metricas.sql`.

## Qual banca você estuda?
- O card aparece na tela inicial depois da 1ª questão respondida. Nunca aparece na primeira tela do anúncio (modo rápido).
- Opções: Cebraspe, FGV, FCC ou Outra. "Prefiro não responder" pergunta de novo em 7 dias.
- A resposta fica só no aparelho (`peq_banca`). Vai ao servidor como contagem anônima `banca_escolhida`, 1x por aparelho, sem conta, e-mail ou nome.
- O painel mostra a tabela "Qual banca você estuda?" com respostas e %. Use 90 dias para ver o acumulado.
- Limite [Certeza]: quem troca de aparelho ou limpa o navegador pode responder de novo. Leia como amostra de preferência, não como contagem de pessoas.
- A resposta ainda não muda as questões do app: o banco não é separado por banca. Por isso o card não promete personalização.

## Cadastro opcional depois da 3ª (anúncio, desde 23/12/2026)
- A tela "Salve seu progresso" tem 2 botões **iguais** (mesma cor, tamanho, borda e fonte): "Salvar progresso" e "Continuar sem cadastro". Nada vem pré-marcado.
- Quem salva vê um formulário curto (nome e e-mail), também com "Continuar sem cadastro" igual, e volta para a questão 4.
- Quem pula segue para a 4ª e a 5ª sem conta, e na 5ª vê a oferta do e-book como qualquer pessoa. Na 6ª a conta grátis passa a ser necessária, e a tela diz isso.
- Eventos:
  - `cadastro_pedido` com detalhe `opcional_3` (tela de escolha) ou `gate_5` (conta necessária depois de pular);
  - `cadastro_escolha` com detalhe `salvar` ou `pular`, 1x por dia por aparelho.
- O painel mostra salvar × pular em %.
- Tráfego orgânico (sem anúncio) não mudou: conta obrigatória depois da 2ª.
