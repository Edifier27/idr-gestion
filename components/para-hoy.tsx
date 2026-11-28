"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { boton } from "@/lib/ui";
import { notificar } from "@/components/notificaciones";
import { EnviarAseguradora } from "@/components/enviar-aseguradora";
import { RESOLUCIONES_IA, generarInformes } from "@/lib/informes-cliente";

export type FilaHoy = { id: string; nro: string | null; asegurado: string | null; operador: string | null; tipo: string | null; detalle: string; veredicto: string | null };

const VEREDICTO: Record<string, { t: string; c: string }> = {
  verosimil: { t: "Verosímil", c: "bg-ok/15 text-ok" },
  dudoso: { t: "Dudoso", c: "bg-amber/15 text-amber" },
  no_verosimil: { t: "No verosímil", c: "bg-fraude/15 text-fraude" },
};

function Seccion({ titulo, color, n, children, extra }: { titulo: string; color: string; n: number; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5" style={{ borderLeft: `4px solid ${color}` }}>
        <h2 className="text-sm font-semibold text-ink">{titulo}</h2>
        <span className="rounded-full bg-paper px-2 text-xs font-semibold text-slate">{n}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">{extra}</div>
      </div>
      {n === 0 ? <p className="px-4 py-3 text-sm text-slate">Nada pendiente.</p> : <ul className="divide-y divide-line">{children}</ul>}
    </section>
  );
}

function Fila({ f, children, check }: { f: FilaHoy; children?: React.ReactNode; check?: React.ReactNode }) {
  const v = f.veredicto ? VEREDICTO[f.veredicto] : null;
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5">
      {check}
      <Link href={`/siniestros/${f.id}`} className="group min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink group-hover:text-azul group-hover:underline">
          #{f.nro ?? "s/n"} · {f.asegurado ?? "—"}
          <span className="ml-2 text-xs font-normal text-slate">{f.tipo ?? ""}{f.operador ? ` · ${f.operador}` : ""}</span>
        </p>
        <p className="truncate text-xs text-slate">{f.detalle}</p>
      </Link>
      {v && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${v.c}`}>{v.t}</span>}
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </li>
  );
}

// Mails no leídos de la casilla que todavía no se cargaron como caso.
function MailsNuevos() {
  const [mails, setMails] = useState<{ id: string; asunto: string; de: string; fecha: string }[] | null>(null);
  useEffect(() => {
    fetch("/api/gmail/mensajes?carpeta=no_leidos").then(r => r.json()).then(d => {
      setMails((d?.mensajes ?? []).filter((m: { casoImportado?: unknown }) => !m.casoImportado).slice(0, 8));
    }).catch(() => setMails([]));
  }, []);
  return (
    <Seccion titulo="Mails nuevos sin cargar" color="#7048E8" n={mails?.length ?? 0} extra={<Link href="/admin/mail" className={boton.ghost}>Abrir Mail</Link>}>
      {(mails ?? []).map(m => (
        <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{m.asunto}</p>
            <p className="truncate text-xs text-slate">{m.de.replace(/<.*>/, "").trim()} · {new Date(m.fecha).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>
          </div>
          <Link href="/admin/mail" className={`px-3 py-1.5 text-xs ${boton.secundario}`}>Cargar caso</Link>
        </li>
      ))}
    </Seccion>
  );
}

export function ParaHoy({ urgentes, vencidos, paraGenerar, paraEnviar, enCurso }: { urgentes: FilaHoy[]; vencidos: FilaHoy[]; paraGenerar: FilaHoy[]; paraEnviar: FilaHoy[]; enCurso: FilaHoy[] }) {
  const router = useRouter();
  const [elegidos, setElegidos] = useState<Set<string>>(new Set(paraGenerar.map(f => f.id)));
  const [resolucion, setResolucion] = useState("ia");
  const [lanzando, setLanzando] = useState(false);
  const [enviar, setEnviar] = useState<string | null>(null);

  async function generar(ids: string[]) {
    if (!ids.length) return;
    setLanzando(true);
    const r = await generarInformes(ids, resolucion);
    setLanzando(false);
    if (r.ok) notificar.ok(`Se están generando ${r.ok} informe${r.ok === 1 ? "" : "s"}. Seguí con otra cosa: te aviso cuando estén.`);
    if (r.errores.length) notificar.error(`${r.errores.length} no se pudieron arrancar.`);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {enviar && <EnviarAseguradora siniestroId={enviar} onCerrar={() => { setEnviar(null); router.refresh(); }} />}

      <Seccion titulo="Urgente: derivados, sin contactar y pedidos de ayuda" color="#E03131" n={urgentes.length}>
        {urgentes.map(f => <Fila key={f.id + f.detalle} f={f}><Link href={`/siniestros/${f.id}#etapa`} className={`px-3 py-1.5 text-xs ${boton.primario}`}>Atender</Link></Fila>)}
      </Seccion>

      <Seccion titulo="Listos para enviar a la aseguradora" color="#2f7d5b" n={paraEnviar.length}>
        {paraEnviar.map(f => (
          <Fila key={f.id} f={f}>
            <Link href={`/siniestros/${f.id}#resolucion`} className={`px-3 py-1.5 text-xs ${boton.secundario}`}>Revisar</Link>
            <button onClick={() => setEnviar(f.id)} className={`px-3 py-1.5 text-xs ${boton.exito}`}>Aprobar y enviar</button>
          </Fila>
        ))}
      </Seccion>

      <Seccion titulo="Falta el informe de investigación" color="#1971C2" n={paraGenerar.length} extra={paraGenerar.length > 0 && (
        <>
          <select value={resolucion} onChange={e => setResolucion(e.target.value)} className="rounded-md border border-line bg-white px-2 py-1 text-xs text-ink" aria-label="Resolución">
            {RESOLUCIONES_IA.map(r => <option key={r.v} value={r.v}>{r.t}</option>)}
          </select>
          <button onClick={() => generar(Array.from(elegidos))} disabled={lanzando || !elegidos.size} className={`px-3 py-1.5 text-xs ${boton.primario}`}>
            {lanzando ? "Arrancando…" : `Generar informes (${elegidos.size})`}
          </button>
        </>
      )}>
        {paraGenerar.map(f => (
          <Fila key={f.id} f={f} check={
            <input type="checkbox" checked={elegidos.has(f.id)} aria-label="Elegir"
              onChange={() => setElegidos(p => { const n = new Set(p); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })} className="h-4 w-4 accent-azul" />
          }>
            <button onClick={() => generar([f.id])} disabled={lanzando} className={`px-3 py-1.5 text-xs ${boton.secundario}`}>Generar</button>
          </Fila>
        ))}
      </Seccion>

      {enCurso.length > 0 && (
        <Seccion titulo="Generándose ahora" color="#868e96" n={enCurso.length}>
          {enCurso.map(f => <Fila key={f.id} f={f}><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-azul/30 border-t-azul" /></Fila>)}
        </Seccion>
      )}

      <Seccion titulo="Informe del operador vencido o por vencer (48 h)" color="#c9902e" n={vencidos.length}>
        {vencidos.map(f => <Fila key={f.id} f={f}><Link href={`/siniestros/${f.id}`} className={`px-3 py-1.5 text-xs ${boton.secundario}`}>Ver caso</Link></Fila>)}
      </Seccion>

      <MailsNuevos />
    </div>
  );
}
