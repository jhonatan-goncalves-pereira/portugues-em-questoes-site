// Valida a biblioteca de skills (.claude/skills/<nome>/SKILL.md) e o índice.
//   node --test tests/skills.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(RAIZ, '.claude', 'skills');
const INDICE = join(RAIZ, 'docs', 'skills.md');
const SECOES = ['## Quando usar', '## Passos', '## Limites', '## Como testar'];
const nomes = readdirSync(DIR).filter((n) => statSync(join(DIR, n)).isDirectory());

function frontmatter(txt) {
  const m = txt.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  return Object.fromEntries(m[1].split('\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
}
function linksQuebrados(arquivo) {
  const txt = readFileSync(arquivo, 'utf8');
  return [...txt.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)].map((m) => m[1])
    .filter((h) => !/^[a-z]+:/i.test(h))
    .filter((h) => !existsSync(resolve(dirname(arquivo), h)));
}

test('há skills e cada pasta tem SKILL.md', () => {
  assert.ok(nomes.length >= 10, 'poucas skills: ' + nomes.length);
  for (const n of nomes) assert.ok(existsSync(join(DIR, n, 'SKILL.md')), n);
});

for (const n of nomes) {
  test(`skill ${n}: frontmatter, seções, limites e links`, () => {
    const arq = join(DIR, n, 'SKILL.md');
    const txt = readFileSync(arq, 'utf8');
    const fm = frontmatter(txt);
    assert.ok(fm, 'sem frontmatter');
    assert.equal(fm.name, n, 'name deve ser igual à pasta');
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm.name.length <= 64);
    assert.ok(fm.description && fm.description.length >= 40 && fm.description.length <= 1024, 'description');
    assert.match(fm.description, /Use /, 'description deve dizer quando usar');
    for (const s of SECOES) assert.ok(txt.includes(s), 'falta ' + s);
    assert.match(txt, /webhook/i, 'limites devem proteger webhook/login/checkout');
    assert.ok(txt.split('\n').length <= 80, 'skill longa demais: ' + txt.split('\n').length + ' linhas');
    assert.deepEqual(linksQuebrados(arq), []);
    // nada de dados reais nem de outros projetos
    assert.ok(!/@(gmail|hotmail|outlook)\.|encontrando o ouro/i.test(txt));
  });
}

test('índice docs/skills.md lista todas as skills e os links funcionam', () => {
  const txt = readFileSync(INDICE, 'utf8');
  for (const n of nomes) assert.ok(txt.includes(`(../.claude/skills/${n}/SKILL.md)`), 'fora do índice: ' + n);
  assert.deepEqual(linksQuebrados(INDICE), []);
  assert.match(txt, /Comece pelo departamento/);
});

test('doc da isca por palavra-chave: links ok e deixa claro que nada está automatizado', () => {
  const arq = join(RAIZ, 'docs', 'isca-palavra-chave.md');
  const txt = readFileSync(arq, 'utf8');
  assert.deepEqual(linksQuebrados(arq), []);
  assert.match(txt, /NÃO ativo/);
  assert.match(txt, /aprovação explícita do dono/);
});
