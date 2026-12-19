// Hook de resolução: troca o driver Neon pelo shim de Postgres local.
export async function resolve(especificador, contexto, proximo) {
  if (especificador === '@neondatabase/serverless') {
    return { url: new URL('./neon-pg-shim.mjs', import.meta.url).href, shortCircuit: true };
  }
  return proximo(especificador, contexto);
}
