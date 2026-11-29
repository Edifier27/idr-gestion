"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { VisorPrueba, esImagen } from "@/components/visor-prueba";
import { CATEGORIAS_EVIDENCIA, etiquetaCategoriaEvidencia, ordenCategorias, ramoDeTipo, seccionesExpediente, type Ramo } from "@/lib/categorias-evidencia";
import { rubroDeTipo } from "@/lib/tipos-siniestro";
import { QueAdjuntar, RubroChip } from "@/components/que-adjuntar";
import { Icono, IconoMosaico, ICONO_CATEGORIA, COLOR_SECCION } from "@/components/iconos-idr";
import { confirmar, notificar } from "@/components/notificaciones";
import { SelectShell } from "@/components/select-shell";
import { selectCampo } from "@/lib/ui";

type Archivo = {
  id: string;
  nombre: string;
  url: string;
  tipo: string;
  categoria?: string | null;
  subidoPor: string | null;
  creadoEn: Date | string;
};

const CATEGORIAS = [{ value: "", label: "Que la IA la sugiera" }, ...CATEGORIAS_EVIDENCIA];

// Tipo de dato propio en el dataTransfer para distinguir "estoy arrastrando
// un archivo nuevo desde el escritorio" (trae "Files") de "estoy arrastrando
// una tarjeta que ya está subida, para recategorizarla" (trae esto, con el
// id del archivo) — dataTransfer.types se puede leer durante el arrastre
// (antes del drop) en todos los navegadores, así que alcanza para elegir
// qué lógica correr sin esperar al drop.
const MIME_ARCHIVO = "application/x-idr-evidencia-id";

function etiquetaCategoria(cat: string | null | undefined, ramo: Ramo | null): string | null {
  return cat ? etiquetaCategoriaEvidencia(cat, ramo) : null;
}

const ICONOS: Record<string, { corta: string }> = {
  denuncia: { corta: "Denuncia" }, ampliacion: { corta: "Ampliación" }, foto_lugar: { corta: "Lugar" },
  foto_siniestro: { corta: "Inspección" }, dni: { corta: "DNI aseg." }, dni_conductor: { corta: "DNI cond." },
  registro_conducir: { corta: "Registro" }, cedula_vehiculo: { corta: "Cédula" }, geolocalizacion: { corta: "Geo" },
  llamadas: { corta: "Llamadas" }, mensajes: { corta: "Chats" }, palabras_clave: { corta: "Palabras clave" },
  foto_momento: { corta: "Momento" }, foto_previa: { corta: "Foto previa" }, llave: { corta: "Llaves" },
  vtv: { corta: "VTV" }, recibo_sueldo: { corta: "Recibo" },
};
// Sección del expediente de cada categoría (para el color del mosaico).
function seccionDe(ramo: Ramo | null, cat: string) {
  return seccionesExpediente(ramo).find(x => x.categorias.includes(cat))?.id ?? "otros";
}

// Cuadraditos de carga rápida: los del orden del expediente para el ramo del
// caso (denuncia, lugar, inspección, documentación y las pruebas digitales
// que corresponden), más "Otra foto" al final.
// Solo lo que corresponde al rubro del caso (sin la sección "Otros").
function capturaRapida(ramo: Ramo | null): { value: string; corta: string }[] {
  const lista = seccionesExpediente(ramo).filter(s => s.id !== "otros").flatMap(s => s.categorias).filter(v => ICONOS[v]).map(v => ({ value: v, ...ICONOS[v] }));
  return [...lista, { value: "fotos", corta: "Otra foto" }];
}

