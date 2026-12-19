# Isca por palavra-chave (planejamento, NÃO ativo)

Ideia: o post convida a comentar uma palavra e a pessoa recebe um material **real nosso**. Nada aqui está automatizado. Nenhuma conta foi conectada e nenhuma mensagem é enviada por este repo.

## Como ficaria no PEQ

| Post | Palavra | O que a pessoa recebe (já existe) |
|---|---|---|
| Carrossel "5 erros de crase que derrubam na prova" | `CRASE` | Link `/quiz.html?atalho=treino&utm_source=instagram&utm_medium=comentario&utm_campaign=isca_crase` (abre direto no treino; 2 questões sem cadastro). **Hoje não existe link que abra uma trilha específica**: um `?tema=` seria um ajuste pequeno no app, a fazer só se o nível 1 der resultado. |
| Reels "vírgula antes do 'e'" | `VIRGULA` | Mesmo formato, `utm_campaign=isca_virgula` |
| Post do material grátis | `MATERIAL` | Link para `gratis.html` com UTM |

Regra: a resposta entrega o que o post prometeu, **sem exigir seguir/compartilhar** e sem prometer aprovação ([vendas-copy-honesta](../.claude/skills/vendas-copy-honesta/SKILL.md)). UTM pelo padrão de [vendas-campanha-utm](../.claude/skills/vendas-campanha-utm/SKILL.md). Para o aluno, o app já mostra "Comece pelo que mais te trava" depois que ele erra.

## Três níveis de execução

1. **Manual (pode começar já, custo zero):** o dono responde no direct quem comentou, colando o link com UTM de um texto pronto. Medição: `app_aberto` com `utm_medium=comentario` no `/metricas.html`.
2. **Resposta automática da plataforma:** recursos nativos do Instagram/Meta para conta profissional, se disponíveis na conta. Decisão e configuração do dono.
3. **Ferramenta de terceiros (ManyChat e similares):** exige conectar a conta do Instagram, aceitar termos e talvez pagar. **Depende de aprovação explícita do dono.** Não fazer daqui.

## Limites (valem para qualquer nível)

- Só responder a quem comentou a palavra (pedido explícito). Nada de mensagem em massa, sequência não pedida ou lista comprada.
- Respeitar as regras de mensagens da Meta (janela de resposta, limites de automação). Confirme na central de ajuda da Meta antes do nível 2 ou 3.
- Não guardar @ ou dados de quem comentou em planilha ou no app. A medição é só pela UTM agregada.
- O material entregue precisa existir e funcionar no celular antes do post sair.

## O que falta (dono)

- Se quiser link por tema, pedir o `?tema=` no app (com E2E).
- Escolher o 1º tema (sugestão: o tema com mais `gargalo_treino` no painel depois de 2 semanas).
- Decidir o nível (1 é suficiente para validar).
- Escrever o texto de resposta e testar o link num celular dentro do Instagram ([sites-link-instagram-seguro](../.claude/skills/sites-link-instagram-seguro/SKILL.md)).
