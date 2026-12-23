// Métricas de uso ANÔNIMAS e AGREGADAS (contagem por dia/evento/origem).
// Não guarda nome, e-mail, id de usuário, IP nem user-agent: só contadores.
// Tabela própria, criada à parte (não mexe em usuarios/assinaturas nem no
// garantirTabelas usado pelo webhook). Reverter: DROP TABLE eventos_diarios.
import { sql } from './_db.js';
import { rotulo, rotuloUtm, ehOrigemTeste } from './_utm.js';
export { rotulo };

// Eventos aceitos (lista fechada). Módulo genérico: outro app pode reusar
// trocando só esta lista.
export const EVENTOS = [
  'app_aberto', 'primeira_questao', 'cadastro', 'cadastro_pedido', 'paywall_visto',
  'checkout_clicado', 'acesso_ativado', 'meta_batida', 'retorno_d1', 'retorno_d7',
  'app_instalado', 'revisao_erros', 'convite_compartilhado', 'convite_recebido',
  'resultado_compartilhado', 'gargalo_treino',
  // Medição por questão e por sessão (dez/2026). detalhe:
  //   questao_respondida → a_<tema> (acerto) | e_<tema> (erro), tema em slug
  //   sessao_iniciada / sessao_completa → modo: quiz|trilha|revisao|dia|duelo|missao_crase|rapido
  'questao_respondida', 'sessao_iniciada', 'sessao_completa',
  // Oferta honesta (sem bloqueio) mostrada a quem não assina. detalhe = ponto
  // (ex.: revisao_fim). 1x por dia por aparelho.
  'oferta_vista',
  // Oferta do e-book (Plano Essencial) depois da 5ª questão. 1x/dia/aparelho.
  // CTR = oferta_ebook_clique ÷ oferta_ebook_vista (ambos por aparelho-dia).
  'oferta_ebook_vista', 'oferta_ebook_clique',
  // Coorte "viu a oferta do e-book" (para medir canibalização do Gabarite):
  // mesmos pontos do paywall/checkout/ativação, contados só em aparelhos que
  // já viram o card. Comparar com o total dá "com e-book" x "sem e-book".
  'paywall_apos_ebook', 'checkout_apos_ebook', 'ativacao_apos_ebook',
  // 1ª questão NA TELA e tocável (antes de responder), aparelho sem resposta, 1x por sessão (aba ou 30 min). detalhe = tempo
  // desde a abertura (<1s, 1-3s, 3-5s, >5s). Fecha o buraco abriu → respondeu.
  'primeira_questao_vista',
  // Card "Missão de hoje" (só assinante): 1x/dia/aparelho. detalhe = tema.
  // Início/fim vêm em sessao_iniciada/sessao_completa com detalhe missao_crase.
  'missao_vista',
  // "Qual banca você estuda?": 1x por aparelho. detalhe = cebraspe|fgv|fcc|outra.
  'banca_escolhida',
  // Cadastro opcional depois da 3ª (anúncio): detalhe = salvar|pular. 1x/dia/aparelho.
  'cadastro_escolha',
];
export const PLATAFORMAS = ['app', 'android', 'ios', 'inapp', 'desktop', 'outro'];

let tabelaPronta = null;
export function garantirTabelaEventos(forcar = false) {
  if (forcar) tabelaPronta = null;
  if (!tabelaPronta) {
    tabelaPronta = sql`
      CREATE TABLE IF NOT EXISTS eventos_diarios (
        dia DATE NOT NULL,
        evento TEXT NOT NULL,
        origem TEXT NOT NULL DEFAULT 'direto',
        campanha TEXT NOT NULL DEFAULT '-',
        plataforma TEXT NOT NULL DEFAULT 'outro',
        detalhe TEXT NOT NULL DEFAULT '-',
        contagem INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (dia, evento, origem, campanha, plataforma, detalhe)
      )`.catch((e) => { tabelaPronta = null; throw e; });
  }
  return tabelaPronta;
}

// Rótulo curto e seguro: minúsculas, [a-z0-9_.-], até 40 caracteres.
// Qualquer coisa com cara de dado pessoal (@, sequência longa de dígitos)
// ou fora do padrão vira 'outro'.

export function normalizarEvento(bruto) {
  if (!bruto || typeof bruto !== 'object') return null;
  const evento = String(bruto.e || '');
  if (!EVENTOS.includes(evento)) return null;
  const o = bruto.o && typeof bruto.o === 'object' ? bruto.o : {};
  const plataforma = PLATAFORMAS.includes(bruto.p) ? bruto.p : 'outro';
  // Tráfego de teste do dono (aparelho marcado t:1 por ?peq_teste=1, ou
  // utm_source=teste) fica na origem 'teste', fora das métricas reais.
  // Campanha com "teste" no nome é tráfego real.
  const teste = bruto.t === 1 || ehOrigemTeste(o.us);
  return {
    evento,
    origem: teste ? 'teste' : rotuloUtm(o.src || o.us, 'direto'),
    campanha: rotuloUtm(o.uc, '-'),
    plataforma,
    detalhe: rotulo(bruto.x, '-'),
  };
}

export async function registrarEventos(lista) {
  try {
    return await inserir(lista);
  } catch (e) {
    // Tabela sumiu com a instância ainda viva (ex.: DROP manual): recria 1x.
    if (e && e.code === '42P01') { tabelaPronta = null; return inserir(lista); }
    throw e;
  }
}

async function inserir(lista) {
  await garantirTabelaEventos();
  let n = 0;
  for (const ev of lista) {
    await sql`
      INSERT INTO eventos_diarios (dia, evento, origem, campanha, plataforma, detalhe, contagem)
      VALUES ((now() AT TIME ZONE 'America/Sao_Paulo')::date, ${ev.evento}, ${ev.origem},
              ${ev.campanha}, ${ev.plataforma}, ${ev.detalhe}, 1)
      ON CONFLICT (dia, evento, origem, campanha, plataforma, detalhe)
      DO UPDATE SET contagem = eventos_diarios.contagem + 1`;
    n++;
  }
  return n;
}
