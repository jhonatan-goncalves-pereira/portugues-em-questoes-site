// POST /api/google-login  { credential, xp?, acertos?, respondidas?, streak? }
//
// Recebe o ID token (JWT) emitido pelo Google Identity Services no
// navegador, verifica o token no endpoint oficial do Google e faz
// upsert do usuário no Neon, devolvendo plano + progresso salvos —
// mesmo formato de /api/cadastro.
//
// Segurança:
// - O token NUNCA é aceito sem passar pela verificação do Google
//   (tokeninfo valida assinatura e expiração).
// - Se a variável de ambiente GOOGLE_CLIENT_ID estiver definida na
//   Vercel, o campo `aud` do token precisa ser exatamente esse Client
//   ID (recomendado: defina a variável com o mesmo valor da constante
//   GOOGLE_CLIENT_ID no topo do script do quiz.html).
// - Só aceita e-mail verificado pelo Google (email_verified).
// - Nenhum token, segredo ou connection string é devolvido na resposta.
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
  const credential = String(corpo.credential || '').trim();

  if (!credential || credential.length > 8192) {
    return responderJson(res, 400, {
      ok: false,
      erro: 'Token do Google ausente. Tente entrar de novo.',
    });
  }

  // 1) Verifica o ID token direto com o Google.
  let dados;
  try {
    const resposta = await fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' +
        encodeURIComponent(credential)
    );
    if (!resposta.ok) {
      return responderJson(res, 401, {
        ok: false,
        erro: 'Não foi possível confirmar sua conta Google. Tente de novo.',
      });
    }
    dados = await resposta.json();
  } catch (erro) {
    console.error('Erro ao verificar token do Google:', erro.message);
    return responderJson(res, 502, {
      ok: false,
      erro: 'O Google não respondeu agora. Tente de novo em instantes.',
    });
  }

  // 2) Valida emissor, audiência, expiração e e-mail verificado.
  const emissoresValidos = ['accounts.google.com', 'https://accounts.google.com'];
  if (!emissoresValidos.includes(dados.iss)) {
    return responderJson(res, 401, {
      ok: false,
      erro: 'Token do Google inválido. Tente entrar de novo.',
    });
  }

  const clientIdEsperado = process.env.GOOGLE_CLIENT_ID;
  if (clientIdEsperado && dados.aud !== clientIdEsperado) {
    return responderJson(res, 401, {
      ok: false,
      erro: 'Token do Google inválido para este app. Tente entrar de novo.',
    });
  }

  const expiraEm = Number(dados.exp);
  if (!Number.isFinite(expiraEm) || expiraEm * 1000 <= Date.now()) {
    return responderJson(res, 401, {
      ok: false,
      erro: 'Sua sessão do Google expirou. Toque em Continuar com Google de novo.',
    });
  }

  const emailVerificado =
    dados.email_verified === true || dados.email_verified === 'true';
  const email = normalizarEmail(dados.email);
  if (!emailVerificado || !emailValido(email)) {
    return responderJson(res, 401, {
      ok: false,
      erro: 'Sua conta Google não tem um e-mail verificado. Use o cadastro por e-mail aqui embaixo.',
    });
  }

  const nome =
    String(dados.name || dados.given_name || '').trim().slice(0, 120) ||
    email.split('@')[0];
  const foto = String(dados.picture || '').trim().slice(0, 500);

  try {
    await garantirTabelas();

    // Progresso local opcional: não perde o XP das 2 questões grátis
    // feitas antes do login (vale sempre o maior valor, como no cadastro).
    const xp = inteiroNaoNegativo(corpo.xp);
    const acertos = inteiroNaoNegativo(corpo.acertos);
    const respondidas = inteiroNaoNegativo(corpo.respondidas);
    const streak = inteiroNaoNegativo(corpo.streak);
    const { utmOrigem, utmCampanha, teste } = utmDoCorpo(corpo.utm);

    await sql`
      INSERT INTO usuarios (nome, email, xp, acertos, respondidas, streak, ultimo_dia, origem, utm_origem, utm_campanha, teste)
      VALUES (${nome}, ${email}, ${xp}, ${acertos}, ${respondidas}, ${streak}, CURRENT_DATE, 'google', ${utmOrigem}, ${utmCampanha}, ${teste})
      ON CONFLICT (email) DO UPDATE SET
        nome = CASE WHEN EXCLUDED.nome <> '' THEN EXCLUDED.nome ELSE usuarios.nome END,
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
    const usuario = { ...usuarioPublico(linhas[0]), foto };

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
    console.error('Erro em /api/google-login:', erro.message);
    return responderJson(res, 500, {
      ok: false,
      erro: 'Não foi possível salvar seu login agora. Tente de novo.',
    });
  }
}
