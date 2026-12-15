// Português em Questões — service worker v2 (2026-12-11)
// Regra de ouro: HTML nunca fica em cache. Publicou versão nova, o app
// instalado busca a página fresca na rede e se atualiza sozinho, sem
// precisar desinstalar/reinstalar. Só ícones e manifest ficam em cache
// para o app abrir rápido e funcionar offline no básico.
const VERSION = '2026-12-15-v3';
const CACHE = 'portugues-em-questoes-' + VERSION;
const PRECACHE = ['/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  // Assume o controle imediatamente, sem esperar fechar o app.
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Limpa todos os caches de versões antigas.
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      // Passa a controlar as abas/app já abertos (dispara controllerchange
      // na página, que recarrega uma única vez com a versão nova).
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function offlinePage() {
  return new Response(
    '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Português em Questões</title></head>' +
    '<body style="font-family:Arial,sans-serif;background:#061a33;color:#fff;' +
    'display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:24px">' +
    '<div><h1 style="color:#ffc400">Sem conexão agora</h1>' +
    '<p>Conecte-se à internet e abra o app de novo para continuar estudando.</p></div>' +
    '</body></html>',
    { headers: { 'Content-Type': 'text/html; charset=UTF-8' } }
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // API e outros domínios: sempre rede, nunca cache.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  const isHTML =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    url.pathname.endsWith('.html') || url.pathname.endsWith('manifest.json') ||
    url.pathname === '/' ||
    !url.pathname.includes('.');

  if (isHTML) {
    // Network-first de verdade: busca sem cache HTTP e NÃO grava o HTML.
    // É isso que faz o app instalado enxergar a versão nova na hora.
    event.respondWith(
      fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
        .catch(() => offlinePage())
    );
    return;
  }

  // Arquivos estáticos (ícones, manifest, imagens): cache com atualização
  // em segundo plano.
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
