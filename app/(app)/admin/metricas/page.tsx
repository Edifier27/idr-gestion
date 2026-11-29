import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, dbConfigurada } from "@/lib/db";
import { asegurarTablaEventos } from "@/lib/eventos-caso";
import { asegurarEstadoInformeFinal } from "@/lib/db/asegurar-informe-final-estado";
import { asegurarTablasGmail } from "@/lib/db/asegurar-gmail";
import { tarjetaElevada, colorPorTexto } from "@/lib/ui";

export const metadata: Metadata = { title: "Métricas · IDR Gestión" };
export const dynamic = "force-dynamic";

const TZ = "America/Argentina/Buenos_Aires";
const RANGOS = { hoy: { t: "Hoy", trunc: "day" }, semana: { t: "Esta semana", trunc: "week" }, mes: { t: "Este mes", trunc: "month" } } as const;
type Rango = keyof typeof RANGOS;

type FilaOperador = { operador: string; ingresados: number; contactados: number; entrevistas: number; informes_operador: number; informes_ia: number; enviados: number; desistidos: number };
type Traba = { etapa: string; casos: number; dias_promedio: number | null; dias_max: number | null };

const ETAPA: Record<string, string> = {
  recibido: "Recibido, sin contactar", contacto_fallido: "Contacto sin respuesta", contactado: "Contactado, sin entrevista",
  entrevista_pactada: "Entrevista pactada", informe_enviado: "Operador terminó, falta el informe", informe_listo: "Informe listo, falta enviarlo",
};
const ORDEN_ETAPA = Object.keys(ETAPA);

