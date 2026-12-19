// POST /api/evento  { eventos: [{ e, o: {us, uc, src}, p, x }] }
// Recebe eventos anônimos do app e só incrementa contadores agregados.
// Falha aqui nunca afeta o app (o cliente envia em segundo plano).
import { lerCorpo, responderJson } from './_db.js';
import { normalizarEvento, registrarEventos } from './_metricas.js';

const MAX_POR_ENVIO = 20;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return responderJson(res, 405, { ok: false, erro: 'Use POST.' });
  }
  const corpo = lerCorpo(req);
  const brutos = Array.isArray(corpo.eventos) ? corpo.eventos.slice(0, MAX_POR_ENVIO) : [];
  const validos = brutos.map(normalizarEvento).filter(Boolean);
  if (!validos.length) return responderJson(res, 200, { ok: true, n: 0 });
  try {
    const n = await registrarEventos(validos);
    return responderJson(res, 200, { ok: true, n });
  } catch (erro) {
    console.error('Erro em /api/evento:', erro.message);
    return responderJson(res, 500, { ok: false });
  }
}
