"use client";

import { useEffect, useMemo, useState } from "react";
import { guardarListaCasos } from "@/lib/lista-casos";
import { RUBROS, rubroDeTipo } from "@/lib/tipos-siniestro";
import { RubroChip } from "@/components/que-adjuntar";
import { Icono } from "@/components/iconos-idr";
import { Emoji } from "@/components/emoji";
import { useSearchParams } from "next/navigation";
import type { SiniestroRow } from "@/lib/db/schema";
import { formatARS } from "@/lib/facturacion";
import { EstadoBadge } from "@/components/estado-badge";
import { EtapaContactoBadge } from "@/components/etapa-contacto-badge";
import { PuntoUrgente } from "@/components/punto-urgente";
import { plazoInforme } from "@/lib/etapa-contacto";
import { tarjetaElevada, tarjetaClickeable, selectCampo, colorPorTexto, cinta, cintaTexto } from "@/lib/ui";
import { SelectShell } from "@/components/select-shell";
import { useRouter } from "next/navigation";
import { notificar } from "@/components/notificaciones";
import { RESOLUCIONES_IA, generarInformes } from "@/lib/informes-cliente";

type QuickFilter = "hoy" | "todos" | "pendientes" | "sin_informe" | "vencidos" | "derivados" | "cerrados";

function diasRestantes(fechaLimite: string | null): number | null {
  if (!fechaLimite) return null;
  const diff = new Date(fechaLimite).getTime() - Date.now();
  return Math.ceil(diff / 86400000);
}

function normalizarBusqueda(t: string) {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
}

function esPendiente(r: SiniestroRow) { return !["facturado", "cerrado"].includes(r.estado); }
function esVencido(r: SiniestroRow) { const d = diasRestantes(r.fechaLimite); return d !== null && d < 0; }
function esSinInforme(r: SiniestroRow) { return !r.informe; }
function esCerrado(r: SiniestroRow) { return r.estado === "cerrado"; }

// "Bandeja de hoy": todo lo que necesita una acción ya — contacto que falló
// (le cae al admin), informe atrasado/por atrasarse (plazo de 48hs desde la
// entrevista), vencimiento general del caso a menos de 2 días, o (solo para
// el admin) un informe recién enviado por el operador: ahí es el admin el
// que tiene que tomarlo y mandarlo a la aseguradora, así que hasta que no
// cierre el caso, se queda visible en "Hoy" en vez de perderse en "Todos".
function esHoy(r: SiniestroRow, esAdmin: boolean) {
  if (esCerrado(r)) return false;
  if (r.etapaContacto === "contacto_fallido") return true;
  if (esAdmin && r.etapaContacto === "informe_enviado") return true;
  const plazo = plazoInforme(r.etapaContacto, r.fechaEntrevista);
  if (plazo === "vencido" || plazo === "atencion") return true;
  const d = diasRestantes(r.fechaLimite);
  return d !== null && d <= 1;
}

// Ordena lo más urgente primero, así lo que necesita atención ya no se
// pierde en el medio de la lista aunque no estés en la pestaña "Hoy".
function prioridad(r: SiniestroRow, esAdmin: boolean): number {
  if (r.etapaContacto === "contacto_fallido") return 5;
  if (esAdmin && r.etapaContacto === "informe_enviado") return 5;
  const plazo = plazoInforme(r.etapaContacto, r.fechaEntrevista);
  if (plazo === "vencido") return 4;
  const d = diasRestantes(r.fechaLimite);
  if (d !== null && d < 0) return 4;
  if (plazo === "atencion") return 3;
  if (d !== null && d <= 3) return 2;
  return 0;
}

const SIN_ASIGNAR = "__sin_asignar__";
function claveOperador(r: SiniestroRow) { return r.operador ?? SIN_ASIGNAR; }