// Panel de métricas: qué entró y qué salió en el día/semana/mes por
// operador, cuánto tarda cada etapa y en cuál se están trabando los casos.
export default async function Metricas({ searchParams }: { searchParams: { rango?: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.rol !== "admin") redirect("/panel");
  if (!dbConfigurada()) return <main className="p-8 text-sm text-slate">Sin base de datos configurada.</main>;
  const rango: Rango = (searchParams.rango as Rango) in RANGOS ? (searchParams.rango as Rango) : "hoy";

  const db = getDb();
  await Promise.all([asegurarTablaEventos(), asegurarEstadoInformeFinal(), asegurarTablasGmail()]);
  const desde = sql.raw(`(date_trunc('${RANGOS[rango].trunc}', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`);

  const porOperador = (await db.execute(sql`
    WITH ev AS (SELECT e.tipo, e.siniestro_id, COALESCE(NULLIF(e.operador, ''), NULLIF(s.operador, ''), 'Sin operador') AS operador
                FROM evento_caso e LEFT JOIN siniestros s ON s.id = e.siniestro_id WHERE e.fecha >= ${desde}),
    base AS (
      SELECT COALESCE(NULLIF(operador, ''), 'Sin operador') AS operador,
        (creado_en >= ${desde})::int AS ingresados,
        (fecha_entrevista >= ${desde} AND fecha_entrevista <= now())::int AS entrevistas,
        (informe_final_fin >= ${desde} AND informe_final_estado = 'listo')::int AS informes_ia,
        (fecha_desistido >= ${desde})::int AS desistidos
      FROM siniestros
    ),
    b AS (SELECT operador, SUM(ingresados) ingresados, SUM(entrevistas) entrevistas, SUM(informes_ia) informes_ia, SUM(desistidos) desistidos FROM base GROUP BY operador),
    e AS (SELECT operador,
        COUNT(DISTINCT siniestro_id) FILTER (WHERE tipo = 'etapa:contactado') contactados,
        COUNT(DISTINCT siniestro_id) FILTER (WHERE tipo = 'etapa:informe_enviado') informes_operador,
        COUNT(DISTINCT siniestro_id) FILTER (WHERE tipo = 'enviado_aseguradora') enviados
      FROM ev GROUP BY operador)
    SELECT COALESCE(b.operador, e.operador) AS operador,
      COALESCE(b.ingresados, 0)::int ingresados, COALESCE(e.contactados, 0)::int contactados, COALESCE(b.entrevistas, 0)::int entrevistas,
      COALESCE(e.informes_operador, 0)::int informes_operador, COALESCE(b.informes_ia, 0)::int informes_ia,
      COALESCE(e.enviados, 0)::int enviados, COALESCE(b.desistidos, 0)::int desistidos
    FROM b FULL JOIN e ON e.operador = b.operador
  `)).rows as FilaOperador[];
  const filas = porOperador
    .filter(f => f.ingresados + f.contactados + f.entrevistas + f.informes_operador + f.informes_ia + f.enviados + f.desistidos > 0)
    .sort((a, b) => (b.ingresados + b.enviados) - (a.ingresados + a.enviados));
  const total = filas.reduce((t, f) => {
    (Object.keys(t) as (keyof typeof t)[]).forEach(k => { t[k] += f[k]; });
    return t;
  }, { ingresados: 0, contactados: 0, entrevistas: 0, informes_operador: 0, informes_ia: 0, enviados: 0, desistidos: 0 });

  // Tiempos promedio por etapa (casos de los últimos 90 días), en horas.
  const tiempos = (await db.execute(sql`
    WITH s AS (SELECT * FROM siniestros WHERE creado_en >= now() - interval '90 days'),
    ev AS (SELECT siniestro_id, tipo, MIN(fecha) AS fecha FROM evento_caso GROUP BY siniestro_id, tipo),
    env AS (SELECT siniestro_id, MIN(creado_en) AS fecha FROM mail_enviado WHERE asunto ILIKE '%informe de investigaci%' GROUP BY siniestro_id)
    SELECT
      (SELECT AVG(EXTRACT(EPOCH FROM (c.fecha - s.creado_en))) / 3600 FROM s JOIN ev c ON c.siniestro_id = s.id AND c.tipo = 'etapa:contactado') AS contacto,
      (SELECT AVG(EXTRACT(EPOCH FROM (s.fecha_entrevista - s.creado_en))) / 3600 FROM s WHERE s.fecha_entrevista > s.creado_en) AS entrevista,
      (SELECT AVG(EXTRACT(EPOCH FROM (i.fecha - s.fecha_entrevista))) / 3600 FROM s JOIN ev i ON i.siniestro_id = s.id AND i.tipo = 'etapa:informe_enviado' WHERE i.fecha > s.fecha_entrevista) AS informe_operador,
      (SELECT AVG(EXTRACT(EPOCH FROM (s.informe_final_fin - i.fecha))) / 3600 FROM s JOIN ev i ON i.siniestro_id = s.id AND i.tipo = 'etapa:informe_enviado' WHERE s.informe_final_fin > i.fecha) AS informe_final,
      (SELECT AVG(EXTRACT(EPOCH FROM (COALESCE(a.fecha, m.fecha) - s.informe_final_fin))) / 3600 FROM s
         LEFT JOIN ev a ON a.siniestro_id = s.id AND a.tipo = 'enviado_aseguradora' LEFT JOIN env m ON m.siniestro_id = s.id
         WHERE COALESCE(a.fecha, m.fecha) > s.informe_final_fin) AS envio,
      (SELECT AVG(EXTRACT(EPOCH FROM (COALESCE(a.fecha, m.fecha) - s.creado_en))) / 3600 FROM s
         LEFT JOIN ev a ON a.siniestro_id = s.id AND a.tipo = 'enviado_aseguradora' LEFT JOIN env m ON m.siniestro_id = s.id
         WHERE COALESCE(a.fecha, m.fecha) IS NOT NULL) AS total
  `)).rows[0] as Record<string, string | null>;

  // Dónde se traban: casos abiertos por etapa y cuántos días llevan.
  const trabas = (await db.execute(sql`
    SELECT etapa, COUNT(*)::int AS casos,
      ROUND(AVG(EXTRACT(EPOCH FROM (now() - creado_en)) / 86400)::numeric, 1)::float AS dias_promedio,
      ROUND(MAX(EXTRACT(EPOCH FROM (now() - creado_en)) / 86400)::numeric, 0)::float AS dias_max
    FROM (SELECT creado_en, CASE
        WHEN COALESCE(informe_final, '') <> '' THEN 'informe_listo'
        WHEN etapa_contacto IS NULL THEN 'recibido'
        ELSE etapa_contacto END AS etapa
      FROM siniestros WHERE estado NOT IN ('elevado', 'facturado', 'cerrado')) x
    GROUP BY etapa
  `)).rows as Traba[];
  trabas.sort((a, b) => ORDEN_ETAPA.indexOf(a.etapa) - ORDEN_ETAPA.indexOf(b.etapa));
  const peor = [...trabas].sort((a, b) => (b.dias_promedio ?? 0) * b.casos - (a.dias_promedio ?? 0) * a.casos)[0];
  const maxCasos = Math.max(1, ...trabas.map(t => t.casos));

  const ETAPAS_TIEMPO: [string, string][] = [
    ["contacto", "Ingreso → primer contacto"], ["entrevista", "Ingreso → entrevista"], ["informe_operador", "Entrevista → informe del operador"],
    ["informe_final", "Informe del operador → informe final"], ["envio", "Informe final → enviado a la aseguradora"], ["total", "Total: ingreso → enviado"],
  ];
  const COLUMNAS: [keyof typeof total, string][] = [
    ["ingresados", "Ingresados"], ["contactados", "Contactados"], ["entrevistas", "Entrevistas"], ["informes_operador", "Informes del operador"],
    ["informes_ia", "Informes finales"], ["enviados", "Enviados a la aseguradora"], ["desistidos", "Desistidos"],
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Métricas</h1>
          <p className="text-sm text-slate">Qué entró y qué salió, cuánto tarda cada etapa y dónde se traban los casos.</p>
        </div>
        <nav className="flex gap-1 rounded-lg border border-line bg-white p-1">
          {(Object.keys(RANGOS) as Rango[]).map(r => (
            <a key={r} href={`?rango=${r}`} className={`rounded-md px-3 py-1.5 text-sm font-medium ${r === rango ? "bg-azul text-paper" : "text-slate hover:text-ink"}`}>{RANGOS[r].t}</a>
          ))}
        </nav>
      </header>

      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {COLUMNAS.map(([k, t]) => (
          <div key={k} className={`p-3 ${tarjetaElevada}`}>
            <p className="text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate">{t}</p>
            <p className="tnum mt-1 text-2xl font-bold text-ink">{total[k]}</p>
          </div>
        ))}
      </section>

      <section className={`mb-6 overflow-x-auto p-4 ${tarjetaElevada}`}>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate">Por operador · {RANGOS[rango].t.toLowerCase()}</h2>
        {filas.length === 0 ? <p className="text-sm text-slate">Sin movimiento en este período.</p> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-slate">
                <th className="py-2 pr-3 font-semibold">Operador</th>
                {COLUMNAS.map(([k, t]) => <th key={k} className="px-2 py-2 text-right font-semibold">{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {filas.map(f => (
                <tr key={f.operador} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-3"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: colorPorTexto(f.operador) }} />{f.operador}</td>
                  {COLUMNAS.map(([k]) => <td key={k} className={`tnum px-2 py-2 text-right ${f[k] ? "text-ink" : "text-slate/50"}`}>{f[k]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className={`p-4 ${tarjetaElevada}`}>
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate">Dónde se traban (casos abiertos)</h2>
          {peor && <p className="mb-3 text-sm text-ink">Lo más trabado: <b>{ETAPA[peor.etapa] ?? peor.etapa}</b> — {peor.casos} casos, {peor.dias_promedio ?? 0} días en promedio.</p>}
          <ul className="space-y-2">
            {trabas.map(t => (
              <li key={t.etapa}>
                <div className="flex justify-between text-xs"><span className="text-ink">{ETAPA[t.etapa] ?? t.etapa}</span><span className="tnum text-slate">{t.casos} · {t.dias_promedio ?? 0} d prom. · máx {t.dias_max ?? 0} d</span></div>
                <div className="mt-1 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-azul" style={{ width: `${(t.casos / maxCasos) * 100}%` }} /></div>
              </li>
            ))}
            {trabas.length === 0 && <li className="text-sm text-slate">No hay casos abiertos.</li>}
          </ul>
        </section>

        <section className={`p-4 ${tarjetaElevada}`}>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate">Tiempo promedio de cada etapa (últimos 90 días)</h2>
          <dl className="space-y-2">
            {ETAPAS_TIEMPO.map(([k, t]) => (
              <div key={k} className={`flex justify-between gap-3 text-sm ${k === "total" ? "border-t border-line pt-2 font-semibold" : ""}`}>
                <dt className="text-ink">{t}</dt>
                <dd className="tnum text-right text-ink">{duracion(tiempos?.[k])}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[11px] text-slate">Los pasos de contacto y del informe del operador se registran desde ahora: esos promedios se completan a medida que avanzan los casos.</p>
        </section>
      </div>
    </main>
  );
}

function duracion(horas: string | number | null | undefined) {
  if (horas == null) return "sin datos aún";
  const h = Number(horas);
  if (Number.isNaN(h)) return "sin datos aún";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${(h / 24).toFixed(1).replace(".", ",")} días`;
}