export function EvidenciaPanel({ siniestroId, tipo, archivosIniciales, onArchivosChange }: {
  siniestroId: string;
  tipo?: string | null;
  archivosIniciales: Archivo[];
  onArchivosChange?: (archivos: Archivo[]) => void;
}) {
  const [archivos, setArchivos] = useState(archivosIniciales);
  const ramo = ramoDeTipo(tipo);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoria, setCategoria] = useState("");
  const [arrastrando, setArrastrando] = useState(false);
  // Qué cuadradito de la grilla está "sobrevolado" mientras se arrastra un
  // archivo — en PC, Dario pidió poder arrastrar y soltar un archivo directo
  // sobre "Siniestro", "DNI", etc. para que quede categorizado con solo
  // soltarlo ahí, en vez de tener que elegir la categoría de un desplegable
  // aparte. null = no se está arrastrando sobre ningún cuadradito puntual
  // (drop genérico en cualquier otra parte del panel).
  const [categoriaSobrevolada, setCategoriaSobrevolada] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Visor emergente (zoom, lupa y texto según la IA), en el orden en que se ven los grupos.
  const [visor, setVisor] = useState<number | null>(null);
  // Cuenta enter/leave en vez de un booleano simple: al arrastrar sobre un
  // hijo del cuadro, el navegador dispara dragleave del padre + dragenter del
  // hijo — con un booleano solo, eso "parpadea" el resaltado del dropzone.
  const dragCounter = useRef(0);

  useEffect(() => { onArchivosChange?.(archivos); }, [archivos]); // eslint-disable-line react-hooks/exhaustive-deps
  // Atajo "V" del caso (NavegacionCasos): abre el visor en la primera prueba.
  useEffect(() => {
    const abrir = () => { if (archivos.length) setVisor(v => v ?? 0); };
    window.addEventListener("abrir-visor-pruebas", abrir);
    return () => window.removeEventListener("abrir-visor-pruebas", abrir);
  }, [archivos.length]);

  // categoriaForzada (para los botones de captura rápida): NO alcanza con
  // hacer setCategoria(cat) y después llamar onFiles() — React no actualiza
  // el estado "categoria" a tiempo dentro del mismo tick, así que esta
  // función seguiría leyendo el valor viejo. Se la pasa directo como
  // parámetro en vez de depender del estado para evitar ese lío de timing.
  async function onFiles(files: FileList | File[] | null, categoriaForzada?: string) {
    if (!files || files.length === 0) return;
    setError(null);
    setSubiendo(true);
    try {
      for (const file of Array.from(files)) {
        const blob = await upload(file.name, file, {
          access: "public",
          handleUploadUrl: "/api/evidencia/upload",
          clientPayload: JSON.stringify({ siniestroId }),
        });
        const res = await fetch("/api/evidencia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            siniestroId, nombre: file.name, url: blob.url,
            tipo: file.type || "application/octet-stream", tamano: file.size,
            categoria: categoriaForzada ?? (categoria || null),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "No se pudo registrar el archivo.");
        setArchivos(a => [data.archivo, ...a]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al subir el archivo.");
    } finally {
      setSubiendo(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function onDragEnter(e: React.DragEvent) {
    e.preventDefault();
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCounter.current++;
    setArrastrando(true);
  }
  function onDragOver(e: React.DragEvent) {
    e.preventDefault(); // obligatorio para que el navegador permita soltar acá
  }
  function onDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) setArrastrando(false);
  }
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current = 0;
    setArrastrando(false);
    if (!subiendo) onFiles(e.dataTransfer.files);
  }

  // Cambia la categoría de un archivo YA subido — arrastrar su tarjeta desde
  // un grupo (ej. "Cédula del vehículo") y soltarla sobre otro (ej. "Otro")
  // en vez de tener que borrarlo y volver a subirlo bien categorizado.
  // Optimista: se ve el cambio al toque, y si el PATCH falla se revierte
  // solo (con aviso) — no hace falta esperar a la respuesta para ver el
  // archivo saltar de grupo.
  async function recategorizar(id: string, categoriaNueva: string | null) {
    const anterior = archivos.find(a => a.id === id);
    if (!anterior || (anterior.categoria ?? null) === categoriaNueva) return;
    setArchivos(a => a.map(x => (x.id === id ? { ...x, categoria: categoriaNueva } : x)));
    try {
      const res = await fetch(`/api/evidencia/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoria: categoriaNueva }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setArchivos(a => a.map(x => (x.id === id ? { ...x, categoria: anterior.categoria } : x)));
      notificar.error("No se pudo cambiar la categoría.");
    }
  }

  // Handlers de arrastrar-y-soltar para UN cuadradito puntual de la grilla
  // de arriba — acepta tanto un archivo nuevo del escritorio (sube con esa
  // categoría) como una tarjeta ya subida (la recategoriza). dragenter/
  // dragleave/dragover se dejan burbujear normal hacia el onDrop* del panel
  // de arriba (mismo dragCounter, sigue contando bien: es exactamente el
  // caso "entrar a un hijo" que ese contador ya contempla). Solo onDrop
  // lleva stopPropagation — ahí sí hace falta: si no, el drop también
  // dispara el onDrop genérico del panel y el archivo se subiría DOS veces.
  function handlersTile(valor: string) {
    return {
      onDragEnter: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes("Files") && !e.dataTransfer.types.includes(MIME_ARCHIVO)) return;
        setCategoriaSobrevolada(valor);
      },
      onDragLeave: () => {
        setCategoriaSobrevolada(v => (v === valor ? null : v));
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setCategoriaSobrevolada(null);
        if (e.dataTransfer.types.includes(MIME_ARCHIVO)) {
          const id = e.dataTransfer.getData(MIME_ARCHIVO);
          if (id) recategorizar(id, valor);
          return;
        }
        dragCounter.current = 0;
        setArrastrando(false);
        if (!subiendo) onFiles(e.dataTransfer.files, valor);
      },
    };
  }

  // Igual que handlersTile, pero para los grupos de más abajo (donde ya
  // están los archivos subidos) — ahí solo tiene sentido recategorizar
  // (arrastrar una tarjeta de un grupo a otro), no subir un archivo nuevo
  // del escritorio: para eso ya están los cuadraditos de arriba.
  // categoriaGrupo null = el grupo "Sin categoría".
  function handlersGrupo(categoriaGrupo: string | null) {
    const clave = categoriaGrupo ?? "";
    return {
      onDragEnter: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(MIME_ARCHIVO)) return;
        setCategoriaSobrevolada(clave);
      },
      onDragOver: (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes(MIME_ARCHIVO)) e.preventDefault();
      },
      onDragLeave: () => {
        setCategoriaSobrevolada(v => (v === clave ? null : v));
      },
      onDrop: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(MIME_ARCHIVO)) return;
        e.preventDefault();
        e.stopPropagation();
        setCategoriaSobrevolada(null);
        const id = e.dataTransfer.getData(MIME_ARCHIVO);
        if (id) recategorizar(id, categoriaGrupo);
      },
    };
  }

  async function borrar(id: string) {
    const ok = await confirmar("¿Borrar este archivo?", { textoConfirmar: "Borrar", peligroso: true });
    if (!ok) return;
    const res = await fetch(`/api/evidencia/${id}`, { method: "DELETE" });
    if (res.ok) setArchivos(a => a.filter(f => f.id !== id));
    else notificar.error("No se pudo borrar el archivo.");
  }

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`relative space-y-3 rounded-lg transition ${arrastrando ? "ring-2 ring-azul/30 ring-offset-2" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <RubroChip rubro={rubroDeTipo(tipo)} />
      </div>
      <QueAdjuntar ramo={ramo} rubro={rubroDeTipo(tipo)} presentes={archivos.map(a => a.categoria)} abiertoInicial />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate">Sacar foto o arrastrar por tipo</p>
        <span className="shrink-0 text-xs text-slate">{archivos.length} archivo{archivos.length === 1 ? "" : "s"}</span>
      </div>

      {/* Aviso liviano en vez del overlay opaco de antes — ese tapaba los
          cuadraditos justo cuando hacía falta verlos para apuntar el drop.
          Este es un renglón normal (no cubre nada) y cambia de texto según
          si estás sobrevolando un cuadradito puntual o soltando en
          cualquier otro lado del panel. */}
      {arrastrando && (
        <p className="rounded-md border border-dashed border-azul/40 bg-azul/5 px-3 py-1.5 text-center text-xs font-medium text-azul">
          <Icono n="entrada" size={14} className="mr-1 inline align-[-2px]" />
          {categoriaSobrevolada
            ? `Soltar como "${(ICONOS[categoriaSobrevolada]?.corta ?? etiquetaCategoria(categoriaSobrevolada, ramo))}"`
            : "Soltá sobre un tipo para clasificarlo, o acá para dejarlo sin categoría"}
        </p>
      )}

      {/* Un botón por categoría: el operador toca directo "DNI" o "Cédula"
          y lo que suba queda ya con esa categoría — sin desplegable ni paso
          intermedio. Sin capture="environment" a propósito: con eso el
          celular abría solo la cámara y de a UNA foto; así el celular ofrece
          Cámara / Galería / Archivos y se pueden elegir varios de una vez
          (multiple). En desktop abre el selector de archivos, y cada
          cuadradito acepta además arrastrar-y-soltar archivos encima. */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {capturaRapida(ramo).map(c => (
          <label
            key={c.value}
            {...handlersTile(c.value)}
            className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border px-1.5 py-2.5 text-center shadow-sm transition ${
              categoriaSobrevolada === c.value
                ? "border-azul bg-azul/10 ring-2 ring-azul/40"
                : "border-line bg-white hover:border-azul/30 hover:bg-azul/5"
            }`}
          >
            <IconoMosaico n={ICONO_CATEGORIA[c.value] ?? "fotos"} color={COLOR_SECCION[seccionDe(ramo, c.value)]} size={30} />
            <span className="text-[10px] font-semibold leading-tight text-ink">{c.corta}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              multiple
              className="hidden"
              disabled={subiendo}
              onChange={e => {
                // Se copia la lista y se vacía el input, así se puede volver
                // a elegir el mismo archivo y el cuadradito queda listo para
                // la próxima tanda.
                const lista = Array.from(e.target.files ?? []);
                e.target.value = "";
                onFiles(lista, c.value);
              }}
            />
          </label>
        ))}
      </div>

      <details className="group">
        <summary className="cursor-pointer select-none text-xs font-medium text-slate marker:hidden hover:text-ink">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block transition group-open:rotate-90">›</span> Más opciones (mensajes, llamadas, geolocalización, subir desde archivos…)
          </span>
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <SelectShell className="w-56">
            <select
              value={categoria}
              onChange={e => setCategoria(e.target.value)}
              className={`w-full ${selectCampo} py-1.5 text-xs`}
            >
              {CATEGORIAS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </SelectShell>
          <label className="cursor-pointer rounded-md border border-azul/20 bg-white px-3 py-1.5 text-xs font-medium text-ink shadow-sm transition hover:bg-azul hover:text-paper">
            {subiendo ? "Subiendo…" : <span className="inline-flex items-center gap-1"><Icono n="clip" size={14} /> Subir archivo</span>}
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.doc,.docx"
              className="hidden"
              disabled={subiendo}
              onChange={e => onFiles(e.target.files)}
            />
          </label>
        </div>
        <p className="mt-1.5 text-[11px] text-slate">O arrastrá y soltá los archivos en cualquier parte de este cuadro.</p>
      </details>

      {error && <p className="text-xs text-fraude">{error}</p>}

      {archivos.length === 0 ? (
        <p className="text-sm text-slate">Sin evidencia cargada todavía.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-[11px] text-slate">Arrastrá una tarjeta a otro grupo para recategorizarla.</p>
          {visor !== null && (
            <VisorPrueba
              pruebas={agruparPorCategoria(archivos, ramo).flatMap(g => g.archivos).map(f => ({ ...f, etiqueta: etiquetaCategoria(f.categoria, ramo) ?? "Sin categoría" }))}
              inicial={visor}
              onCerrar={() => setVisor(null)}
            />
          )}
          {agruparPorCategoria(archivos, ramo).map(grupo => (
            <div
              key={grupo.categoria ?? "sin-categoria"}
              {...handlersGrupo(grupo.categoria)}
              className={`rounded-lg p-1.5 -m-1.5 transition ${
                categoriaSobrevolada === (grupo.categoria ?? "") ? "bg-azul/10 ring-2 ring-azul/40" : ""
              }`}
            >
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate">
                {etiquetaCategoria(grupo.categoria, ramo) ?? "Sin categoría"} <span className="text-slate/50">({grupo.archivos.length})</span>
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {grupo.archivos.map(f => <TarjetaArchivo key={f.id} f={f} onBorrar={borrar} onAbrir={() => setVisor(agruparPorCategoria(archivos, ramo).flatMap(g => g.archivos).findIndex(x => x.id === f.id))} />)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Agrupa los archivos en el mismo orden en el que después se arman en el
// expediente PDF (lib/pdf.ts) — así lo que el operador ve mientras carga
// evidencia es exactamente el orden en el que le va a llegar al admin. Lo
// sin categorizar (todavía sin clasificar por IA, o clasificación fallida)
// queda al final, aparte.
function agruparPorCategoria(archivos: Archivo[], ramo: Ramo | null): { categoria: string | null; archivos: Archivo[] }[] {
  const orden = ordenCategorias(ramo);
  const grupos: { categoria: string | null; archivos: Archivo[] }[] = [];
  for (const cat of orden) {
    const delGrupo = archivos.filter(a => a.categoria === cat);
    if (delGrupo.length > 0) grupos.push({ categoria: cat, archivos: delGrupo });
  }
  const sinCategoria = archivos.filter(a => !a.categoria || !orden.includes(a.categoria));
  if (sinCategoria.length > 0) grupos.push({ categoria: null, archivos: sinCategoria });
  return grupos;
}

function TarjetaArchivo({ f, onBorrar, onAbrir }: { f: Archivo; onBorrar: (id: string) => void; onAbrir: () => void }) {
  return (
    <div
      draggable
      onDragStart={e => {
        e.dataTransfer.setData(MIME_ARCHIVO, f.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      title="Arrastrar a otra categoría para recategorizar"
      className="group relative cursor-grab overflow-hidden rounded-lg border border-line bg-paper shadow-sm transition hover:shadow-md active:cursor-grabbing"
    >
      <button type="button" onClick={onAbrir} className="block w-full text-left" title="Ver en grande (zoom, lupa y texto según la IA)">
        {esImagen(f) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={f.url} alt={f.nombre} className="h-24 w-full object-cover" />
        ) : (
          <div className="flex h-24 w-full flex-col items-center justify-center gap-1 text-slate">
            <Icono n="documento" size={28} />
            <span className="px-1 text-center text-[10px] leading-tight">{f.nombre}</span>
          </div>
        )}
      </button>
      <button
        onClick={() => onBorrar(f.id)}
        className="absolute right-1 top-1 hidden rounded bg-fraude/90 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:block"
      >
        Borrar
      </button>
      <div className="truncate px-1.5 py-1 text-[10px] text-slate">
        {f.subidoPor ?? "—"} · <FechaLocalCorta fecha={f.creadoEn} />
      </div>
    </div>
  );
}

// Arranca vacío y se completa en el cliente — el server (UTC) y el
// navegador (hora de Argentina) dan un toLocaleDateString distinto para la
// misma fecha, y React tira error de hidratación si no coinciden.
function FechaLocalCorta({ fecha }: { fecha: string | Date }) {
  const [texto, setTexto] = useState("");
  useEffect(() => { setTexto(new Date(fecha).toLocaleDateString("es-AR")); }, [fecha]);
  return <>{texto}</>;
}
