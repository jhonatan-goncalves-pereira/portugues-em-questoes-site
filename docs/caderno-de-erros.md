# Caderno de erros (revisão 1/3/7)

Como funciona hoje, conferido por `tests/e2e-retencao.mjs` com o relógio andando (dez/2026).

## Regra
| Situação | Volta em | Exemplo (errou em 01/12) |
|---|---|---|
| Errou (quiz, trilha, missão ou modo rápido do anúncio) | 1 dia | 02/12 |
| Acertou na 1ª revisão | 3 dias | 05/12 |
| Acertou na 2ª revisão | 7 dias | 12/12 |
| Acertou na 3ª revisão | sai do caderno ("fixou") | — |
| Errou em qualquer revisão | recomeça: 1 dia | dia seguinte |

- Nada é cobrado antes da data: no dia do erro o card mostra "Próxima revisão amanhã".
- O card "Revisar hoje" na tela inicial mostra quantas tem hoje, amanhã e até 7 dias, e o total.
- Cada rodada tem até 10 questões. A revisão não consome o limite grátis.
- Erros antigos, de antes da agenda, entram como revisão de hoje, sem perder nada.

## Limites conhecidos
- [Certeza] O caderno fica **só no aparelho** (`peq_estado` no localStorage). Não vai para o servidor: quem troca de celular, limpa o navegador ou instala o app em outro aparelho começa com o caderno vazio. XP, acertos e sequência sincronizam com a conta; o caderno não.
- Corrigir isso exige guardar a agenda no servidor, ligada à conta. Seria uma migração de banco nova, que precisa ser idempotente, reversível e testada. Não foi feito neste sprint, que pedia só a confirmação.
