# Testes

Nada aqui toca produção: o webhook roda contra um Postgres **local e descartável** e o E2E simula a API no navegador. Todos os dados são fictícios (`example.com`).

## 1. Webhook Kiwify → assinaturas → plano, e métricas agregadas (node:test)

```bash
npm install --no-save pg@8
TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres \
  node --import ./tests/registrar-loader.mjs --test --test-concurrency=1 tests/*.test.mjs
```

`registrar-loader.mjs` troca `@neondatabase/serverless` por `neon-pg-shim.mjs` (mesma interface `sql\`...\``) só durante o teste. Os testes apagam e recriam as tabelas `usuarios` e `assinaturas`: **use só um banco de teste vazio**.

## 2. Jornada do assinante no celular (Playwright)

```bash
python3 -m http.server 8765 --bind 127.0.0.1 &
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-acesso.mjs
```

Requer o Playwright instalado globalmente. Defina `SHOTS=/pasta` para salvar capturas.



## 4. Funil, caderno de erros, meta diária e painel (Playwright)

```bash
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-metricas.mjs     # funil + painel ("Lembrar token": opt-in, só após 200, 401 esquece)
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-comunidade.mjs   # convite, ligas, compartilhar, marca
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-abrir.mjs        # abrir.html: redirect https com UTMs, sem intent://
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-trilhas.mjs      # card "Comece pelo que mais te trava"
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-apk.mjs          # página de download do APK Android
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-visual-mobile.mjs # 1º viewport 360–430px no Instagram
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-duet.mjs         # medição, Revisar hoje 1/3/7, meta + celebração, painel por tema
```

Confere que cada evento do funil sai 1x, com a origem do 1º acesso e sem e-mail/fbclid; que caderno de erros e meta diária persistem; e que o painel só mostra agregados.

## Comunidade / indicação

- `tests/indicacao.test.mjs` (node:test, sem banco): regras anti-fraude de `api/_indicacao.js`.
- `tests/e2e-comunidade.mjs` (Playwright): código de convite, atribuição de origem, autoindicação, card de resultado sem dados pessoais, ligas sem usuários falsos, assinatura "Desenvolvido por Jhon".

## abrir.html

`tests/e2e-abrir.mjs` simula Instagram in-app Android/iOS, Chrome Android e Safari iOS (UA) e captura toda navegação pedida via CDP `Page.frameRequestedNavigation` (pega `intent://`, que hooks em `location` não pegam). Controle: `ABRIR_ANTIGO=<arquivo>` serve a versão antiga, que deve falhar.

## Skills do projeto

`node --test tests/skills.test.mjs` valida `.claude/skills/*/SKILL.md` (frontmatter `name` = pasta, `description` com "Use", 4 seções, links relativos existentes) e o índice `docs/skills.md`. Também roda junto com `tests/*.test.mjs`.

## App Android (APK)

`tests/apk.test.mjs` confere que `downloads/portugues-em-questoes.apk`, `instalar.html` (versão, tamanho, SHA-256), `.well-known/assetlinks.json` e `android/app/build.gradle` estão coerentes e que nenhuma chave está versionada. Com `ANDROID_HOME` apontando para um SDK com build-tools 36.0.0, também verifica a assinatura (`apksigner`) e o manifesto (`aapt2`). Ver `android/README.md`.

### Banco de questões e "Duet premium"

