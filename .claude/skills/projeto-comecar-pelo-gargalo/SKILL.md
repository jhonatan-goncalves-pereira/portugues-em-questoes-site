---
name: projeto-comecar-pelo-gargalo
description: Escolhe por onde começar quando há muita coisa a fazer no PEQ: identifica o gargalo do funil e abre só a skill daquele departamento. Use quando a lista de ideias estiver maior que o tempo da semana.
---

# projeto-comecar-pelo-gargalo

Departamento: **Foco e memória do projeto** · Índice: [docs/skills.md](../../../docs/skills.md)

## Quando usar
- Planejamento da semana; excesso de ideias; dúvida entre "conteúdo, anúncio ou app".

## Passos
1. Leia o funil ([dados-ler-funil](../dados-ler-funil/SKILL.md)) e ache o passo com maior queda.
2. Mapeie o passo ao departamento:
   - pouca gente abre o app → Marketing e vendas
   - abre e não responde a 1ª questão → Design e app
   - responde e não volta (D1/D7) → Questões e conteúdo
   - vê o paywall e não clica → Marketing e vendas (copy/oferta)
   - paga e não ativa → Operações e assinante
3. Escolha **uma** skill desse departamento e uma meta mensurável para 7 dias.
4. Na semana seguinte, meça de novo antes de trocar de departamento.

## Limites
- Não alterar lógica de webhook, login/cadastro, liberação premium ou checkout sem teste que prove o bug antes e o conserto depois.
- Nada de dados de cliente real (nome, e-mail, documento) em código, log, teste, PR ou print.
- Não abrir três frentes ao mesmo tempo. Uma mudança por gargalo, medida.

## Como testar
- Ao fim dos 7 dias, a taxa do passo escolhido mudou? Registre no PR ou numa nota.
