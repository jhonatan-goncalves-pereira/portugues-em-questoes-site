// Rótulos de origem/campanha (UTM) seguros para guardar e agregar, e a regra
// que identifica TRÁFEGO DE TESTE do dono: SÓ explícito (dez/2026).
// Campanha com "teste" no nome (ex.: utm_campaign=peq_app_teste) é tráfego REAL.
// Sem dependências: usado por _metricas.js (eventos) e _db.js (cadastro).

// Aceita só [a-z0-9_.<>-], até 40 caracteres, sem '@' nem 6+ dígitos seguidos
// (evita e-mail/telefone). Fora disso vira 'outro'. Vazio vira o padrão.
export function rotulo(valor, padrao = '-') {
  const s = String(valor == null ? '' : valor).trim().toLowerCase();
  if (!s) return padrao;
  if (s.length > 40 || s.includes('@') || /\d{6,}/.test(s) || !/^[a-z0-9_.<>-]+$/.test(s)) return 'outro';
  return s;
}

// Para origem/campanha (UTM): igual a rotulo, mas sem < > (só o detalhe de
// evento usa '<30s'). Evita guardar pedaço de HTML como campanha.
export function rotuloUtm(valor, padrao = '-') {
  const r = rotulo(valor, padrao);
  return /[<>]/.test(r) ? 'outro' : r;
}

// Teste é SÓ explícito: utm_source=teste (exato) ou o aparelho marcado pelo
// app com ?peq_teste=1 (chega aqui como t:1). Antes, qualquer campanha com a
// palavra "teste" virava teste e tirava das métricas um anúncio real
// (utm_campaign=peq_app_teste). Ver docs/metricas.sql (reclassificação).
export function ehOrigemTeste(utmSource) {
  return String(utmSource == null ? '' : utmSource).trim().toLowerCase() === 'teste';
}

// UTM do 1º acesso enviada pelo app no cadastro: { us, uc, src, t }.
// Sem o campo (app antigo em cache) devolve nulos: não inventamos origem.
export function utmDoCorpo(utm) {
  if (!utm || typeof utm !== 'object') return { utmOrigem: null, utmCampanha: null, teste: false };
  const utmOrigem = rotuloUtm(utm.src || utm.us, 'direto');
  const utmCampanha = rotuloUtm(utm.uc, '-');
  const teste = utm.t === 1 || utm.t === true || ehOrigemTeste(utm.us);
  return { utmOrigem, utmCampanha, teste };
}
