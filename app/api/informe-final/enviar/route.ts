import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { getDb, dbConfigurada } from "@/lib/db";
import { siniestros, mailEnviado, bitacora } from "@/lib/db/schema";
import { sesionRequerida, puedeVerCaso, puedeVerInformeFinal, conexionGmailDeSesion } from "@/lib/acceso";
import { enviarMail } from "@/lib/gmail";
import { construirExpedientePDF } from "@/lib/expediente";
import { asegurarTablasGmail } from "@/lib/db/asegurar-gmail";
import { asegurarEstadoInformeFinal } from "@/lib/db/asegurar-informe-final-estado";
import { registrarEvento } from "@/lib/eventos-caso";
import { calcularFacturacion, formatARS } from "@/lib/facturacion";
import { ETIQUETA_RESULTADO, cuerpoPlantilla, plantillaDeResultado } from "@/lib/plantillas-aseguradora";

export const runtime = "nodejs";
export const maxDuration = 120;

const RESULTADOS = Object.keys(ETIQUETA_RESULTADO);
const ETIQUETA = ETIQUETA_RESULTADO;

async function caso(siniestroId: string) {
  const session = await sesionRequerida();
  if (!session || !puedeVerInformeFinal(session)) return { error: NextResponse.json({ error: "No autorizado." }, { status: 403 }) };
  if (!dbConfigurada()) return { error: NextResponse.json({ error: "DATABASE_URL no configurada." }, { status: 501 }) };
  const [s] = await getDb().select().from(siniestros).where(eq(siniestros.id, siniestroId));
  if (!s) return { error: NextResponse.json({ error: "No existe el caso." }, { status: 404 }) };
  if (!puedeVerCaso(session, s.operador)) return { error: NextResponse.json({ error: "No autorizado." }, { status: 403 }) };
  return { session, s };
}

// GET /api/informe-final/enviar?id=… -> el mail ya armado para revisar:
// destinatario (el último que se usó para esa aseguradora), asunto, cuerpo y
// la resolución propuesta.
export async function GET(req: NextRequest) {
  const a = await caso(req.nextUrl.searchParams.get("id") ?? "");
  if ("error" in a) return a.error;
  const s = a.s;
  const db = getDb();
  await asegurarTablasGmail();
  await asegurarEstadoInformeFinal();
  const previo = s.compania
    ? (await db.select({ para: mailEnviado.para }).from(mailEnviado).innerJoin(siniestros, eq(siniestros.id, mailEnviado.siniestroId))
        .where(eq(siniestros.compania, s.compania)).orderBy(desc(mailEnviado.creadoEn)).limit(1))[0]?.para ?? ""
    : "";
  const r = (await db.execute(sql`SELECT informe_final_resolucion AS resolucion, informe_final_resumen->>'sugerencia' AS sugerencia, informe_final_resumen->'faltan' AS faltan FROM siniestros WHERE id = ${s.id}`)).rows[0] as { resolucion: string | null; sugerencia: string | null; faltan: string[] | null } | undefined;
  const porSugerencia: Record<string, string> = { continuidad: "sin_fraude", rechazo: "con_fraude", ampliar: "posible_fraude" };
  const resultado = s.resultado !== "pendiente" ? s.resultado : r?.resolucion ?? porSugerencia[r?.sugerencia ?? ""] ?? "sin_fraude";
  const nombre = s.asegurado ?? s.denunciante ?? "";
  const asunto = `Stro ${s.nroSiniestro ?? s.numeroGestion ?? ""} — ${nombre} — Informe de investigación`.replace(/\s+/g, " ").trim();
  const plantilla = plantillaDeResultado(resultado);
  const datosMail = { nro: s.nroSiniestro, gestion: s.numeroGestion, asegurado: nombre, faltan: Array.isArray(r?.faltan) ? r.faltan : [] };
  const cuerpo = cuerpoPlantilla(plantilla, resultado, datosMail);
  return NextResponse.json({ para: previo, asunto, cuerpo, resultado, plantilla, datosMail, kmTotal: s.kmTotal });
}

// POST /api/informe-final/enviar { siniestroId, para, asunto, cuerpo, resultado }
// -> manda el legajo final (PDF) a la aseguradora, marca el resultado y deja
// el caso "Elevado". Queda en la bitácora.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const a = await caso(String(body?.siniestroId ?? ""));
  if ("error" in a) return a.error;
  const { session, s } = a;
  const para = String(body?.para ?? "").trim();
  const asunto = String(body?.asunto ?? "").trim();
  const cuerpo = String(body?.cuerpo ?? "");
  const resultado = String(body?.resultado ?? "");
  // Facturación en el mismo paso: el km confirmado deja el monto calculado.
  const km = body?.km === null || body?.km === "" || body?.km === undefined ? null : Number(body.km);
  if (km !== null && (Number.isNaN(km) || km < 0)) return NextResponse.json({ error: "El km no es válido." }, { status: 400 });
  if (!para || !asunto) return NextResponse.json({ error: "Faltan el destinatario o el asunto." }, { status: 400 });
  if (!RESULTADOS.includes(resultado)) return NextResponse.json({ error: "Elegí la resolución." }, { status: 400 });
  if (!s.informeFinal?.trim()) return NextResponse.json({ error: "Este caso todavía no tiene informe final." }, { status: 400 });
  const conexion = conexionGmailDeSesion(session);
  if ("error" in conexion) return NextResponse.json({ error: conexion.error }, { status: 400 });

  try {
    const db = getDb();
    // Primero el resultado (la clasificación del PDF sale de acá), después el PDF y el mail.
    await db.update(siniestros).set({
      resultado,
      fechaDesistido: resultado === "desistido" ? (s.resultado === "desistido" ? s.fechaDesistido : new Date()) : null,
      actualizadoEn: new Date(),
    }).where(eq(siniestros.id, s.id));
    const expediente = await construirExpedientePDF(s.id, true);
    if (!expediente) throw new Error("No se pudo armar el legajo.");
    const nombreArchivo = `Stro ${s.nroSiniestro ?? s.id} ${s.asegurado ?? ""} ${s.compania ?? ""}`.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
    await enviarMail({ para, asunto, cuerpo, adjuntos: [{ nombre: `${nombreArchivo}.pdf`, tipo: "application/pdf", bytes: expediente.bytes }], conexionId: conexion.conexionId });
    const kmFinal = km ?? s.kmTotal;
    const facturar = calcularFacturacion(kmFinal);
    await db.update(siniestros).set({ estado: "elevado", kmTotal: kmFinal, facturar, actualizadoEn: new Date() }).where(eq(siniestros.id, s.id));
    await registrarEvento(s.id, "enviado_aseguradora", s.operador);
    await db.insert(mailEnviado).values({ siniestroId: s.id, para, asunto, enviadoPor: session.user.username });
    await db.insert(bitacora).values({
      siniestroId: s.id, tipo: "mail", autor: session.user.name ?? session.user.username, autorEsAdmin: true, leida: true,
      nota: `Informe final enviado a la aseguradora (${para}) con el legajo en PDF. Resolución: ${ETIQUETA[resultado]}. El caso pasó a "Elevado"${facturar != null ? ` y quedó listo para facturar: ${kmFinal} km, ${formatARS(facturar)}` : " (sin km cargado para facturar)"}.`,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "No se pudo enviar." }, { status: 500 });
  }
}
