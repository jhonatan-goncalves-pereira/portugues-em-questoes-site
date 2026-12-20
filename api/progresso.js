// POST /api/progresso  { email, xp, acertos, respondidas, streak }
// Atualiza o progresso do aluno (vale sempre o maior valor, para nunca
// regredir XP ao trocar de aparelho) e devolve estado + plano atuais.
// É também por aqui que o app descobre que a assinatura virou premium.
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
  const email = normalizarEmail(corpo.email);

  if (!emailValido(email)) {
    return responderJson(res, 400, {
      ok: false,
      erro: 'Informe um e-mail válido.',
    });
  }

  try {
    await garantirTabelas();

    const xp = inteiroNaoNegativo(corpo.xp);
    const acertos = inteiroNaoNegativo(corpo.acertos);
    const respondidas = inteiroNaoNegativo(corpo.respondidas);
    const streak = inteiroNaoNegativo(corpo.streak);
    const { utmOrigem, utmCampanha, teste } = utmDoCorpo(corpo.utm);

    await sql`
      INSERT INTO usuarios (nome, email, xp, acertos, respondidas, streak, ultimo_dia, origem, utm_origem, utm_campanha, teste)
      VALUES ('', ${email}, ${xp}, ${acertos}, ${respondidas}, ${streak}, CURRENT_DATE, 'quiz', ${utmOrigem}, ${utmCampanha}, ${teste})
      ON CONFLICT (email) DO UPDATE SET
        origem = COALESCE(usuarios.origem, EXCLUDED.origem),
        -- conta que já existe: a UTM fica a do cadastro (sincronizar não reatribui)
        teste = usuarios.teste OR EXCLUDED.teste,
        xp = GREATEST(usuarios.xp, EXCLUDED.xp),
        acertos = GREATEST(usuarios.acertos, EXCLUDED.acertos),
        respondidas = GREATEST(usuarios.respondidas, EXCLUDED.respondidas),
        streak = GREATEST(usuarios.streak, EXCLUDED.streak),
        ultimo_dia = CURRENT_DATE`;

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
    console.error('Erro em /api/progresso:', erro.message);
    return responderJson(res, 500, {
      ok: false,
      erro: 'Não foi possível salvar o progresso agora.',
    });
  }
}
