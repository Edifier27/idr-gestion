"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { boton, campo } from "@/lib/ui";
import { notificar } from "@/components/notificaciones";

// "Pedírselo al operador": arma el pedido con lo que el resumido dice que
// falta y lo deja en el chat del caso como pregunta del admin (al operador le
// aparece como mensaje nuevo sin leer).
export function PedirFaltantes({ siniestroId, faltan, operador }: { siniestroId: string; faltan: string[]; operador: string | null }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [elegidos, setElegidos] = useState<boolean[]>(() => faltan.map(() => true));
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);

  const armar = (marcas: boolean[]) => {
    const items = faltan.filter((_, i) => marcas[i]);
    return [
      `Hola${operador ? ` ${operador.split(" ")[0]}` : ""}, para cerrar el informe de este caso me falta:`,
      ...items.map(x => `- ${x}`),
      "",
      "¿Me lo conseguís y lo subís a Evidencia? Gracias.",
    ].join("\n");
  };

  function abrir() {
    setNota(armar(elegidos));
    setAbierto(true);
  }
  function alternar(i: number) {
    const nuevos = elegidos.map((v, j) => (j === i ? !v : v));
    setElegidos(nuevos);
    setNota(armar(nuevos));
  }

  async function enviar() {
    setEnviando(true);
    try {
      const res = await fetch(`/api/bitacora/${siniestroId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "pregunta", nota }) });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? "No se pudo mandar el pedido.");
      notificar.ok(`Pedido enviado${operador ? ` a ${operador}` : ""}: le aparece en el chat del caso.`);
      setAbierto(false);
      router.refresh();
    } catch (e) {
      notificar.error(e instanceof Error ? e.message : "No se pudo mandar el pedido.");
    } finally {
      setEnviando(false);
    }
  }

  if (!abierto) {
    return <button onClick={abrir} className={`${boton.secundario} mt-2`}>📨 Pedírselo al operador</button>;
  }
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-azul/30 bg-white p-3">
      <p className="text-xs font-semibold text-ink">Pedido para {operador ?? "el operador"}</p>
      <div className="space-y-1">
        {faltan.map((x, i) => (
          <label key={i} className="flex items-start gap-2 text-xs text-ink">
            <input type="checkbox" checked={elegidos[i]} onChange={() => alternar(i)} className="mt-0.5" />
            {x}
          </label>
        ))}
      </div>
      <textarea value={nota} onChange={e => setNota(e.target.value)} rows={6} className={`w-full resize-y font-sans text-xs ${campo}`} />
      <div className="flex justify-end gap-2">
        <button onClick={() => setAbierto(false)} className={boton.ghost}>Cancelar</button>
        <button onClick={enviar} disabled={enviando || !nota.trim() || !elegidos.some(Boolean)} className={boton.primario}>{enviando ? "Enviando…" : "Mandar pedido"}</button>
      </div>
    </div>
  );
}
