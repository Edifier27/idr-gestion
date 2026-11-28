// Pedidos del navegador para los informes con IA (los usan la tarjeta del
// caso, el tablero y "Para hoy"). Cada informe se genera en el servidor por su
// cuenta: se pueden pedir varios a la vez y seguir trabajando.
export const RESOLUCIONES_IA = [
  { v: "ia", t: "Que la IA lo decida según las pruebas" },
  { v: "sin_fraude", t: "Sin fraude — continuidad del trámite" },
  { v: "desistido", t: "Desiste" },
  { v: "posible_fraude", t: "Posible fraude — ampliar investigación" },
  { v: "con_fraude", t: "Fraude — rechazo" },
  { v: "sin_cobertura", t: "Sin cobertura — rechazo" },
  { v: "rechazo", t: "Rechazo" },
];

export async function generarInformes(ids: string[], resolucion: string): Promise<{ ok: number; errores: string[] }> {
  const errores: string[] = [];
  let ok = 0;
  // De a 4 pedidos a la vez: cada uno contesta enseguida y la IA trabaja en el servidor.
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(async id => {
      const res = await fetch("/api/informe-final", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ siniestroId: id, resolucion }) }).catch(() => null);
      if (res?.ok) ok++;
      else errores.push(id);
    }));
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("informe-ia-iniciado"));
  return { ok, errores };
}
