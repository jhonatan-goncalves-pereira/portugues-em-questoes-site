---
name: projeto-decisoes-e-limites
description: Memória fixa do PEQ: fatos de produto, decisões tomadas e limites inegociáveis. Use no início de qualquer tarefa no repo para não reexplicar contexto nem repetir erro.
---

# projeto-decisoes-e-limites

Departamento: **Foco e memória do projeto** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Começo de sessão; antes de mexer em venda, acesso ou dados.

## Passos
1. Produto pago: Plano Gabarite, checkout Kiwify `pay.kiwify.com.br/Beender`. `dycCxLD` é o Plano Essencial (outro produto, não reutilizar).
2. App: `quiz.html` (questões, trilhas, caderno de erros, meta diária, ligas, convite). API serverless em `api/` com Neon Postgres. Arquivos `api/_*.js` não são rotas.
3. Liberação premium por e-mail da compra via webhook; ativação pelo aluno em `?acesso=1`.
4. Grátis: 2 questões sem cadastro, 10 com cadastro.
5. Métricas: só agregados anônimos (`eventos_diarios`). Painel protegido por `METRICAS_TOKEN`.
6. Recompensa por indicação: desligada (`INDICACAO_RECOMPENSAS_ATIVAS`).
7. App Android: TWA em `android/` (pacote `br.com.portuguesemquestoes.app`), APK em `/downloads/portugues-em-questoes.apk`, verificação por `/.well-known/assetlinks.json`. A chave de assinatura fica com o dono, fora do repo: ver `android/README.md`.
8. "Revisar hoje" (caderno de erros 1/3/7) é **aberto para todos**, inclusive grátis (decisão de dez/2026). No fim da revisão, quem não assina vê uma oferta sem bloqueio (`oferta_vista`/`revisao_fim`, clique em `checkout_clicado`/`revisao_fim`). Reavaliar em 20/01/2027 com a regra do PR "Revisar hoje aberto": só trancar se houver dado novo que mostre ganho.
9. Atribuição: `usuarios.origem` é só o canal de consentimento (isca/quiz/google/webhook). A UTM do 1º acesso vai em `usuarios.utm_origem`/`utm_campanha` (NULL = conta anterior à medição; `direto` = sem UTM). Teste é SÓ explícito (desde 22/12/2026): `?peq_teste=1` ou `utm_source=teste` marcam o aparelho e a conta como teste (`teste=true`, eventos em origem `teste`), fora das métricas reais. Campanha com "teste" no nome (ex.: `peq_app_teste`, o anúncio real) é tráfego REAL. Desmarcar o aparelho: `?peq_teste=0`. Histórico gravado pela regra antiga: reclassificação em `docs/metricas.sql` (origem `reclassificado`).
10. Chegada por anúncio (URL com utm/fbclid/src ou navegador do Instagram/Facebook), sem conta e com menos de 3 respondidas: **modo rápido**. Sem topo, menu, instalar, boas-vindas nem toast. Só "Toque na resposta certa", a pergunta e 2 botões largos (≥ 56px). As 3 questões são do banco (#152 "Há 3 anos ou A 3 anos?", #25 Faz/Fazem, #13 Cabeleireiro), mostradas com o gabarito e um erro comum da própria questão, e cada uma tem explicação de 1 linha. Depois da 3ª vem "Salve seu progresso" **opcional**: "Salvar progresso" e "Continuar sem cadastro" com o MESMO visual (nunca rebaixar o "pular"). Quem pula vai até a 5ª (vê a oferta do e-book) e precisa de conta a partir da 6ª. Quem chega sem anúncio continua com 2 grátis e formato normal. Paywall e ofertas não mudam. `primeira_questao_vista`: só aparelho sem nenhuma resposta, 1x por sessão (aba ou 30 min no aparelho), questão visível e tocável e alguém olhando (foco ou toque).
11. Missão de hoje (só assinante): card "Faça hoje 5 questões de crase" na abertura. Prioriza as questões de crase ainda não feitas; se já fez todas, revisa começando pelas erradas. "Hoje não" esconde até amanhã. Mesmo XP da questão normal, sem ranking, medalha ou ponto extra. Evento `missao_vista`; início e fim em `sessao_iniciada`/`sessao_completa` com detalhe `missao_crase`.
12. "Qual banca você estuda?" (Cebraspe/FGV/FCC/Outra): opcional, depois da 1ª resposta, fora do modo rápido. Fica no aparelho e vai como contagem anônima `banca_escolhida` (1x por aparelho). Não personaliza questões (o banco não é por banca), então a UI não promete isso.
13. Dias seguidos: tudo que MOSTRA a sequência usa `sequenciaAtual()` (vira 0 se a pessoa parou há 3+ dias, ou 2 sem escudo). `estado.streak` segue sendo o valor guardado/sincronizado e só muda em `registrarDia()`. Não mostrar `estado.streak` direto na UI.
10. Ofertas no app, no máximo 1 por dia/aparelho (`peq_oferta_dia`), nenhuma para assinante Gabarite: (a) Plano Gabarite sem bloqueio no fim do "Revisar hoje"; (b) e-book do Plano Essencial (PDF 51 págs, 100 questões, mapas mentais, flashcards, R$ 19,90 único, NÃO inclui o app) depois da 5ª questão, antes do limite grátis, levando a `https://questoes-portugues.vercel.app/` com `utm_source=app&utm_medium=quiz&utm_campaign=peq_app_ebook&utm_content=<origem>.<campanha do 1º acesso>`. A primeira que aparecer no dia vale; a outra espera o dia seguinte. O card diz que o e-book não inclui o app e que o app completo é o Gabarite; o paywall do Gabarite só lista o que o app tem (sem flashcards/mapas, que são do e-book). Canibalização: coorte `paywall_apos_ebook`/`checkout_apos_ebook`/`ativacao_apos_ebook` (aparelhos que viram o card), comparada no painel.
   Origem no checkout Gabarite: UTM da sessão; sem ela, o último toque com campanha dos últimos 30 dias (`peq_origem_ultima`); sem nenhum, `src=quiz_app`. O ponto do clique vai em `data-ponto` (não usar `utm_content`, que pode ser do anúncio). Site (`index.html`, `gratis.html`, `e-book.html`) repassa utm/src/sck da chegada aos links Kiwify, à página do e-book e ao app; sem UTM, não inventa. A página externa `questoes-portugues.vercel.app` precisa fazer o mesmo: `docs/utm-pagina-vendas.md`.
11. Arquitetura de comunidade: `docs/comunidade.md`. Isca por palavra-chave: `docs/isca-palavra-chave.md`.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não mudar preço, produto ou checkout. Não instalar pixel, conectar contas, gastar dinheiro ou automatizar Instagram.
- Não misturar marca, texto ou dados de outros projetos do dono no PEQ.
- Copy honesta ([vendas-copy-honesta](../vendas-copy-honesta/SKILL.md)).

## Como testar
- Antes de afirmar um fato daqui, confira no código (`grep`) que ele ainda vale; se mudou, atualize esta skill no mesmo PR.
