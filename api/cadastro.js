// POST /api/cadastro  { nome, email, origem?, xp?, acertos?, respondidas?, streak? }
// Faz upsert do usuário e devolve plano + progresso salvos no servidor.
// Os campos de progresso são opcionais: servem para não perder o XP das
// 2 questões grátis feitas antes do cadastro (vale sempre o maior valor).
import { utmDoCorpo } from './_utm.js';
import {
  sql,
  garantirTabelas,
  normalizarEmail,
  emailValido,
  lerCorpo,
  responderJson,
  usuarioPublico,
  sincronizarPlanoComAssinatura,
  validarOrigem,
} from './_db.js';

function inteiroNaoNegativo(valor) {
  const n = Math.floor(Number(valor));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return responderJson(res, 405, { ok: false, erro: 'Use POST.' });
  }

  const corpo = lerCorpo(req);
  const nome = String(corpo.nome || '').trim().slice(0, 120);
  const email = normalizarEmail(corpo.email);

  if (!nome || !emailValido(email)) {
    return responderJson(res, 400, {
      ok: false,
      erro: 'Informe nome e um e-mail válido.',
    });
  }

  try {
    await garantirTabelas();

    const xp = inteiroNaoNegativo(corpo.xp);
    const acertos = inteiroNaoNegativo(corpo.acertos);
    const respondidas = inteiroNaoNegativo(corpo.respondidas);
    const streak = inteiroNaoNegativo(corpo.streak);
    const origem = validarOrigem(corpo.origem);
    const { utmOrigem, utmCampanha, teste } = utmDoCorpo(corpo.utm);

    await sql`
      INSERT INTO usuarios (nome, email, xp, acertos, respondidas, streak, ultimo_dia, origem, utm_origem, utm_campanha, teste)
      VALUES (${nome}, ${email}, ${xp}, ${acertos}, ${respondidas}, ${streak}, CURRENT_DATE, ${origem}, ${utmOrigem}, ${utmCampanha}, ${teste})
      ON CONFLICT (email) DO UPDATE SET
        nome = EXCLUDED.nome,
        origem = COALESCE(usuarios.origem, EXCLUDED.origem),
        utm_origem = COALESCE(usuarios.utm_origem, EXCLUDED.utm_origem),
        utm_campanha = COALESCE(usuarios.utm_campanha, EXCLUDED.utm_campanha),
        teste = usuarios.teste OR EXCLUDED.teste,
        xp = GREATEST(usuarios.xp, EXCLUDED.xp),
        acertos = GREATEST(usuarios.acertos, EXCLUDED.acertos),
        respondidas = GREATEST(usuarios.respondidas, EXCLUDED.respondidas),
        streak = GREATEST(usuarios.streak, EXCLUDED.streak),
        ultimo_dia = CURRENT_DATE`;

    // Quem já assinou na Kiwify com este e-mail entra premium direto.
    await sincronizarPlanoComAssinatura(email);

    const linhas = await sql`
      SELECT nome, email, plano, xp, acertos, respondidas, streak, ultimo_dia
      FROM usuarios WHERE email = ${email}`;
    const usuario = usuarioPublico(linhas[0]);

    return responderJson(res, 200, {
      ok: true,
      usuario,
      plano: usuario.plano,
      progresso: {
        xp: usuario.xp,
        acertos: usuario.acertos,
        respondidas: usuario.respondidas,
        streak: usuario.streak,
      },
    });
  } catch (erro) {
    console.error('Erro em /api/cadastro:', erro.message);
    return responderJson(res, 500, {
      ok: false,
      erro: 'Não foi possível salvar o cadastro agora.',
    });
  }
}