export function TablaSiniestros({ rows, esAdmin, operadoresExistentes, ordenAdmin = {} }: {
  rows: SiniestroRow[]; esAdmin: boolean; operadoresExistentes?: string[];
  ordenAdmin?: Record<string, number>; // prioridad que fija el admin en el Panel de operadores
}) {
  // El link "Cerrados" de la sidebar manda a /panel?quick=cerrados — si viene
  // ese parámetro, la tabla arranca ya parada en esa bandeja.
  const searchParams = useSearchParams();
  const quickUrl = searchParams.get("quick");
  const quickInicial: QuickFilter = quickUrl === "cerrados" ? "cerrados" : quickUrl === "derivados" ? "derivados" : "hoy";
  const [quick, setQuick] = useState<QuickFilter>(quickInicial);
  // Tanda de informes con IA (solo admin): casos elegidos y la resolución para todos.
  const router = useRouter();
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [resolucionTanda, setResolucionTanda] = useState("ia");
  const [lanzando, setLanzando] = useState(false);
  const alternar = (id: string) => setElegidos(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function generarTanda() {
    setLanzando(true);
    const r = await generarInformes(Array.from(elegidos), resolucionTanda);
    setLanzando(false);
    if (r.ok) notificar.ok(`Se están generando ${r.ok} informe${r.ok === 1 ? "" : "s"}. Seguí trabajando: te aviso cuando estén.`);
    if (r.errores.length) notificar.error(`${r.errores.length} no se pudieron arrancar.`);
    setElegidos(new Set());
    router.refresh();
  }
  const [mostrarResumen, setMostrarResumen] = useState(false);
  const [operador, setOperador] = useState("");
  const [compania, setCompania] = useState("");
  const [rubro, setRubro] = useState("");
  const [etapaContacto, setEtapaContacto] = useState("");
  const [resultado, setResultado] = useState("");
  const [busqueda, setBusqueda] = useState("");

  // Une los operadores con usuario activo (viene del server, incluye a
  // cualquiera que se haya creado aunque todavía no tenga casos) con los que
  // aparecen en los casos actuales — así el filtro no deja afuera a nadie.
  const operadores = useMemo(
    () => Array.from(new Set([...(operadoresExistentes ?? []), ...rows.map(r => r.operador).filter((v): v is string => !!v)])).sort(),
    [rows, operadoresExistentes]
  );
  const companias = useMemo(
    () => Array.from(new Set(rows.map(r => r.compania).filter((v): v is string => !!v))).sort(),
    [rows]
  );

  // "Todos" y el resto de las bandejas de trabajo dejan afuera lo cerrado —
  // un caso cerrado ya no es parte de la gestión activa. Se ve aparte, en
  // la pestaña "Cerrados".
  const activos = useMemo(() => rows.filter(r => !esCerrado(r)), [rows]);

  const conteos = useMemo(() => ({
    hoy: activos.filter(r => esHoy(r, esAdmin)).length,
    todos: activos.length,
    pendientes: activos.filter(esPendiente).length,
    sin_informe: activos.filter(esSinInforme).length,
    vencidos: activos.filter(esVencido).length,
    derivados: activos.filter(r => r.derivadoAdmin).length,
    cerrados: rows.filter(esCerrado).length,
  }), [rows, activos]);

  // Semáforos: conteo por etapa de contacto y por resultado (entre los casos
  // activos), clickeables como filtro — mismo patrón que "Por operador".
  // "recibido" es un valor de filtro propio de la UI (no existe en la DB):
  // representa etapa_contacto en null, o sea, el caso todavía no arrancó el
  // seguimiento de contacto.
  const porEtapa = useMemo(() => ({
    recibido: activos.filter(r => !r.etapaContacto).length,
    contacto_fallido: activos.filter(r => r.etapaContacto === "contacto_fallido").length,
    contactado: activos.filter(r => r.etapaContacto === "contactado").length,
    entrevista_pactada: activos.filter(r => r.etapaContacto === "entrevista_pactada").length,
    informe_enviado: activos.filter(r => r.etapaContacto === "informe_enviado").length,
  }), [activos]);
  const porResultado = useMemo(() => ({
    sin_fraude: activos.filter(r => r.resultado === "sin_fraude").length,
    posible_fraude: activos.filter(r => r.resultado === "posible_fraude").length,
    con_fraude: activos.filter(r => r.resultado === "con_fraude").length,
    desistido: activos.filter(r => r.resultado === "desistido").length,
    rechazo: activos.filter(r => r.resultado === "rechazo").length,
  }), [activos]);

  const porOperador = useMemo(() => {
    const mapa = new Map<string, { pendientes: number; resueltos: number; vencidos: number; total: number }>();
    for (const r of rows) {
      const clave = claveOperador(r);
      const acc = mapa.get(clave) ?? { pendientes: 0, resueltos: 0, vencidos: 0, total: 0 };
      acc.total++;
      if (esPendiente(r)) acc.pendientes++; else acc.resueltos++;
      if (esVencido(r)) acc.vencidos++;
      mapa.set(clave, acc);
    }
    return Array.from(mapa.entries())
      .map(([clave, datos]) => ({ clave, ...datos }))
      .sort((a, b) => b.total - a.total);
  }, [rows]);

  const filtradas = useMemo(() => {
    let out = rows;
    if (quick !== "cerrados") out = out.filter(r => !esCerrado(r));

    if (quick === "hoy") out = out.filter(r => esHoy(r, esAdmin));
    else if (quick === "cerrados") out = out.filter(esCerrado);
    else if (quick === "pendientes") out = out.filter(esPendiente);
    else if (quick === "sin_informe") out = out.filter(esSinInforme);
    else if (quick === "vencidos") out = out.filter(esVencido);
    else if (quick === "derivados") out = out.filter(r => r.derivadoAdmin);

    if (operador) out = out.filter(r => claveOperador(r) === operador);
    if (compania) out = out.filter(r => r.compania === compania);
    if (rubro) out = out.filter(r => String(rubroDeTipo(r.tipo) ?? "") === rubro);
    if (etapaContacto === "recibido") out = out.filter(r => !r.etapaContacto);
    else if (etapaContacto) out = out.filter(r => r.etapaContacto === etapaContacto);
    if (resultado) out = out.filter(r => r.resultado === resultado);

    // Busca por palabras sueltas, en cualquier orden y sin importar tildes
    // ni mayúsculas: "agustina ramirez" encuentra "AGUSTINA GISELLE RAMÍREZ".
    // Cada palabra tiene que aparecer en alguno de los datos del caso.
    const palabras = normalizarBusqueda(busqueda).split(" ").filter(Boolean);
    if (palabras.length) {
      out = out.filter(r => {
        const texto = normalizarBusqueda([
          r.asegurado, r.denunciante, r.dni, r.nroSiniestro, r.numeroGestion,
          r.telContacto, r.celContacto, r.operador, r.domicilio, r.tipo,
        ].filter(Boolean).join(" "));
        return palabras.every(p => texto.includes(p));
      });
    }
    // Lo más urgente primero, siempre — no solo en la pestaña "Hoy".
    // Lo más urgente primero; a igual urgencia, el orden que fijó el admin.
    return [...out].sort((a, b) => prioridad(b, esAdmin) - prioridad(a, esAdmin) || (ordenAdmin[a.id] ?? 1e9) - (ordenAdmin[b.id] ?? 1e9));
  }, [rows, quick, operador, compania, rubro, etapaContacto, resultado, busqueda, esAdmin, ordenAdmin]);
  // Para pasar al caso siguiente/anterior del mismo filtro desde el caso (J/K).
  useEffect(() => { guardarListaCasos(filtradas.map(r => ({ id: r.id, nro: r.nroSiniestro ?? r.numeroGestion ?? "" }))); }, [filtradas]);

  // El resumen (por operador + resultados) queda un click abajo por default:
  // si algo ahí adentro está activo como filtro, lo mostramos igual para que
  // no quede un filtro "invisible" aplicado.
  const hayFiltroEnResumen = !!operador || !!resultado;

  const totalSeguimiento = activos.length;
  const pct = (n: number) => totalSeguimiento === 0 ? 0 : Math.round((n / totalSeguimiento) * 100);

  return (
    <div>
      {/* Bandera principal del tablero: el flujo operativo día a día,
          recibido → contactado (sin respuesta u OK) → entrevista pactada →
          informe enviado. Reemplaza a las cajas de "Siniestros/En gestión"
          de antes — es lo que Dario mira primero cada mañana. */}
      <div className="mb-5 overflow-hidden rounded-xl border border-line bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-line bg-paper/60 px-3.5 py-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate">Seguimiento operativo</p>
          {etapaContacto && (
            <button onClick={() => setEtapaContacto("")} className="text-xs text-slate underline-offset-2 hover:text-ink hover:underline">
              Ver todos
            </button>
          )}
        </div>
        {/* Grid en vez de flex: así las 5 tarjetas quedan siempre del mismo
            tamaño exacto (ancho por columna + alto por fila), más allá de que
            una etiqueta sea más larga y ocupe dos líneas. Las flechitas y el
            "o" viven en columnas angostas aparte, ocultas en mobile (ahí las
            tarjetas se acomodan solas en una grilla más chica, sin
            conectores). */}
        <div className="grid grid-cols-2 gap-2 p-3.5 sm:grid-cols-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr] lg:items-stretch lg:gap-x-1.5 lg:gap-y-0">
          <EtapaCard label="Recibido" valor={porEtapa.recibido} pct={pct(porEtapa.recibido)} accent="ink" activo={etapaContacto === "recibido"} onClick={() => setEtapaContacto(v => v === "recibido" ? "" : "recibido")} />
          <FlechaFlujo className="hidden lg:flex" />
          {/* Las dos variantes de "Contactado" son ramas del mismo paso (no una
              sigue a la otra), por eso van con un "o" en vez de una flecha
              entre ellas. */}
          <EtapaCard label="Contactado (sin respuesta)" valor={porEtapa.contacto_fallido} pct={pct(porEtapa.contacto_fallido)} accent="fraude" urgente={porEtapa.contacto_fallido > 0} activo={etapaContacto === "contacto_fallido"} onClick={() => setEtapaContacto(v => v === "contacto_fallido" ? "" : "contacto_fallido")} />
          <span className="hidden items-center justify-center text-[10px] font-medium uppercase text-slate/50 lg:flex">o</span>
          <EtapaCard label="Contactado (OK)" valor={porEtapa.contactado} pct={pct(porEtapa.contactado)} accent="ok" activo={etapaContacto === "contactado"} onClick={() => setEtapaContacto(v => v === "contactado" ? "" : "contactado")} />
          <FlechaFlujo className="hidden lg:flex" />
          <EtapaCard label="Entrevista pactada" valor={porEtapa.entrevista_pactada} pct={pct(porEtapa.entrevista_pactada)} accent="amber" activo={etapaContacto === "entrevista_pactada"} onClick={() => setEtapaContacto(v => v === "entrevista_pactada" ? "" : "entrevista_pactada")} />
          <FlechaFlujo className="hidden lg:flex" />
          <EtapaCard label="Informe enviado" valor={porEtapa.informe_enviado} pct={pct(porEtapa.informe_enviado)} accent="ok" activo={etapaContacto === "informe_enviado"} onClick={() => setEtapaContacto(v => v === "informe_enviado" ? "" : "informe_enviado")} />
        </div>
      </div>

      <button
        onClick={() => setMostrarResumen(v => !v)}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate transition duration-150 hover:text-ink active:scale-95"
      >
        <svg viewBox="0 0 20 20" fill="none" className={`h-3 w-3 transition-transform duration-200 ${mostrarResumen ? "rotate-90" : ""}`}>
          <path d="M7.5 4.5L13 10l-5.5 5.5" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {mostrarResumen ? "Ocultar resumen" : "Ver resumen (por operador y por resultado)"}
        {hayFiltroEnResumen && !mostrarResumen && <span className="rounded-full bg-azul/10 px-1.5 py-0.5 text-[10px] text-azul">filtro activo</span>}
      </button>

      {/* Grid de una fila que anima entre 0fr y 1fr: acordeón suave sin medir
          alturas a mano en JS — truco moderno de CSS puro. */}
      <div className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${(mostrarResumen || hayFiltroEnResumen) ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">
          {esAdmin && porOperador.length > 0 && (
            <div className={`mb-4 p-4 ${tarjetaElevada}`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate">Por operador</h2>
                {operador && (
                  <button onClick={() => setOperador("")} className="text-xs text-slate underline-offset-2 hover:text-ink hover:underline">
                    Ver todos
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {porOperador.map(o => (
                  <TarjetaOperador
                    key={o.clave}
                    nombre={o.clave === SIN_ASIGNAR ? "Sin asignar" : o.clave}
                    {...o}
                    activo={operador === o.clave}
                    onClick={() => setOperador(a => a === o.clave ? "" : o.clave)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Semáforos por resultado — tocá uno para filtrar la tabla por ese
              valor, igual que las tarjetas "Por operador". */}
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate">Resultados</p>
              {resultado && (
                <button onClick={() => setResultado("")} className="text-xs text-slate underline-offset-2 hover:text-ink hover:underline">
                  Ver todos
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              <MiniStat label="Sin fraude" valor={porResultado.sin_fraude} accent="ok" activo={resultado === "sin_fraude"} onClick={() => setResultado(v => v === "sin_fraude" ? "" : "sin_fraude")} />
              <MiniStat label="Posible fraude" valor={porResultado.posible_fraude} accent="amber" activo={resultado === "posible_fraude"} onClick={() => setResultado(v => v === "posible_fraude" ? "" : "posible_fraude")} />
              <MiniStat label="Fraude" valor={porResultado.con_fraude} accent="fraude" activo={resultado === "con_fraude"} onClick={() => setResultado(v => v === "con_fraude" ? "" : "con_fraude")} />
              <MiniStat label="Desistido" valor={porResultado.desistido} accent="slate" activo={resultado === "desistido"} onClick={() => setResultado(v => v === "desistido" ? "" : "desistido")} />
              <MiniStat label="Rechazo" valor={porResultado.rechazo} accent="fraude" activo={resultado === "rechazo"} onClick={() => setResultado(v => v === "rechazo" ? "" : "rechazo")} />
            </div>
          </div>
        </div>
      </div>

      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {esAdmin && conteos.derivados > 0 && (
            <QuickBtn icono="bandera" label="Derivados" activo={quick === "derivados"} n={conteos.derivados} urgente onClick={() => setQuick("derivados")} />
          )}
          <QuickBtn icono="urgente" label="Hoy" activo={quick === "hoy"} n={conteos.hoy} urgente={conteos.hoy > 0} onClick={() => setQuick("hoy")} />
          <QuickBtn label="Todos" activo={quick === "todos"} n={conteos.todos} onClick={() => setQuick("todos")} />
          <QuickBtn label="Pendientes" activo={quick === "pendientes"} n={conteos.pendientes} onClick={() => setQuick("pendientes")} />
          <QuickBtn label="Sin informe" activo={quick === "sin_informe"} n={conteos.sin_informe} onClick={() => setQuick("sin_informe")} />
          <QuickBtn label="Vencidos" activo={quick === "vencidos"} n={conteos.vencidos} onClick={() => setQuick("vencidos")} />
          <QuickBtn label="Cerrados" activo={quick === "cerrados"} n={conteos.cerrados} onClick={() => setQuick("cerrados")} />
        </div>

        {/* Segmentación por rubro (la única): un botón por cada uno de los 6. */}
        <div className="flex flex-wrap gap-1.5">
          {RUBROS.map(r => {
            const activo = rubro === String(r.rubro);
            const n = rows.filter(x => rubroDeTipo(x.tipo) === r.rubro).length;
            return (
              <button key={r.rubro} onClick={() => setRubro(activo ? "" : String(r.rubro))} title={r.detalle}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${activo ? "text-white" : "bg-white text-ink hover:opacity-80"}`}
                style={activo ? { background: r.color, borderColor: r.color } : { borderColor: r.color }}>
                <Icono n={r.icono} size={15} style={activo ? undefined : { color: r.color }} /> {r.rubro} · {r.nombre} <span className="opacity-70">({n})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, DNI, teléfono o N° siniestro..."
            className="min-w-[220px] flex-1 rounded-md border border-line bg-white px-3 py-1.5 text-sm text-ink shadow-sm transition placeholder:text-slate/60 focus:border-ink/40 focus:outline-none"
          />
          <Select value={operador} onChange={setOperador} placeholder="Operador" opciones={operadores.map(o => ({ value: o, label: o }))} />
          <Select value={compania} onChange={setCompania} placeholder="Compañía" opciones={companias.map(c => ({ value: c, label: c }))} />
        </div>
      </div>

      {filtradas.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-white p-10 text-center">
          <p className="text-sm text-slate">
            {quick === "hoy" ? <><Emoji e="🎉" /> Nada urgente por hoy.</> : "Ningún siniestro coincide con los filtros."}
          </p>
        </div>
      ) : (
        <Tabla rows={filtradas} esAdmin={esAdmin} elegidos={elegidos} onElegir={alternar} />
      )}
      {esAdmin && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate">
          <button onClick={() => setElegidos(new Set(filtradas.filter(r => r.etapaContacto === "informe_enviado" && !r.informeFinal?.trim()).map(r => r.id)))} className="underline decoration-dotted underline-offset-2 hover:text-ink">
            Elegir los que tienen la parte del operador terminada y les falta el informe
          </button>
        </div>
      )}
      {esAdmin && elegidos.size > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-40 mx-auto flex w-[min(720px,calc(100vw-2rem))] flex-wrap items-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm text-paper shadow-2xl md:bottom-6">
          <span className="font-semibold">{elegidos.size} caso{elegidos.size === 1 ? "" : "s"} elegido{elegidos.size === 1 ? "" : "s"}</span>
          <select value={resolucionTanda} onChange={e => setResolucionTanda(e.target.value)} className="rounded-md bg-white px-2 py-1 text-xs text-ink" aria-label="Resolución para todos">
            {RESOLUCIONES_IA.map(r => <option key={r.v} value={r.v}>{r.t}</option>)}
          </select>
          <button onClick={generarTanda} disabled={lanzando} className="rounded-md bg-azul px-3 py-1.5 text-xs font-semibold text-paper hover:opacity-90 disabled:opacity-50">
            {lanzando ? "Arrancando…" : "Generar informes con IA"}
          </button>
          <button onClick={() => setElegidos(new Set())} className="ml-auto text-xs text-paper/70 hover:text-paper">Quitar selección</button>
        </div>
      )}
    </div>
  );
}

// Separador visual entre pasos de la caja "Seguimiento" — marca el orden del
// flujo (recibido -> contactado -> entrevista -> informe) sin agregar texto.
function FlechaFlujo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={`h-3 w-3 shrink-0 self-center text-line ${className}`} aria-hidden="true">
      <path d="M6.5 4L12.5 10L6.5 16" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function QuickBtn({ label, icono, n, activo, urgente, onClick }: { label: string; icono?: string; n: number; activo: boolean; urgente?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-sm transition duration-150 active:scale-95 ${
        activo ? "bg-azul text-paper" : "border border-ink/20 bg-white text-ink hover:bg-azul/5"
      }`}
    >
      {urgente && <PuntoUrgente />}
      {icono && <Icono n={icono} size={14} />}
      {label} <span className={activo ? "text-paper/70" : "text-slate"}>({n})</span>
    </button>
  );
}

const COLOR_TEXTO_MINI: Record<string, string> = { ok: "text-ok", amber: "text-amber", fraude: "text-fraude", slate: "text-slate", ink: "text-ink" };
const COLOR_BARRA_MINI: Record<string, string> = { ok: "bg-ok", amber: "bg-amber", fraude: "bg-fraude", slate: "bg-slate", ink: "bg-ink" };

// Tarjeta de paso del flujo de seguimiento — cinta de color ARRIBA (no al
// costado como el resto de las tarjetas de lista) para que se lea como un
// mini-KPI, con el porcentaje sobre el total de casos activos al lado del
// número.
function EtapaCard({ label, valor, pct, accent, activo, urgente, onClick }: {
  label: string; valor: number; pct: number; accent: keyof typeof COLOR_TEXTO_MINI; activo: boolean; urgente?: boolean; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex h-full w-full flex-col overflow-hidden text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:shadow-sm ${
        activo ? "rounded-lg border border-azul" : "rounded-lg border border-line hover:border-azul/30"
      }`}
    >
      <span className={`h-1.5 w-full shrink-0 ${COLOR_BARRA_MINI[accent]}`} />
      {/* justify-between: la etiqueta queda arriba y el número+barra abajo,
          así todas las tarjetas alinean el número a la misma altura aunque
          alguna etiqueta ocupe dos líneas y la fila del grid sea más alta. */}
      <span className={`flex flex-1 flex-col justify-between gap-2 px-3 py-3 ${activo ? "bg-azul/5" : "bg-white"}`}>
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate">
          {urgente && <PuntoUrgente />}
          {label}
        </span>
        <span>
          <span className="flex items-end justify-between gap-2">
            <span className={`tnum text-[1.75rem] font-bold leading-none ${COLOR_TEXTO_MINI[accent]}`}>{valor}</span>
            <span className={`tnum shrink-0 rounded-full bg-current/10 px-1.5 py-0.5 text-[10px] font-bold ${COLOR_TEXTO_MINI[accent]}`}>{pct}%</span>
          </span>
          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-line">
            <span className={`block h-full transition-[width] ${COLOR_BARRA_MINI[accent]}`} style={{ width: `${pct}%` }} />
          </span>
        </span>
      </span>
    </button>
  );
}

// Caja chica de "semáforo" (conteo por etapa/resultado), clickeable como
// filtro — mismo patrón que TarjetaOperador.
function MiniStat({ label, valor, accent, activo, onClick }: {
  label: string; valor: number; accent: keyof typeof COLOR_TEXTO_MINI; activo: boolean; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`relative overflow-hidden p-3 pl-4 text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:shadow-sm ${
        activo ? "rounded-lg border border-azul bg-azul/5" : `rounded-lg border border-line bg-white hover:border-azul/30`
      }`}
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${COLOR_BARRA_MINI[accent]}`} />
      <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate">{label}</p>
      <p className={`tnum text-xl font-bold ${COLOR_TEXTO_MINI[accent]}`}>{valor}</p>
    </button>
  );
}

function TarjetaOperador({ nombre, total, pendientes, resueltos, vencidos, activo, onClick }: {
  nombre: string; total: number; pendientes: number; resueltos: number; vencidos: number; activo: boolean; onClick: () => void;
}) {
  const pctResuelto = total === 0 ? 0 : Math.round((resueltos / total) * 100);
  return (
    <button
      onClick={onClick}
      className={`group flex rounded-lg border bg-white text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:shadow-sm ${
        activo ? "border-azul" : "border-line hover:border-azul/30"
      }`}
    >
      {/* Sin overflow-hidden en el contenedor (recorta la cinta si el nombre
          no entra en la altura de la fila — ver el comentario en `cinta`,
          en lib/ui.ts) — el redondeo va directo en la cinta para que igual
          se vea prolijo contra el borde. */}
      <span className={`w-6 rounded-l-lg py-2 text-[9px] ${cinta}`} style={{ background: colorPorTexto(nombre) }} title={nombre}>
        <span className={cintaTexto}>{nombre}</span>
      </span>
      <div className={`min-w-0 flex-1 rounded-r-lg p-3 ${activo ? "bg-azul/5" : "bg-white"}`}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-ink" title={nombre}>{nombre}</span>
          {vencidos > 0 && (
            <span className="shrink-0 rounded-full bg-fraude/10 px-1.5 py-0.5 text-[10px] font-semibold text-fraude">
              {vencidos} venc.
            </span>
          )}
        </div>
        <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-line">
          <div className="h-full bg-ok transition-[width]" style={{ width: `${pctResuelto}%` }} />
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-amber">{pendientes} pendiente{pendientes === 1 ? "" : "s"}</span>
          <span className="text-ok">{resueltos} resuelto{resueltos === 1 ? "" : "s"}</span>
        </div>
      </div>
    </button>
  );
}

function Select({ value, onChange, placeholder, opciones }: {
  value: string; onChange: (v: string) => void; placeholder: string; opciones: { value: string; label: string }[];
}) {
  return (
    <SelectShell>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        title={placeholder}
        className={`${selectCampo} ${value ? "border-azul/30 bg-azul/5 font-medium text-ink" : ""}`}
      >
        <option value="">Todos — {placeholder}</option>
        {opciones.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </SelectShell>
  );
}

// "Cartel" de una línea con el estado de contacto del caso, para que el
// admin vea de un vistazo — sin entrar al caso — quién lo contactó, cuándo
// es la entrevista y si el plazo de 48hs está vencido o por vencer. Dario
// lo pidió explícitamente en este formato: "CONTACTADO POR LUCIA: ENTREVISTA
// 01/09/2026 A LAS 14:00HS, VENCE EN 48HS".
function formatearFechaHora(fecha: string | Date | null): string {
  if (!fecha) return "";
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return "";
  const fechaTxt = d.toLocaleDateString("es-AR");
  const horaTxt = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${fechaTxt} a las ${horaTxt}hs`;
}

// 4 puntitos (relleno = paso ya alcanzado) que calcan el mismo orden del
// wizard del operador (recibido → contacto → entrevista → informe) — de un
// vistazo en el tablero, sin entrar al caso.
function MiniProgresoPasos({ etapaContacto }: { etapaContacto: string | null }) {
  const paso = !etapaContacto ? 1
    : etapaContacto === "contacto_fallido" || etapaContacto === "contactado" ? 2
    : etapaContacto === "entrevista_pactada" ? 3
    : 4; // informe_enviado
  return (
    <span className="flex items-center gap-0.5" title={`Paso ${paso} de 4 del wizard`}>
      {[1, 2, 3, 4].map(i => (
        <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= paso ? "bg-azul" : "bg-line"}`} />
      ))}
    </span>
  );
}

function CartelEtapa({ s }: { s: SiniestroRow }) {
  const operador = (s.operador ?? "sin operador").toUpperCase();
  const plazo = plazoInforme(s.etapaContacto, s.fechaEntrevista);

  let texto: string | null = null;
  let color = "text-slate bg-line/50";

  if (s.derivadoAdmin) {
    // Prioridad sobre el resto: el operador ya dio por terminada su parte y
    // te devolvió el trámite explícitamente — es más específico que un
    // "contacto_fallido" genérico (ese puede ser solo un reintento en curso).
    texto = `DERIVADO AL ADMIN POR ${operador}${s.motivoContacto ? `: ${s.motivoContacto}` : ""}`;
    color = "text-fraude bg-fraude/10";
  } else if (s.etapaContacto === "contacto_fallido") {
    texto = `SIN CONTACTAR — ${operador}${s.motivoContacto ? `: ${s.motivoContacto}` : ""}`;
    color = "text-fraude bg-fraude/10";
  } else if (s.etapaContacto === "entrevista_pactada" && s.fechaEntrevista) {
    const plazoTxt = plazo === "vencido" ? "vencido — más de 48hs sin informe" : plazo === "atencion" ? "vence pronto (48hs)" : "en plazo (48hs)";
    texto = `CONTACTADO POR ${operador}: ENTREVISTA ${formatearFechaHora(s.fechaEntrevista).toUpperCase()} — ${plazoTxt.toUpperCase()}`;
    color = plazo === "vencido" ? "text-fraude bg-fraude/10" : plazo === "atencion" ? "text-amber bg-amber/10" : "text-ok bg-ok/10";
  } else if (s.etapaContacto === "contactado") {
    texto = `CONTACTADO POR ${operador}`;
    color = "text-ok bg-ok/10";
  } else if (s.etapaContacto === "informe_enviado") {
    texto = `INFORME ENVIADO POR ${operador}`;
    color = "text-ok bg-ok/10";
  }

  if (!texto) return null;
  return (
    <p className={`mt-2 truncate rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${color}`} title={texto}>
      {texto}
    </p>
  );
}

function Tabla({ rows, esAdmin, elegidos, onElegir }: { rows: SiniestroRow[]; esAdmin: boolean; elegidos?: Set<string>; onElegir?: (id: string) => void }) {
  return (
    <div className="space-y-2">
      {rows.map(s => {
        const conCasilla = esAdmin && onElegir;
        const dias = s.fechaLimite ? Math.ceil((new Date(s.fechaLimite).getTime() - Date.now()) / 86400000) : null;
        const venceColor = dias === null ? "text-slate" : dias < 0 ? "text-fraude" : dias <= 3 ? "text-amber" : "text-slate";
        const venceTexto = dias === null ? "Sin vencimiento" : dias < 0 ? `Vencido hace ${Math.abs(dias)}d` : `Vence en ${dias}d`;
        const compania = s.compania ?? "Sin compañía";
        // La cinta vertical va por operador (no por aseguradora): a Dario le
        // sirve más ver de un vistazo quién lleva cada caso; la aseguradora
        // pasa al renglón de abajo, junto con asegurado/DNI/tipo.
        const operadorRibbon = s.operador ?? "Sin operador";
        return (
          <div key={s.id} className="flex items-stretch gap-2">
          {conCasilla && (
            <label className="flex w-6 shrink-0 cursor-pointer items-center justify-center" title="Elegir para generar informes en tanda">
              <input type="checkbox" checked={elegidos?.has(s.id) ?? false} onChange={() => onElegir!(s.id)} className="h-4 w-4 accent-azul" />
            </label>
          )}
          <a
            href={`/siniestros/${s.id}`}
            className={`group flex min-w-0 flex-1 ${tarjetaClickeable}`}
          >
            {/* Sin overflow-hidden acá (recorta la cinta si el nombre no
                entra en la altura de la fila) — el redondeo va directo en
                la cinta y en el bloque de contenido para que la tarjeta
                siga viéndose prolija. */}
            <span className={`w-7 rounded-l-xl py-3 text-[10px] ${cinta}`} style={{ background: colorPorTexto(operadorRibbon) }} title={operadorRibbon}>
              <span className={cintaTexto}>{operadorRibbon}</span>
            </span>
            <div className="min-w-0 flex-1 rounded-r-xl bg-white p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-mono text-base font-bold text-ink">
                    #{s.numeroGestion ?? s.nroSiniestro ?? "—"}
                    <RubroChip rubro={rubroDeTipo(s.tipo)} chico />
                  </p>
                  <p className="truncate text-sm text-slate">
                    {s.asegurado ?? "—"} · {s.dni ?? "—"} · {s.tipo ?? "—"} · {compania}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <EstadoBadge estado={s.estado} />
                  <EtapaContactoBadge etapaContacto={s.etapaContacto} fechaEntrevista={s.fechaEntrevista} />
                  {/* Para el admin: en qué de los 4 pasos del wizard del
                      operador está el caso, sin tener que entrar a mirar —
                      mismo orden que caso-wizard.tsx (recibido → contacto →
                      entrevista → informe). */}
                  {esAdmin && <MiniProgresoPasos etapaContacto={s.etapaContacto} />}
                </div>
              </div>
              {esAdmin && <CartelEtapa s={s} />}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line pt-2">
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-ok transition group-hover:gap-1.5">
                  Abrir caso
                  <svg viewBox="0 0 20 20" fill="none" className="h-3 w-3">
                    <path d="M7.5 4.5L13 10l-5.5 5.5" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className={`flex items-center gap-3 text-xs font-medium ${venceColor}`}>
                  {venceTexto}
                  {esAdmin && <span className="tnum text-ink">{formatARS(s.facturar)}</span>}
                </span>
              </div>
            </div>
          </a>
          </div>
        );
      })}
    </div>
  );
}
