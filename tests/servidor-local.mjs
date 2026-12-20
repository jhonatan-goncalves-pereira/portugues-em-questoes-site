// Servidor local para E2E ponta a ponta: arquivos do repo + rotas /api REAIS
// (api/*.js) contra o Postgres LOCAL do shim. Nunca aponta para produção.
// Uso (com --import ./tests/registrar-loader.mjs e TEST_DATABASE_URL):
//   const { BASE, fechar } = await subirServidor(['cadastro', 'progresso', 'evento', 'metricas']);
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

export async function subirServidor(rotas) {
  const ROTAS = {};
  for (const r of rotas) ROTAS['/api/' + r] = (await import(`../api/${r}.js`)).default;
  const servidor = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const h = ROTAS[u.pathname];
    if (h) {
      let txt = ''; for await (const c of req) txt += c;
      try { req.body = txt ? JSON.parse(txt) : undefined; } catch { req.body = txt; }
      return h(req, res);
    }
    if (u.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end('{"ok":false}'); }
    try {
      const arq = join(RAIZ, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
      if (!arq.startsWith(RAIZ)) throw new Error('fora');
      const corpo = await readFile(arq);
      res.setHeader('Content-Type', TIPOS[extname(arq)] || 'application/octet-stream');
      res.end(corpo);
    } catch { res.statusCode = 404; res.end('nao achei'); }
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  return { BASE: 'http://127.0.0.1:' + servidor.address().port, fechar: () => new Promise((ok) => servidor.close(ok)) };
}
