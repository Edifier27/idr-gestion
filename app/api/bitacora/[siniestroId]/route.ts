import { NextRequest, NextResponse } from "next/server";
import { eq, desc } from "drizzle-orm";
import { getDb, dbConfigurada } from "@/lib/db";
import { bitacora, siniestros } from "@/lib/db/schema";
import { sql } from "drizzle-orm";
import { sesionRequerida, puedeVerCaso, esAdmin } from "@/lib/acceso";
import { responder } from "@/lib/whatsapp/asignar";
import { asegurarTablasWhatsapp } from "@/lib/db/asegurar-whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/bitacora/:siniestroId -> lista entradas
export async function GET(_req: NextRequest, { params }: { params: { siniestroId: string } }) {
  const session = await sesionRequerida();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!dbConfigurada()) return NextResponse.json({ entradas: [] });
  const db = getDb();
  const [caso] = await db.select().from(siniestros).where(eq(siniestros.id, params.siniestroId));
  if (!caso) return NextResponse.json({ error: "No existe." }, { status: 404 });
  if (!puedeVerCaso(session, caso.operador)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  const rows = await db.select().from(bitacora)
    .where(eq(bitacora.siniestroId, params.siniestroId))
    .orderBy(desc(bitacora.fecha));
  return NextResponse.json({ entradas: rows });
}

// POST /api/bitacora/:siniestroId  { tipo, nota } -> agrega entrada
export async function POST(req: NextRequest, { params }: { params: { siniestroId: string } }) {
  const session = await sesionRequerida();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!dbConfigurada()) return NextResponse.json({ error: "DATABASE_URL no configurada." }, { status: 501 });
  const db = getDb();
  const [caso] = await db.select().from(siniestros).where(eq(siniestros.id, params.siniestroId));
  if (!caso) return NextResponse.json({ error: "No existe." }, { status: 404 });
  if (!puedeVerCaso(session, caso.operador)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  const { tipo = "nota", nota, whatsapp = false } = await req.json();
  if (!nota?.trim()) return NextResponse.json({ error: "La nota no puede estar vacía." }, { status: 400 });
  // "devolucion" (pedido de corrección) solo la escribe el admin; "pedido_ayuda"
  // solo el operador — no tiene sentido al revés, y evita que alguien la use
  // para spamear al otro lado con el tipo equivocado.
  if (tipo === "devolucion" && !esAdmin(session)) return NextResponse.json({ error: "Solo el admin puede pedir una corrección." }, { status: 403 });
  if (tipo === "pregunta" && !esAdmin(session)) return NextResponse.json({ error: "Las preguntas al operador las hace el admin." }, { status: 403 });
  if (tipo === "pedido_ayuda" && esAdmin(session)) return NextResponse.json({ error: "El pedido de ayuda es para el operador." }, { status: 403 });
  const [row] = await db.insert(bitacora)
    .values({
      siniestroId: params.siniestroId, tipo, nota: nota.trim(),
      autor: session.user.name ?? session.user.username,
      autorEsAdmin: esAdmin(session),
      leida: false,
    })
    .returning();
  // CRMgestion: el pedido del admin también le llega al operador por WhatsApp
  // (solo con la ventana de 24 h abierta: fuera de ella Meta no deja mandar texto).
  let porWhatsapp: "enviado" | "sin_chat" | "sin_ventana" | "error" | null = null;
  if (whatsapp && esAdmin(session) && caso.operador) {
    try {
      await asegurarTablasWhatsapp();
      const conv = (await db.execute(sql`SELECT id, telefono, ventana_hasta > now() AS abierta FROM wa_conversacion WHERE operador = ${caso.operador} ORDER BY ultimo_en DESC LIMIT 1`)).rows[0] as { id: string; telefono: string; abierta: boolean | null } | undefined;
      if (!conv) porWhatsapp = "sin_chat";
      else if (!conv.abierta) porWhatsapp = "sin_ventana";
      else {
        await responder(conv.id, conv.telefono, `Caso ${caso.nroSiniestro ?? caso.numeroGestion ?? ""} — ${caso.asegurado ?? ""}\n\n${nota.trim()}`, session.user.name ?? session.user.username);
        porWhatsapp = "enviado";
      }
    } catch { porWhatsapp = "error"; }
  }
  return NextResponse.json({ entrada: row, whatsapp: porWhatsapp }, { status: 201 });
}
