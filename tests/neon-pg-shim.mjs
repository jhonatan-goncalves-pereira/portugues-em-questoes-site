// Substitui @neondatabase/serverless nos testes: mesma interface de
// tagged template (sql`... ${v}`), mas executa num Postgres LOCAL de
// teste (TEST_DATABASE_URL). Nunca aponte para o banco de produção.
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });

export function neon() {
  return async function sql(strings, ...valores) {
    let texto = strings[0];
    for (let i = 0; i < valores.length; i++) texto += '$' + (i + 1) + strings[i + 1];
    const r = await pool.query(texto, valores);
    return r.rows;
  };
}

export async function fecharPool() {
  await pool.end();
}

export async function consultar(texto, valores = []) {
  return (await pool.query(texto, valores)).rows;
}