- `tests/questoes.test.mjs` (node --test): as 152 questões têm id único, 5 alternativas distintas, gabarito A–E, comentário com 90+ caracteres e nenhuma banca/ano inventado. Também falha se as correções de gabarito único da auditoria (#7, #14, #16, #23, #24, #25, #29) forem revertidas. O tamanho mínimo é só um piso: a qualidade didática (regra + por que as outras erram) foi revisada à mão.
- `tests/e2e-duet.mjs` (Playwright): eventos `questao_respondida` (`a_<tema>`/`e_<tema>`), `sessao_iniciada`/`sessao_completa` (modo) com origem de 1º toque e sem dado pessoal; revisão espaçada 1/3/7 (errou → amanhã, acerto avança, erro reseta, 3º acerto fixa e sai), migração do caderno antigo, "Revisar hoje" só com as do dia e sem consumir o limite grátis; meta 5 com anel/chama/escudo e celebração 1x por dia; painel por tema; início em 360/390/430px e Instagram in-app sem estouro.
- Decisão "Revisar hoje aberto para todos": `e2e-duet.mjs` também confere que quem é grátis e já está no limite (10/10) continua revisando, que no fim vê uma oferta sem bloqueio (não é modal; `Voltar ao início` continua) com link do Plano Gabarite, UTM preservada e ponto `revisao_fim` mesmo com `utm_content` de anúncio, e que assinante não vê a oferta.

### UTM no cadastro e tráfego de teste

- `tests/utm-cadastro.test.mjs` (node --test, Postgres local): cadastro grava a UTM do 1º acesso em `utm_origem`/`utm_campanha` sem mexer em `origem` (consentimento); `peq_app_teste` vira `teste=true` com a campanha inteira; sem UTM grava `direto`; app antigo sem o campo fica NULL (não inventa); 1º toque não é sobrescrito; comprador criado pelo webhook recebe a UTM ao entrar no app com plano intacto; valor com `@`/HTML vira `outro`; eventos de teste vão para origem `teste` e o painel os exclui do funil e das contas (mostra à parte); migração idempotente.
- `tests/e2e-utm-teste.mjs` (Playwright + APIs REAIS + Postgres local, sobe o próprio servidor): chegada com `utm_campaign=peq_app_teste` → 2 questões → cadastro → linha no banco → eventos → `/metricas.html`. Também o aluno real, o aluno sem UTM e a isca (`gratis.html`).
  `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-utm-teste.mjs`

### Oferta do e-book (Plano Essencial)

- `tests/e2e-ebook.mjs` (Playwright + APIs REAIS + Postgres local; página de vendas simulada por `route`): 5 questões → card aparece (não antes) → "Ver o e-book" abre `questoes-portugues.vercel.app` com `utm_source=app&utm_medium=quiz&utm_campaign=peq_app_ebook&utm_content=<origem>.<campanha>` → `oferta_ebook_vista`/`oferta_ebook_clique` gravados no banco com origem/campanha; dispensar não repete no dia (nem recarregando) e volta no dia seguinte; assinante nunca vê; na 10ª (paywall do Gabarite) não aparece e o paywall segue intacto; convivência 1 oferta/dia com o card do fim da revisão; tráfego de teste em origem `teste` e fora do painel por padrão; 360px Instagram/430px/iPhone sem estouro e toque ≥ 44px. Helper do servidor local: `tests/servidor-local.mjs`.
  `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-ebook.mjs`

### Funil app → cadastro → oferta → checkout (painel incluído)

- `tests/e2e-funil.mjs` (Playwright + APIs REAIS + Postgres local; Kiwify e página do e-book simuladas por `route`, todo o resto da internet bloqueado):
  - gate após 2 questões ("10 questões grátis · sem cartão · sem senha"), Enter no formulário, sugestão de e-mail (gmial.com → gmail.com, não bloqueia), volta na "Questão 3", UTM gravada na conta;
  - Instagram (navegador interno) sem o botão do Google, que lá falha;
  - checkout Gabarite com utm/src/sck do anúncio mesmo voltando dias depois sem UTM (último toque ≤ 30 dias), ponto do clique (`paywall_10`) sem virar o `utm_content` do anúncio, e **sem contagem dupla** do clique quando a página sai para a Kiwify;
  - link do e-book com src/sck; paywall sem prometer flashcards/mapas (que são do e-book); coorte "viu o e-book" (`paywall_apos_ebook`, `checkout_apos_ebook`);
  - `/api/metricas`: 401 sem token (sem números), 404 desligado; `metricas.html` com passo único da Vercel quando desligado; "De relance", funil por origem, canibalização, cadastros de teste à parte, sem e-mail;
  - `index.html`/`gratis.html`/`e-book.html` repassando utm/src/sck aos links Kiwify, à página do e-book e ao app;
  - 360px Instagram/430px/iPhone 13: gate, paywall e páginas de venda sem estouro, toque ≥ 44px.
  `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-funil.mjs`

- `tests/e2e-anuncio.mjs` (Playwright + APIs REAIS + Postgres local): link do anúncio `utm_campaign=peq_app_teste` (campanha REAL) no Instagram Android/iPhone e Chrome, 360×560 a 430×740: sem boas-vindas, questão #151 (Há/A) com as 5 alternativas acima da barra sem rolar, em < 3s, 1 toque responde; `primeira_questao`/`primeira_questao_vista` no banco como reais; cadastro "Salve seu progresso" só após a 3ª; `?peq_teste=1`/`utm_source=teste` continuam teste; migração desmarca aparelho marcado pela regra antiga; `app_aberto` 1x com reload/nova aba e não conta página oculta; painel mostra peq_app_teste como real.
  `TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-anuncio.mjs`
  Desde o modo rápido: 1ª tela do anúncio = só "Toque na resposta certa", "Há 3 anos ou A 3 anos?" e 2 botões largos (≥ 56px); questões 2 e 3 (#25, #13) no mesmo formato; "viu" 1x por sessão e só visível (pré-carregado/oculto ou coberto não conta).

- `tests/e2e-retencao.mjs` (Playwright, API simulada, relógio fixo): sprint de retenção.
  - Missão "Faça hoje 5 questões de crase": só assinante, novas primeiro (ou revisão começando pelas erradas), "Hoje não" volta amanhã, conta no progresso, erros vão ao caderno.
  - "Qual banca você estuda?": só depois da 1ª resposta, nunca no modo rápido; 1x por aparelho; "Prefiro não responder" = 7 dias; painel mostra a distribuição.
  - Dias seguidos no topo: "N dias" com estado (jogou hoje / falta jogar hoje); sequência parada há 3+ dias aparece como 0; escudo; cabe em 360px.
  - Caderno 1/3/7 com o calendário andando: erra no quiz (dia 0), revisa nos dias 1, 4 e 11 e sai; nada antes da hora; erro na revisão volta a 1 dia; erro no modo rápido entra no caderno. Regra em `docs/caderno-de-erros.md`.
  `NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:8765 node tests/e2e-retencao.mjs`

- `tests/e2e-cadastro-opcional.mjs` (APIs reais + Postgres local, Instagram 360×560 e iPhone in-app):
  - os 2 botões iguais e tocáveis;
  - pular → 4ª/5ª → oferta do e-book → conta na 6ª;
  - salvar → formulário → conta → 4ª/5ª → e-book;
  - orgânico igual;
  - "viu" 1x (reload, nova aba e webview não duplicam; pré-carregado sem foco não conta até o toque; quem já respondeu não entra; aba oculta não conta).
  `TEST_DATABASE_URL=... NODE_PATH=$(npm root -g) node --import ./tests/registrar-loader.mjs tests/e2e-cadastro-opcional.mjs`
