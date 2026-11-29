"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { boton, campo } from "@/lib/ui";
import { notificar } from "@/components/notificaciones";
import { calcularFacturacion, formatARS, PARAMETROS } from "@/lib/facturacion";
import { PLANTILLAS, cuerpoPlantilla, plantillaDeResultado, type DatosMail, type Plantilla } from "@/lib/plantillas-aseguradora";

const RESULTADOS = [
  { v: "sin_fraude", t: "Sin fraude — continuidad del trámite" },
  { v: "desistido", t: "Desiste" },
  { v: "posible_fraude", t: "Posible fraude — ampliar investigación" },
  { v: "con_fraude", t: "Fraude — rechazo" },
  { v: "sin_cobertura", t: "Sin cobertura — rechazo" },
  { v: "rechazo", t: "Rechazo" },
];

type Datos = { para: string; asunto: string; cuerpo: string; resultado: string; plantilla: Plantilla; datosMail: DatosMail; kmTotal: number | null };

// "Aprobar y enviar a la aseguradora": el mail ya armado con la plantilla que
// corresponde a la resolución (elevado, desiste, rechazo, ampliación), el
// legajo final en PDF adjunto y la facturación del caso en el mismo paso. Al
// enviar marca el resultado, guarda el km y el monto y deja el caso "Elevado".
export function EnviarAseguradora({ siniestroId, onCerrar }: { siniestroId: string; onCerrar: () => void }) {
  const router = useRouter();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [km, setKm] = useState("");
  const [calculandoKm, setCalculandoKm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    fetch(`/api/informe-final/enviar?id=${siniestroId}`).then(r => r.json()).then(d => {
      if (d?.error) setError(d.error);
      else { setDatos(d); setKm(d.kmTotal == null ? "" : String(d.kmTotal)); }
    }).catch(() => setError("No se pudo armar el mail."));
  }, [siniestroId]);

  // Cambiar la resolución o la plantilla rearma el mensaje con los datos del caso.
  function cambiar(resultado: string, plantilla: Plantilla) {
    if (!datos) return;
    setDatos({ ...datos, resultado, plantilla, cuerpo: cuerpoPlantilla(plantilla, resultado, datos.datosMail) });
  }

  async function calcularKm() {
    setCalculandoKm(true);
    setError(null);
    try {
      const res = await fetch("/api/km", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ siniestroId }) });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? "No se pudo calcular el km.");
      setKm(String(d.kmTotal));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo calcular el km.");
    } finally {
      setCalculandoKm(false);
    }
  }

  async function enviar() {
    if (!datos) return;
    setEnviando(true);
    setError(null);
    try {
      const res = await fetch("/api/informe-final/enviar", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siniestroId, para: datos.para, asunto: datos.asunto, cuerpo: datos.cuerpo, resultado: datos.resultado, km: km.trim() === "" ? null : Number(km) }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? "No se pudo enviar.");
      notificar.ok("Informe enviado a la aseguradora. El caso quedó Elevado y listo para facturar.");
      onCerrar();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar.");
    } finally {
      setEnviando(false);
    }
  }

  const kmNum = km.trim() === "" ? null : Number(km);
  const kmValido = kmNum === null || (!Number.isNaN(kmNum) && kmNum >= 0);
  const monto = kmValido ? calcularFacturacion(kmNum) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label="Enviar a la aseguradora">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="font-semibold text-ink">Aprobar y enviar a la aseguradora</p>
          <button onClick={onCerrar} className="rounded px-2 text-slate hover:text-ink" aria-label="Cerrar">✕</button>
        </div>
        {!datos && !error && <p className="p-5 text-sm text-slate">Armando el mail…</p>}
        {datos && (
          <div className="space-y-2.5 overflow-y-auto p-5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate">Resolución
                <select value={datos.resultado} onChange={e => cambiar(e.target.value, plantillaDeResultado(e.target.value))} className={`mt-1 w-full ${campo}`}>
                  {RESULTADOS.map(r => <option key={r.v} value={r.v}>{r.t}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate">Plantilla del mail
                <select value={datos.plantilla} onChange={e => cambiar(datos.resultado, e.target.value as Plantilla)} className={`mt-1 w-full ${campo}`}>
                  {PLANTILLAS.map(p => <option key={p.v} value={p.v}>{p.t}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-slate">Para
              <input value={datos.para} onChange={e => setDatos({ ...datos, para: e.target.value })} placeholder="mail de la aseguradora" className={`mt-1 w-full ${campo}`} />
            </label>
            <label className="block text-xs font-medium text-slate">Asunto
              <input value={datos.asunto} onChange={e => setDatos({ ...datos, asunto: e.target.value })} className={`mt-1 w-full ${campo}`} />
            </label>
            <label className="block text-xs font-medium text-slate">Mensaje
              <textarea value={datos.cuerpo} onChange={e => setDatos({ ...datos, cuerpo: e.target.value })} rows={9} className={`mt-1 w-full resize-y font-sans ${campo}`} />
            </label>

            <fieldset className="rounded-lg border border-amber/40 bg-amber/5 px-3 pb-3 pt-1">
              <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-amber">Facturación</legend>
              <div className="flex flex-wrap items-end gap-2">
                <label className="block text-xs font-medium text-slate">Km recorridos
                  <input value={km} onChange={e => setKm(e.target.value)} inputMode="numeric" placeholder="sin cargar" className={`mt-1 w-28 ${campo}`} />
                </label>
                <button type="button" onClick={calcularKm} disabled={calculandoKm} className={boton.ghost}>{calculandoKm ? "Calculando…" : "Calcular con el mapa"}</button>
                <div className="ml-auto text-right">
                  <p className="text-[11px] text-slate">{kmNum == null ? "Sin km: no se calcula el monto" : `${Math.max(0, (kmNum || 0) - PARAMETROS.KM_BONIFICADOS)} km facturables + informe`}</p>
                  <p className="tnum text-lg font-bold text-amber">{monto == null ? "—" : formatARS(monto)}</p>
                </div>
              </div>
              {!kmValido && <p className="mt-1 text-xs text-fraude">Ingresá un número de km válido.</p>}
            </fieldset>

            <p className="rounded-md bg-paper px-3 py-2 text-xs text-slate">Se adjunta el <b>legajo final en PDF</b>. Al enviar, el resultado queda marcado, el km y el monto quedan guardados para facturar y el caso pasa a <b>Elevado</b>.</p>
          </div>
        )}
        {error && <p className="px-5 pb-3 text-sm text-fraude">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <a href={`/api/expediente-pdf?id=${siniestroId}`} className={boton.ghost}>Ver el PDF antes</a>
          <button onClick={onCerrar} className={boton.secundario}>Cancelar</button>
          <button onClick={enviar} disabled={!datos || enviando || !datos.para.trim() || !kmValido} className={boton.exito}>{enviando ? "Enviando…" : "Enviar"}</button>
        </div>
      </div>
    </div>
  );
}
