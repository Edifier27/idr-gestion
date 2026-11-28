import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, dbConfigurada } from "@/lib/db";
import { siniestros, bitacora } from "@/lib/db/schema";
import { plazoInforme } from "@/lib/etapa-contacto";
import { asegurarEstadoInformeFinal } from "@/lib/db/asegurar-informe-final-estado";
import { asegurarColumnasComunicacion } from "@/lib/db/asegurar-comunicacion";
import { ParaHoy, type FilaHoy } from "@/components/para-hoy";

export const metadata: Metadata = { title: "Para hoy · IDR Gestión" };
export const dynamic = "force-dynamic";

// "Para hoy": lo que necesita una acción del administrador ya, en una sola
// pantalla y con el botón para resolverlo en cada fila.
export default async function ParaHoyPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.rol !== "admin") redirect("/panel");
  if (!dbConfigurada()) return <main className="p-8 text-sm text-slate">Sin base de datos configurada.</main>;

  const db = getDb();
  await asegurarEstadoInformeFinal();
  await asegurarColumnasComunicacion();
  const casos = await db.select().from(siniestros).where(sql`${siniestros.estado} <> 'cerrado'`).orderBy(desc(siniestros.creadoEn));
  const ia = new Map(((await db.execute(sql`SELECT id, informe_final_estado AS estado, informe_final_resumen->>'veredicto' AS veredicto FROM siniestros WHERE informe_final_estado IS NOT NULL`)).rows as { id: string; estado: string; veredicto: string | null }[]).map(r => [r.id, r]));
  const ayuda = await db.select({ siniestroId: bitacora.siniestroId, nota: bitacora.nota }).from(bitacora)
    .where(and(eq(bitacora.tipo, "pedido_ayuda"), eq(bitacora.leida, false))).orderBy(desc(bitacora.fecha));

  const fila = (s: (typeof casos)[number], detalle: string): FilaHoy => ({
    id: s.id, nro: s.nroSiniestro ?? s.numeroGestion, asegurado: s.asegurado ?? s.denunciante, operador: s.operador,
    tipo: s.tipo, detalle, veredicto: ia.get(s.id)?.veredicto ?? null,
  });
  const generando = (id: string) => ia.get(id)?.estado === "generando";
  const yaElevado = (e: string) => ["elevado", "facturado", "cerrado"].includes(e);

  const urgentes: FilaHoy[] = [];
  for (const s of casos) {
    if (s.derivadoAdmin) urgentes.push(fila(s, `Derivado por el operador${s.motivoContacto ? `: ${s.motivoContacto}` : ""}`));
    else if (s.etapaContacto === "contacto_fallido") urgentes.push(fila(s, `Sin contactar${s.motivoContacto ? `: ${s.motivoContacto}` : ""}`));
  }
  const casoDe = new Map(casos.map(s => [s.id, s]));
  for (const p of ayuda) {
    const s = casoDe.get(p.siniestroId);
    if (s && !urgentes.some(u => u.id === s.id)) urgentes.push(fila(s, `Pide ayuda: ${p.nota.slice(0, 120)}`));
  }
  const vencidos = casos
    .filter(s => !yaElevado(s.estado) && s.etapaContacto !== "informe_enviado")
    .map(s => ({ s, p: plazoInforme(s.etapaContacto, s.fechaEntrevista) }))
    .filter(x => x.p === "vencido" || x.p === "atencion")
    .map(x => fila(x.s, x.p === "vencido" ? "Pasaron más de 48 h de la entrevista sin informe" : "Se cumplen las 48 h de la entrevista"));
  const paraGenerar = casos
    .filter(s => s.etapaContacto === "informe_enviado" && !s.informeFinal?.trim() && !generando(s.id) && !yaElevado(s.estado))
    .map(s => fila(s, "El operador terminó su parte: falta el informe de investigación"));
  const paraEnviar = casos
    .filter(s => s.informeFinal?.trim() && !generando(s.id) && !yaElevado(s.estado))
    .map(s => fila(s, "Informe listo: revisalo y mandalo a la aseguradora"));
  const enCurso = casos.filter(s => generando(s.id)).map(s => fila(s, "La IA está generando el informe"));

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Para hoy</h1>
        <p className="text-sm text-slate">Lo que necesita tu acción, con el botón para resolverlo en cada fila.</p>
      </header>
      <ParaHoy urgentes={urgentes} vencidos={vencidos} paraGenerar={paraGenerar} paraEnviar={paraEnviar} enCurso={enCurso} />
    </main>
  );
}
