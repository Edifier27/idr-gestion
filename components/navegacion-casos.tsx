"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { leerListaCasos, type ItemLista } from "@/lib/lista-casos";

// Atajos del caso: J = siguiente, K = anterior (dentro del filtro del
// tablero), V = abrir el visor de pruebas. No se disparan mientras se escribe.
export function NavegacionCasos({ siniestroId }: { siniestroId: string }) {
  const router = useRouter();
  const [lista, setLista] = useState<ItemLista[]>([]);
  useEffect(() => { setLista(leerListaCasos()); }, [siniestroId]);
  const i = lista.findIndex(x => x.id === siniestroId);
  const anterior = i > 0 ? lista[i - 1] : null;
  const siguiente = i >= 0 && i < lista.length - 1 ? lista[i + 1] : null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === "j" && siguiente) router.push(`/siniestros/${siguiente.id}`);
      else if (k === "k" && anterior) router.push(`/siniestros/${anterior.id}`);
      else if (k === "v") window.dispatchEvent(new Event("abrir-visor-pruebas"));
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anterior, siguiente, router]);

  if (i < 0) {
    return <p className="hidden text-[11px] text-slate md:block">Atajo: <Tecla>V</Tecla> abre las pruebas</p>;
  }
  return (
    <div className="flex items-center gap-2 text-xs text-slate">
      <button disabled={!anterior} onClick={() => anterior && router.push(`/siniestros/${anterior.id}`)}
        className="rounded-md border border-line bg-white px-2 py-1 hover:text-ink disabled:opacity-40" title="Caso anterior (K)">‹ <Tecla>K</Tecla></button>
      <span className="tnum">Caso {i + 1} de {lista.length}</span>
      <button disabled={!siguiente} onClick={() => siguiente && router.push(`/siniestros/${siguiente.id}`)}
        className="rounded-md border border-line bg-white px-2 py-1 hover:text-ink disabled:opacity-40" title="Caso siguiente (J)"><Tecla>J</Tecla> ›</button>
      <span className="hidden md:inline">· <Tecla>V</Tecla> pruebas</span>
    </div>
  );
}

function Tecla({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-line bg-paper px-1 font-mono text-[10px] text-ink">{children}</kbd>;
}
