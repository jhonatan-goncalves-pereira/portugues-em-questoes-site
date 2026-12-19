# Comunidade, convite e ligas — arquitetura

Base genérica, reaproveitável em outro app trocando só configuração (URL do app, regras, textos).

## O que está ATIVO hoje

| Parte | Onde | O que faz |
|---|---|---|
| Código de convite | `quiz.html` → `codigoConvite()` | 8 caracteres base32 Crockford, 40 bits de `crypto.getRandomValues`, gerado e guardado no aparelho (`peq_convite_codigo`). Não sequencial, não derivado de e-mail/nome. |
| Link de convite | `linkConvite()` | `/quiz.html?convite=CODIGO&utm_source=convite&utm_medium=indicacao&utm_campaign=convite_app`. As UTMs seguem o mesmo caminho de origem já usado até o checkout Kiwify. |
| Compartilhar convite | `compartilharConvite(canal)` | Web Share, WhatsApp (`wa.me/?text=`) ou copiar. Só quando a pessoa toca. Nada automático. |
| Chegada por convite | `registrarConviteRecebido()` | Guarda o 1º convite (`peq_convite_recebido`), ignora o próprio código do aparelho e códigos inválidos, conta `convite_recebido` 1x (sem o código nas métricas). |
| Compartilhar resultado | `compartilharResultado()` / `gerarCardResultado()` | Card 1080x1350 (PNG) ou texto, com acertos, XP, sequência, liga e o link de convite. Sem nome/e-mail. |
| Ligas semanais | `fecharSemanaAnterior()`, `renderRanking()` | Histórico das últimas 8 semanas e recorde pessoal. Placar com outras pessoas: estado vazio honesto, sem usuários fictícios. |
| Assinatura | `assinaturaDev()`, `#modal-sobre` | "Desenvolvido por Jhon · Sobre o app" no fim do Perfil; modal com WhatsApp de suporte, Instagram e privacidade. |
| Métricas | `api/_metricas.js` | Eventos agregados `convite_compartilhado` (detalhe = canal), `convite_recebido`, `resultado_compartilhado` (imagem/texto). |

## O que está ATRÁS DE FLAG (desligado)

`api/_indicacao.js` — regras puras de recompensa. `recompensasAtivas()` só retorna `true` com `INDICACAO_RECOMPENSAS_ATIVAS=1`. Nenhuma tela promete prêmio (teste E2E verifica).

### Regras anti-fraude (`avaliarIndicacao`)

Na ordem em que são checadas; a 1ª que falhar devolve o motivo:

1. flag desligada → `recompensas_desligadas`
2. código inválido → `codigo_invalido`
3. mesmo e-mail (hash) convidante = convidado → `autoindicacao_email`
4. mesmo aparelho (hash) → `autoindicacao_aparelho`
5. conta do convidado criada antes do clique → `conta_anterior_ao_convite`
6. clique há mais de 30 dias → `fora_da_janela`
7. e-mail descartável → `email_descartavel`; e-mail não verificado → `email_nao_verificado`
8. convidado já gerou recompensa antes → `ja_recompensado` (1 recompensa por convidado, para sempre)
9. sem pagamento aprovado pelo webhook → `sem_assinatura`; reembolsado/chargeback → `reembolsado`
10. dentro dos 7 dias de garantia → `aguardando_garantia`
11. convidante já tem 5 recompensas nos últimos 30 dias → `teto_atingido`
12. senão → `ok` (7 dias premium para quem convidou; 0 para o convidado)

## O que falta para LIGAR recompensa (não fazer sem decisão do dono)

1. **Tabela `convites`** (migração idempotente `CREATE TABLE IF NOT EXISTS`, reversível com `DROP TABLE`): `codigo`, `email_hash_convidante`, `criado_em`.
2. **Tabela `indicacoes`**: `codigo`, `email_hash_convidado`, `aparelho_hash`, `clicado_em`, `status`, `motivo`, `recompensado_em`. Único por `email_hash_convidado`.
3. **Endpoint** que associa o código do aparelho à conta no cadastro (hoje o código fica só no aparelho).
4. **Ligação com o webhook Kiwify**: ao aprovar pagamento do convidado, criar a indicação como `aguardando_garantia`; um job diário reavalia com `avaliarIndicacao` e concede. **Não mexer na lógica atual do webhook** — só acrescentar um passo depois da liberação, com teste antes/depois.
5. **Coluna de validade premium** (`premium_ate`) para dar "dias" sem tocar em preço/produto. Hoje o plano é por assinatura Kiwify, sem prazo próprio.
6. **Segredo HMAC** (`INDICACAO_SEGREDO`) na Vercel.
7. **Copy**: só depois de 1–6 em produção, trocar o texto do convite para mencionar a recompensa, com regras visíveis (teto, garantia).

## Reaproveitar em outro app

- Copie `api/_indicacao.js` e ajuste `REGRAS_PADRAO`.
- No front: `codigoConvite`, `linkConvite`, `registrarConviteRecebido`, `compartilharConvite`, `gerarCardResultado` dependem só de `APP_URL`, de um prefixo de localStorage e de `registrarEvento`.
