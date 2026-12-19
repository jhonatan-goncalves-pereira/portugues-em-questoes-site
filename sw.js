// Português em Questões — service worker v4 (2026-12-19)
//
// Regras de segurança (assinante nunca preso em versão velha):
// 1. HTML e manifest: SEMPRE rede primeiro, sem cache HTTP. Com internet,
//    o app recebe a versão publicada na hora.
// 2. Só SEM rede: abre a última cópia do app (quiz.html) que funcionou, ou
//    uma tela offline. Essa cópia é só reserva; nunca é servida com rede.
// 3. /api/* (login, cadastro, progresso, premium, webhook): o SW nem toca.
//    Nenhuma resposta de API é guardada.
// 4. Cache-first só para ícones/splash/screenshots (imagens estáticas cujo
//    nome muda quando o conteúdo muda).
// 5. Versão nova do SW assume na hora (skipWaiting + clients.claim) e apaga
//    os caches antigos. A página recarrega uma única vez.
//
// Reverter: publique um sw.js que só faz skipWaiting, apaga os caches e
// chama self.registration.unregister() (ver PR "PWA premium").
const VERSION = '2026-12-19-v4';
const CACHE_ESTATICO = 'peq-estatico-' + VERSION;
const CACHE_SHELL = 'peq-shell-' + VERSION;
const SHELL_URL = '/quiz.html';
const PRECACHE = [
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-192.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon-180.png',
  '/icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const estatico = await caches.open(CACHE_ESTATICO);
      await estatico.addAll(PRECACHE).catch(() => {});
      // Guarda o app para abrir sem internet. Busca direto da rede.
      try {
        const res = await fetch(SHELL_URL, { cache: 'no-store', credentials: 'same-origin' });
        if (respostaHtmlValida(res)) await (await caches.open(CACHE_SHELL)).put(SHELL_URL, res);
      } catch (e) {}
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE_ESTATICO && k !== CACHE_SHELL).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function respostaHtmlValida(res) {
  return (
    res &&
    res.ok &&
    res.status === 200 &&
    res.type === 'basic' &&
    !res.redirected &&
    (res.headers.get('content-type') || '').includes('text/html')
  );
}

function offlinePage() {
  return new Response(
    '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
      '<meta name="theme-color" content="#061a33"><title>Sem conexão · Português em Questões</title>' +
      '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
      'font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#061a33;color:#fff;' +
      'text-align:center;padding:24px}main{max-width:360px}img{width:96px;height:96px;margin-bottom:16px}' +
      'h1{color:#ffc400;font-size:24px;margin:0 0 8px}p{color:#b9cee6;line-height:1.5;margin:0 0 20px}' +
      'button,a{display:block;width:100%;min-height:52px;border-radius:16px;border:0;font:inherit;font-weight:800;' +
      'font-size:17px;margin-top:10px;text-decoration:none;line-height:52px}button{background:#ffc400;color:#061a33}' +
      'a{background:rgba(255,255,255,.1);color:#fff}</style></head><body><main>' +
      '<img src="/icons/icon-192.png" alt="">' +
      '<h1 id="offline-titulo">Sem conexão agora</h1>' +
      '<p>Seu progresso continua salvo neste aparelho. Quando a internet voltar, é só tentar de novo.</p>' +
      '<button onclick="location.reload()">Tentar de novo</button>' +
      '<a href="/quiz.html">Abrir o app de questões</a>' +
      '</main><script>addEventListener("online",function(){location.reload()})</script></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=UTF-8', 'Cache-Control': 'no-store' } }
  );
}

async function redePrimeiroHtml(event) {
  const req = event.request;
  const url = new URL(req.url);
  try {
    const res = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin' });
    // Atualiza a cópia offline do app só com respostas boas do próprio quiz.
    if (url.pathname === SHELL_URL && respostaHtmlValida(res)) {
      const copia = res.clone();
      event.waitUntil(caches.open(CACHE_SHELL).then((c) => c.put(SHELL_URL, copia)).catch(() => {}));
    }
    return res;
  } catch (e) {
    // Sem rede: o app (qualquer query, ex. ?acesso=1) abre pela cópia salva.
    if (url.pathname === SHELL_URL || url.pathname === '/') {
      const salvo = await caches.match(SHELL_URL, { cacheName: CACHE_SHELL });
      if (salvo) return salvo;
    }
    return offlinePage();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // API e outros domínios: sempre rede, sem cache, sem interceptar.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  const ehHtml =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    url.pathname.endsWith('.html') ||
    url.pathname === '/' ||
    !url.pathname.includes('.');

  if (ehHtml) {
    event.respondWith(redePrimeiroHtml(event));
    return;
  }

  if (url.pathname.endsWith('manifest.json') || url.pathname === '/sw.js') {
    event.respondWith(fetch(req.url, { cache: 'no-store' }).catch(() => caches.match(req)));
    return;
  }

  // Imagens estáticas do app: cache primeiro (troca de versão limpa o cache).
  if (/^\/(icons|splash|screenshots)\//.test(url.pathname) || /^\/icon-\d+\.png$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_ESTATICO).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })
    );
  }
  // Demais arquivos: rede normal, sem passar pelo SW.
});
