# Biblioteca de skills do PEQ

Manuais curtos e reutilizáveis que o Claude Code lê e executa sem reexplicar contexto. Ficam em `.claude/skills/<nome>/SKILL.md` (formato de skill do Claude Code: frontmatter `name` + `description`). Conteúdo próprio do Português em Questões.

**Não use todas. Comece pelo departamento que mais trava o funil esta semana** ([projeto-comecar-pelo-gargalo](../.claude/skills/projeto-comecar-pelo-gargalo/SKILL.md)).

Toda skill tem: Quando usar · Passos · Limites · Como testar. O formato é verificado por `tests/skills.test.mjs`.

## Foco e memória do projeto

- [projeto-decisoes-e-limites](../.claude/skills/projeto-decisoes-e-limites/SKILL.md): Memória fixa do PEQ: fatos de produto, decisões tomadas e limites inegociáveis.
- [projeto-comecar-pelo-gargalo](../.claude/skills/projeto-comecar-pelo-gargalo/SKILL.md): Escolhe por onde começar quando há muita coisa a fazer no PEQ: identifica o gargalo do funil e abre só a skill daquele departamento.

## Questões e conteúdo

- [questoes-revisar-comentada](../.claude/skills/questoes-revisar-comentada/SKILL.md): Revisa uma questão comentada do PEQ antes de publicar no app ou no Instagram: gabarito único, comentário que cita a regra, distratores plausíveis.
- [questoes-adicionar-lote](../.claude/skills/questoes-adicionar-lote/SKILL.md): Adiciona um lote de questões comentadas ao app (array QUESTOES do quiz.html) sem quebrar progresso, trilhas nem limite grátis.

## Marketing e vendas

- [vendas-campanha-utm](../.claude/skills/vendas-campanha-utm/SKILL.md): Monta links de campanha (Meta Ads, bio, story, direct) para o app com UTM padronizada, para o funil e o checkout Kiwify saberem de onde veio a venda.
- [vendas-copy-honesta](../.claude/skills/vendas-copy-honesta/SKILL.md): Checklist para revisar copy de anúncio, post, paywall ou página de vendas do PEQ antes de publicar.

## Design e app

- [app-auditar-tela-mobile](../.claude/skills/app-auditar-tela-mobile/SKILL.md): Audita uma tela do PEQ no celular (quiz, paywall, perfil, página de vendas): toque, leitura, contraste, tempo até a 1ª questão.
- [app-pwa-mudanca-segura](../.claude/skills/app-pwa-mudanca-segura/SKILL.md): Faz mudanças no PWA (sw.js, manifest, ícones, splash) sem prender assinante em versão velha nem quebrar login.

## Operações e assinante

- [assinante-liberar-acesso](../.claude/skills/assinante-liberar-acesso/SKILL.md): Diagnostica e resolve o caso 'paguei e não liberou' do Plano Gabarite sem expor dados do cliente.
- [assinante-webhook-kiwify](../.claude/skills/assinante-webhook-kiwify/SKILL.md): Regras para mexer no webhook da Kiwify (api/webhook-kiwify.js) com teste antes e depois.

## Automação e dados

- [dados-ler-funil](../.claude/skills/dados-ler-funil/SKILL.md): Lê o funil anônimo do PEQ (abriu app → 1ª questão → paywall → checkout → ativação → D1/D7) e escolhe a próxima ação pelo pior passo.
- [dados-novo-evento](../.claude/skills/dados-novo-evento/SKILL.md): Adiciona um evento novo ao funil anônimo (cliente + lista permitida no servidor) sem coletar dado pessoal.
- [dados-indicacao-recompensa](../.claude/skills/dados-indicacao-recompensa/SKILL.md): Passo a passo para ligar a recompensa por indicação (hoje desligada por flag) com regras antifraude.

## Sites e testes

- [testes-rodar-regressao](../.claude/skills/testes-rodar-regressao/SKILL.md): Roda a regressão completa do PEQ (webhook, métricas, indicação, skills, jornada mobile, PWA, comunidade, abrir.html) antes de abrir ou mesclar PR.
- [sites-link-instagram-seguro](../.claude/skills/sites-link-instagram-seguro/SKILL.md): Garante que links do PEQ abertos dentro do Instagram/Facebook vão direto para o app web, sem aviso 'você está saindo do app' e sem perder UTM.

## Criar uma skill nova

1. Pasta `.claude/skills/<nome-em-kebab>/SKILL.md`; `name` igual ao nome da pasta.
2. `description` diz o que faz e quando usar (é por ela que o Claude decide abrir a skill).
3. As quatro seções obrigatórias, curtas. Links relativos que existam.
4. Adicione aqui no departamento certo e rode `node --test tests/skills.test.mjs`.
