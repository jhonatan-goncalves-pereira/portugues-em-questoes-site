// Regras de indicação (módulo puro, sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://shim-de-teste';
const { avaliarIndicacao, gerarCodigoConvite, codigoValido, hashIdentidade, REGRAS_PADRAO, recompensasAtivas } =
  await import('../api/_indicacao.js');

const LIGADO = { INDICACAO_RECOMPENSAS_ATIVAS: '1' };
const S = 'segredo-de-teste';
function caso(extra = {}) {
  const base = {
    convidante: { hashEmail: hashIdentidade('ana@example.com', S), hashAparelhos: ['dev-a'], emailVerificado: true },
    convidado: { hashEmail: hashIdentidade('bia@example.com', S), hashAparelhos: ['dev-b'], email: 'bia@example.com',
      contaCriadaEm: '2027-01-02T10:00:00Z', emailVerificado: true, pagamentoAprovadoEm: '2027-01-02T11:00:00Z', reembolsado: false },
    clique: { codigo: 'K7M2Q9XA', em: '2027-01-01T10:00:00Z' },
    jaRecompensado: false,
    recompensasDoConvidante: [],
    agora: '2027-01-12T10:00:00Z',
  };
  return structuredClone({ ...base, ...extra, convidante: { ...base.convidante, ...(extra.convidante || {}) },
    convidado: { ...base.convidado, ...(extra.convidado || {}) }, clique: { ...base.clique, ...(extra.clique || {}) } });
}

test('desligado por padrão: nunca recompensa sem a flag', () => {
  assert.equal(recompensasAtivas({}), false);
  assert.deepEqual(avaliarIndicacao(caso(), REGRAS_PADRAO, {}), { recompensar: false, motivo: 'recompensas_desligadas' });
});
test('caso legítimo (assinou, passou a garantia) recompensa', () => {
  assert.deepEqual(avaliarIndicacao(caso(), REGRAS_PADRAO, LIGADO), { recompensar: true, motivo: 'ok' });
});
test('autoindicação por e-mail não recompensa (mesmo com caixa/espaços diferentes)', () => {
  const r = avaliarIndicacao(caso({ convidado: { hashEmail: hashIdentidade('  ANA@example.com ', S) } }), REGRAS_PADRAO, LIGADO);
  assert.equal(r.motivo, 'autoindicacao_email');
});
test('autoindicação pelo mesmo aparelho não recompensa', () => {
  assert.equal(avaliarIndicacao(caso({ convidado: { hashAparelhos: ['dev-x', 'dev-a'] } }), REGRAS_PADRAO, LIGADO).motivo, 'autoindicacao_aparelho');
});
test('conta criada antes do clique (já existia) não recompensa', () => {
  assert.equal(avaliarIndicacao(caso({ convidado: { contaCriadaEm: '2026-12-01T00:00:00Z' } }), REGRAS_PADRAO, LIGADO).motivo, 'conta_anterior_ao_convite');
});
test('e-mail descartável e e-mail não verificado não recompensam', () => {
  assert.equal(avaliarIndicacao(caso({ convidado: { email: 'x@mailinator.com' } }), REGRAS_PADRAO, LIGADO).motivo, 'email_descartavel');
  assert.equal(avaliarIndicacao(caso({ convidado: { emailVerificado: false } }), REGRAS_PADRAO, LIGADO).motivo, 'email_nao_verificado');
});
test('só cadastro (sem assinatura) não recompensa', () => {
  assert.equal(avaliarIndicacao(caso({ convidado: { pagamentoAprovadoEm: null } }), REGRAS_PADRAO, LIGADO).motivo, 'sem_assinatura');
});
test('dentro da garantia de 7 dias ainda não recompensa; reembolso nunca', () => {
  assert.equal(avaliarIndicacao(caso({ agora: '2027-01-05T10:00:00Z' }), REGRAS_PADRAO, LIGADO).motivo, 'aguardando_garantia');
  assert.equal(avaliarIndicacao(caso({ convidado: { reembolsado: true } }), REGRAS_PADRAO, LIGADO).motivo, 'reembolsado');
});
test('repetição: o mesmo convidado não rende duas vezes', () => {
  assert.equal(avaliarIndicacao(caso({ jaRecompensado: true }), REGRAS_PADRAO, LIGADO).motivo, 'ja_recompensado');
});
test('teto por período respeitado (5 em 30 dias) e libera depois', () => {
  const cinco = ['2027-01-01', '2027-01-03', '2027-01-05', '2027-01-07', '2027-01-09'].map((d) => d + 'T00:00:00Z');
  assert.equal(avaliarIndicacao(caso({ recompensasDoConvidante: cinco }), REGRAS_PADRAO, LIGADO).motivo, 'teto_atingido');
  assert.equal(avaliarIndicacao(caso({ recompensasDoConvidante: cinco, agora: '2027-02-15T00:00:00Z' }), REGRAS_PADRAO, LIGADO).recompensar, true);
});
test('código inválido e fora da janela de atribuição não recompensam', () => {
  assert.equal(avaliarIndicacao(caso({ clique: { codigo: 'abc' } }), REGRAS_PADRAO, LIGADO).motivo, 'codigo_invalido');
  assert.equal(avaliarIndicacao(caso({ convidado: { contaCriadaEm: '2027-03-01T00:00:00Z' } }), REGRAS_PADRAO, LIGADO).motivo, 'fora_da_janela');
});
test('código de convite: 8 caracteres válidos, determinístico para os mesmos bytes, únicos em 20 mil', () => {
  assert.equal(gerarCodigoConvite(Buffer.from([0, 0, 0, 0, 0])), '00000000');
  assert.equal(gerarCodigoConvite(Buffer.from([1, 2, 3, 4, 5])), gerarCodigoConvite(Buffer.from([1, 2, 3, 4, 5])));
  const vistos = new Set();
  for (let i = 0; i < 20000; i++) { const c = gerarCodigoConvite(); assert.ok(codigoValido(c), c); vistos.add(c); }
  assert.equal(vistos.size, 20000);
  assert.equal(codigoValido('ILOU1234'), false, 'sem letras ambíguas');
});
