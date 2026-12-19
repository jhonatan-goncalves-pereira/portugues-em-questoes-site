// Regras de indicação e recompensa — módulo GENÉRICO e PURO (sem banco, sem
// rede): recebe fatos já verificados e decide se uma indicação pode render
// recompensa. Pode ser reaproveitado por outro app trocando só REGRAS_PADRAO.
//
// ESTADO: recompensa DESLIGADA. Nada no app concede dias premium ou XP por
// indicação enquanto INDICACAO_RECOMPENSAS_ATIVAS !== '1' na Vercel — e,
// mesmo ligada, ainda falta o backend que grava convites e concede o prêmio
// (ver docs/comunidade.md). A UI não promete recompensa.
import crypto from 'node:crypto';

export const REGRAS_PADRAO = Object.freeze({
  // Ação real do convidado que libera a recompensa (só fatos do servidor):
  //  'assinatura' = pagamento aprovado via webhook E fora da garantia.
  acaoExigida: 'assinatura',
  diasGarantia: 7,                 // espera a garantia (reembolso) acabar
  tetoPorPeriodo: 5,               // máx. de recompensas por convidante...
  periodoDias: 30,                 // ...a cada 30 dias
  janelaAtribuicaoDias: 30,        // clique no convite vale por 30 dias
  recompensaConvidante: { diasPremium: 7 },
  recompensaConvidado: { diasPremium: 0 },
  dominiosDescartaveis: [
    'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org',
    'yopmail.com', 'trashmail.com', 'sharklasers.com', 'getnada.com', 'dispostable.com', 'maildrop.cc',
  ],
});

export function recompensasAtivas(env = process.env) {
  return env.INDICACAO_RECOMPENSAS_ATIVAS === '1';
}

// Hash para comparar contas/aparelhos sem guardar o dado em claro.
export function hashIdentidade(valor, segredo) {
  return crypto.createHmac('sha256', String(segredo || '')).update(String(valor || '').trim().toLowerCase()).digest('hex');
}

// Código de convite: 8 caracteres base32 (Crockford, sem I/L/O/U), 40 bits
// aleatórios — não dá para adivinhar ou percorrer códigos em sequência.
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function gerarCodigoConvite(bytesAleatorios = crypto.randomBytes(5)) {
  let bits = 0n;
  for (const b of bytesAleatorios) bits = (bits << 8n) | BigInt(b);
  let codigo = '';
  for (let i = 0; i < 8; i++) { codigo = ALFABETO[Number(bits & 31n)] + codigo; bits >>= 5n; }
  return codigo;
}
export function codigoValido(codigo) {
  return typeof codigo === 'string' && /^[0-9A-HJKMNP-TV-Z]{8}$/.test(codigo);
}

function dominio(email) {
  return String(email || '').split('@')[1] || '';
}
function diasEntre(a, b) {
  return (new Date(b) - new Date(a)) / 86400000;
}

/**
 * Decide se UMA indicação rende recompensa. Todos os fatos vêm do servidor.
 * @param {object} f
 *   f.convidante {hashEmail, hashAparelhos:[], emailVerificado}
 *   f.convidado  {hashEmail, hashAparelhos:[], email, contaCriadaEm, emailVerificado,
 *                 pagamentoAprovadoEm, reembolsado}
 *   f.clique     {codigo, em}          primeiro clique (1º toque) no convite
 *   f.jaRecompensado                   este convidado já gerou recompensa?
 *   f.recompensasDoConvidante [datas]  recompensas já concedidas ao convidante
 *   f.agora                            Date/ISO
 * @returns {{recompensar:boolean, motivo:string}}
 */
export function avaliarIndicacao(f, regras = REGRAS_PADRAO, env = process.env) {
  const nao = (motivo) => ({ recompensar: false, motivo });
  if (!recompensasAtivas(env)) return nao('recompensas_desligadas');
  const { convidante, convidado, clique } = f || {};
  if (!convidante || !convidado || !clique) return nao('dados_incompletos');
  if (!codigoValido(clique.codigo)) return nao('codigo_invalido');
  // autoindicação: mesmo e-mail ou mesmo aparelho
  if (convidante.hashEmail && convidante.hashEmail === convidado.hashEmail) return nao('autoindicacao_email');
  const aparelhos = new Set(convidante.hashAparelhos || []);
  if ((convidado.hashAparelhos || []).some((h) => aparelhos.has(h))) return nao('autoindicacao_aparelho');
  // conta precisa ser nova: criada DEPOIS do clique e dentro da janela
  if (!convidado.contaCriadaEm || new Date(convidado.contaCriadaEm) < new Date(clique.em)) return nao('conta_anterior_ao_convite');
  if (diasEntre(clique.em, convidado.contaCriadaEm) > regras.janelaAtribuicaoDias) return nao('fora_da_janela');
  // e-mails descartáveis / não verificados
  if (regras.dominiosDescartaveis.includes(dominio(convidado.email).toLowerCase())) return nao('email_descartavel');
  if (!convidado.emailVerificado || !convidante.emailVerificado) return nao('email_nao_verificado');
  // cada convidado rende no máximo 1 recompensa
  if (f.jaRecompensado) return nao('ja_recompensado');
  // ação real: assinatura paga e fora da garantia, sem reembolso
  if (regras.acaoExigida === 'assinatura') {
    if (!convidado.pagamentoAprovadoEm) return nao('sem_assinatura');
    if (convidado.reembolsado) return nao('reembolsado');
    if (diasEntre(convidado.pagamentoAprovadoEm, f.agora) < regras.diasGarantia) return nao('aguardando_garantia');
  }
  // teto por período
  const recentes = (f.recompensasDoConvidante || []).filter((d) => diasEntre(d, f.agora) < regras.periodoDias);
  if (recentes.length >= regras.tetoPorPeriodo) return nao('teto_atingido');
  return { recompensar: true, motivo: 'ok' };
}
