import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

// Historial de pasos de cada caso (etapa de contacto, estado, envío a la
// aseguradora) con su fecha: con esto el panel de métricas mide cuánto tarda
// cada etapa y dónde se traban los casos. Se empieza a registrar desde que
// existe la tabla; lo anterior se estima con las fechas que ya tiene el caso.
let asegurada = false;
export async function asegurarTablaEventos() {
  if (asegurada) return;
  await getDb().execute(sql`
    CREATE TABLE IF NOT EXISTS evento_caso (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      siniestro_id uuid NOT NULL,
      tipo text NOT NULL,
      operador text,
      fecha timestamptz NOT NULL DEFAULT now()
    )
  `);
  await getDb().execute(sql`CREATE INDEX IF NOT EXISTS evento_caso_fecha ON evento_caso (fecha)`);
  asegurada = true;
}

// tipo: "etapa:<etapa_contacto>" | "estado:<estado>" | "enviado_aseguradora" | "pedido_faltantes"
// Nunca corta la operación que lo llama: es solo para medir.
export async function registrarEvento(siniestroId: string, tipo: string, operador: string | null) {
  try {
    await asegurarTablaEventos();
    await getDb().execute(sql`INSERT INTO evento_caso (siniestro_id, tipo, operador) VALUES (${siniestroId}, ${tipo}, ${operador})`);
  } catch { /* sin métrica, pero el caso sigue */ }
}
