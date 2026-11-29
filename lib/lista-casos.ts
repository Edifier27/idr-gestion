// Lista de casos que el admin tenía filtrada en el tablero (en esta pestaña),
// para moverse al siguiente o al anterior desde el caso sin volver a la lista.
export type ItemLista = { id: string; nro: string };
const CLAVE = "idr-lista-casos";

export function guardarListaCasos(items: ItemLista[]) {
  try { sessionStorage.setItem(CLAVE, JSON.stringify(items)); } catch { /* sin memoria: no hay atajos */ }
}
export function leerListaCasos(): ItemLista[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLAVE) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
