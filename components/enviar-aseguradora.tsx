"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { boton, campo } from "@/lib/ui";
import { notificar } from "@/components/notificaciones";

const RESULTADOS = [
  { v: "sin_fraude", t: "Sin fraude — continuidad del trámite" },
  { v: "desistido", t: "Desiste" },
  { v: "posible_fraude", t: "Posible fraude — ampliar investigación" },
  { v: "con_fraude", t: "Fraude — rechazo" },
  { v: "sin_cobertura", t: "Sin cobertura — rechazo" },
  { v: "rechazo", t: "Rechazo" },
];

// "Aprobar y enviar a la aseguradora": el mail ya armado (destinatario de la
// última vez para esa aseguradora, asunto con el N° de siniestro) con el
// legajo final en PDF adjunto. Al enviar marca el resultado y deja el caso
// "Elevado". Todo en un paso, después de revisar el informe.
export function EnviarAseguradora({ siniestroId, onCerrar }: { siniestroId: string; onCerrar: () => void }) {
  const router = useRouter();
  const [datos, setDatos] = useState<{ para: string; asunto: string; cuerpo: string; resultado: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    fetch(`/api/informe-final/enviar?id=${siniestroId}`).then(r => r.json()).then(d => {
      if (d?.error) setError(d.error); else setDatos(d);
    }).catch(() => setError("No se pudo armar el mail."));
  }, [siniestroId]);

  async function enviar() {
    if (!datos) return;
    setEnviando(true);
    setError(null);
    try {
      const res = await fetch("/api/informe-final/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ siniestroId, ...datos }) });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? "No se pudo enviar.");
      notificar.ok("Informe enviado a la aseguradora. El caso quedó Elevado.");
      onCerrar();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label="Enviar a la aseguradora">
      <div className="w-full max-w-xl rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="font-semibold text-ink">Aprobar y enviar a la aseguradora</p>
          <button onClick={onCerrar} className="rounded px-2 text-slate hover:text-ink" aria-label="Cerrar">✕</button>
        </div>
        {!datos && !error && <p className="p-5 text-sm text-slate">Armando el mail…</p>}
        {datos && (
          <div className="space-y-2.5 p-5">
            <label className="block text-xs font-medium text-slate">Resolución
              <select value={datos.resultado} onChange={e => setDatos({ ...datos, resultado: e.target.value, cuerpo: datos.cuerpo.replace(/Resolución: .*\./, `Resolución: ${RESULTADOS.find(r => r.v === e.target.value)?.t ?? ""}.`) })}
                className={`mt-1 w-full ${campo}`}>
                {RESULTADOS.map(r => <option key={r.v} value={r.v}>{r.t}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate">Para
              <input value={datos.para} onChange={e => setDatos({ ...datos, para: e.target.value })} placeholder="mail de la aseguradora" className={`mt-1 w-full ${campo}`} />
            </label>
            <label className="block text-xs font-medium text-slate">Asunto
              <input value={datos.asunto} onChange={e => setDatos({ ...datos, asunto: e.target.value })} className={`mt-1 w-full ${campo}`} />
            </label>
            <label className="block text-xs font-medium text-slate">Mensaje
              <textarea value={datos.cuerpo} onChange={e => setDatos({ ...datos, cuerpo: e.target.value })} rows={8} className={`mt-1 w-full resize-y font-sans ${campo}`} />
            </label>
            <p className="rounded-md bg-paper px-3 py-2 text-xs text-slate">Se adjunta el <b>legajo final en PDF</b>. Al enviar, el resultado del caso queda marcado y el caso pasa a <b>Elevado</b>.</p>
          </div>
        )}
        {error && <p className="px-5 pb-3 text-sm text-fraude">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <a href={`/api/expediente-pdf?id=${siniestroId}`} className={boton.ghost}>Ver el PDF antes</a>
          <button onClick={onCerrar} className={boton.secundario}>Cancelar</button>
          <button onClick={enviar} disabled={!datos || enviando || !datos.para.trim()} className={boton.exito}>{enviando ? "Enviando…" : "Enviar"}</button>
        </div>
      </div>
    </div>
  );
}
