// Integridade do banco de questões do quiz (array QUESTOES em quiz.html).
//   node --test tests/questoes.test.mjs
// Falha se alguma questão ficar sem comentário, sem gabarito válido, com
// alternativas repetidas/vazias, com id duplicado ou citando banca.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(RAIZ, 'quiz.html'), 'utf8');
const m = html.match(/const QUESTOES=(\[.*?\]);/s);
const QUESTOES = m ? JSON.parse(m[1]) : [];

// Comentário curto demais quase sempre só repete o gabarito, sem explicar a
// regra nem por que as outras alternativas erram.
const MIN_COMENTARIO = 90;
// Não inventar banca: nenhuma questão deve atribuir autoria a banca real.
const BANCAS = /\b(CESPE|Cebraspe|FGV|FCC|Vunesp|Cesgranrio|IBFC|Quadrix|AOCP|IDECAN|Consulplan|ESAF|Fundatec|IADES|FUNRIO|Instituto\s+Access)\b/i;
// Ano só aparece como dado do próprio enunciado (ex.: data de um ofício), nunca
// como "(Banca/ano)". Este padrão pega o formato típico de atribuição.
const ATRIBUICAO = /\(\s*[A-Za-zÀ-ú\s/.-]{2,30}[\s/,-]+(19|20)\d{2}\s*\)/;

test('há 151 questões com ids únicos', () => {
  assert.equal(QUESTOES.length, 151);
  const ids = QUESTOES.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length, 'id duplicado');
  for (const id of ids) assert.ok(Number.isInteger(id) && id > 0, 'id inválido: ' + id);
});

test('toda questão tem tema, dificuldade e enunciado', () => {
  for (const q of QUESTOES) {
    assert.ok(q.tema && q.tema.trim(), `#${q.id} sem tema`);
    assert.ok(['facil', 'media', 'dificil', undefined].includes(q.dificuldade), `#${q.id} dificuldade inválida`);
    assert.ok(q.enunciado && q.enunciado.trim().length >= 10, `#${q.id} sem enunciado`);
  }
});

test('toda questão tem 5 alternativas distintas e gabarito A–E', () => {
  for (const q of QUESTOES) {
    assert.ok(Array.isArray(q.alternativas) && q.alternativas.length === 5, `#${q.id} não tem 5 alternativas`);
    const limpas = q.alternativas.map((a) => String(a).trim().toLowerCase());
    assert.ok(limpas.every((a) => a.length > 0), `#${q.id} alternativa vazia`);
    assert.equal(new Set(limpas).size, 5, `#${q.id} alternativas repetidas`);
    assert.match(q.gabarito || '', /^[A-E]$/, `#${q.id} gabarito inválido`);
  }
});

test(`toda questão tem comentário didático (≥ ${MIN_COMENTARIO} caracteres)`, () => {
  const curtas = QUESTOES.filter((q) => !q.comentario || q.comentario.trim().length < MIN_COMENTARIO)
    .map((q) => `#${q.id} (${(q.comentario || '').trim().length})`);
  assert.deepEqual(curtas, [], 'sem comentário ou curto demais: ' + curtas.join(', '));
});

test('nenhuma questão inventa banca ou ano de prova', () => {
  for (const q of QUESTOES) {
    const txt = [q.enunciado, q.comentario, ...q.alternativas].join(' ');
    assert.doesNotMatch(txt, BANCAS, `#${q.id} cita banca`);
    assert.doesNotMatch(txt, ATRIBUICAO, `#${q.id} parece atribuir banca/ano`);
  }
});

// Questões que tinham DUAS alternativas corretas (ou ambíguas) e foram corrigidas
// na auditoria de dez/2026. Se alguém reverter, o teste avisa.
test('correções da auditoria continuam aplicadas (gabarito único)', () => {
  const q = Object.fromEntries(QUESTOES.map((x) => [x.id, x]));
  assert.notEqual(q[16].alternativas[2], 'Ele estudou mais, mas aprendeu menos.', '#16 voltou a ter 2 corretas');
  assert.notEqual(q[23].alternativas[3], 'Trouxe o material para mim.', '#23 voltou a ter 2 corretas');
  assert.notEqual(q[29].alternativas[0], 'É proibido entrada de animais.', '#29 voltou a ter 2 corretas');
  assert.notEqual(q[14].alternativas[1], 'Com certeza ele vem amanhã.', '#14 voltou a ter 2 corretas');
  assert.notEqual(q[24].alternativas[1], 'Quando ele vir, avise-me.', '#24 voltou a ser ambígua');
  assert.notEqual(q[7].alternativas[3], 'Ele tinha me dito ontem a verdade toda.', '#7 voltou a ser ambígua');
  assert.doesNotMatch(q[25].enunciado, /Ele ___ dois anos/, '#25 voltou ao enunciado truncado');
});

test('#151 (Há x A, 1ª questão de aparelho novo): gabarito único e comentário cita a regra', () => {
  const q = QUESTOES.find((x) => x.id === 151);
  assert.ok(q, '#151 existe');
  assert.equal(q.gabarito, 'A');
  assert.equal(q.alternativas[0], 'há / a');
  assert.equal(q.alternativas.filter((a) => a === 'há / a').length, 1, 'só uma alternativa certa');
  assert.match(q.comentario, /tempo que já passou/);
  assert.match(q.comentario, /futuro/);
  assert.ok(q.enunciado.length < 120, 'curta: cabe na 1ª tela do celular');
});
