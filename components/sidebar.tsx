"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { etiquetaRol } from "@/lib/roles";
import { colorPorTexto } from "@/lib/ui";
import { instalarCapturaErrores } from "@/lib/errores-navegador";
import { ReportarProblema } from "@/components/reportar-problema";

// "quick" distingue entre los dos accesos directos a /panel: Tablero abre en
// la bandeja de hoy, Cerrados manda directo a la pestaña de casos cerrados
// (mismo query param que ya lee TablaSiniestros al montar). undefined = sin
// query — cualquier otra pestaña activada a mano no rompe el resaltado.
// "enBarraInferior": los 2-3 accesos que van también en la barra fija de
// abajo en mobile (ver más abajo) — el resto (Usuarios/Mail/Importar caso)
// queda solo en el drawer completo, se abre con "Más".
const NAV = [
  // CRMgestion: los mensajes van primero (es la pantalla de trabajo del admin).
  { href: "/whatsapp", label: "WhatsApp", icon: IconChat, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: true },
  // "Para hoy": lo que necesita acción del admin ya (y su pantalla de entrada).
  { href: "/admin/hoy", label: "Para hoy", icon: IconHoy, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: true },
  { href: "/panel", label: "Tablero", icon: IconGrid, soloAdmin: false, quick: undefined as string | undefined, enBarraInferior: true },
  { href: "/pipeline", label: "Pipeline", icon: IconColumnas, soloAdmin: false, quick: undefined as string | undefined, enBarraInferior: true },
  { href: "/admin/operadores", label: "Panel de operadores", icon: IconOperadores, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/base", label: "Base de datos", icon: IconTabla, soloAdmin: false, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/panel?quick=cerrados", label: "Cerrados", icon: IconArchive, soloAdmin: false, quick: "cerrados", enBarraInferior: true },
  { href: "/admin/metricas", label: "Métricas", icon: IconMetricas, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/admin/ranking", label: "Ranking", icon: IconTrophy, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/admin/usuarios", label: "Usuarios", icon: IconUsers, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/admin/mail", label: "Mail", icon: IconMail, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/admin/importar-caso", label: "Importar caso", icon: IconUpload, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
  { href: "/admin/importar-planilla", label: "Importar planilla", icon: IconUpload, soloAdmin: true, quick: undefined as string | undefined, enBarraInferior: false },
];

export function Sidebar({ nombre, rol, derivados = 0, colapsado = false, onToggleColapsado }: {
  nombre: string;
  rol: string;
  derivados?: number;
  colapsado?: boolean;
  onToggleColapsado?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const quickActual = searchParams.get("quick") ?? undefined;
  const [abierto, setAbierto] = useState(false);
  const [reportando, setReportando] = useState(false);
  const esAdmin = rol === "admin";

  // Junta los errores de JavaScript desde que se abre el CRM, para que el
  // reporte de problemas los pueda mandar.
  useEffect(() => { instalarCapturaErrores(); }, []);

  function esActivo(item: (typeof NAV)[number]) {
    return item.href.startsWith("/panel")
      ? pathname === "/panel" && quickActual === item.quick
      : pathname === item.href || pathname.startsWith(item.href);
  }

  // Los textos usan md:hidden condicionado a "colapsado" (en vez de sacarlos
  // del DOM) para que solo se oculten en la sidebar fija de desktop: el
  // drawer de mobile, que reusa este mismo bloque, siempre muestra todo.
  const ocultarEnDesktop = colapsado ? "md:hidden" : "";

  const contenido = (
    <>
      <div className={`flex items-center gap-2 px-5 pb-4 pt-5 ${colapsado ? "md:justify-center md:px-0" : ""}`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amarillo text-sm font-bold text-ink shadow-sm">IDR</span>
        <span className={`text-sm font-semibold uppercase tracking-[0.15em] text-paper ${ocultarEnDesktop}`}>Gestión</span>
      </div>

      {onToggleColapsado && (
        <button
          onClick={onToggleColapsado}
          title={colapsado ? "Expandir menú" : "Colapsar menú"}
          className="mx-3 mb-3 hidden items-center justify-center rounded-md border border-white/10 py-1.5 text-paper/60 transition hover:bg-white/5 hover:text-paper md:flex"
        >
          <IconChevron colapsado={colapsado} />
        </button>
      )}

      <nav className="flex-1 space-y-1 px-3">
        {NAV.filter(item => !item.soloAdmin || esAdmin).map(item => {
          const activo = item.href.startsWith("/panel")
            ? pathname === "/panel" && quickActual === item.quick
            : pathname === item.href || pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <a
              key={item.href}
              href={item.href}
              title={item.label}
              className={`group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition duration-150 ${
                colapsado ? "md:justify-center md:px-0" : ""
              } ${activo ? "bg-white/10 text-paper" : "text-paper/60 hover:bg-white/5 hover:text-paper"}`}
            >
              {activo && <span className="absolute -left-3 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-amarillo transition-all duration-200" />}
              <span className="flex shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"><Icon /></span>
              <span className={`flex-1 ${ocultarEnDesktop}`}>{item.label}</span>
              {item.href === "/panel" && derivados > 0 && (
                <span
                  title={`${derivados} caso${derivados === 1 ? "" : "s"} derivado${derivados === 1 ? "" : "s"} sin contactar`}
                  className={`flex h-4 min-w-[1rem] shrink-0 items-center justify-center rounded-full bg-fraude px-1 text-[9px] font-bold text-white ${colapsado ? "md:absolute md:-right-0.5 md:-top-0.5" : ""}`}
                >
                  {derivados}
                </span>
              )}
            </a>
          );
        })}
      </nav>

      <div className="border-t border-white/10 px-3 py-4">
        <div className={`mb-3 flex items-center gap-2.5 px-2 ${colapsado ? "md:justify-center md:px-0" : ""}`}>
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ background: colorPorTexto(nombre) }}
            title={nombre}
          >
            {(nombre.trim()[0] ?? "?").toUpperCase()}
          </span>
          <div className={`min-w-0 ${ocultarEnDesktop}`}>
            <p className="truncate text-sm font-medium text-paper">{nombre}</p>
            <p className="text-xs uppercase tracking-wide text-paper/50">{etiquetaRol(rol)}</p>
          </div>
        </div>
        {esAdmin && (
          <button
            onClick={() => setReportando(true)}
            title="Reportar un problema"
            className={`mb-1 flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-xs text-paper/40 transition hover:bg-white/5 hover:text-paper ${
              colapsado ? "md:justify-center md:px-0" : ""
            }`}
          >
            <span aria-hidden className="w-4 text-center">?</span>
            <span className={ocultarEnDesktop}>Reportar un problema</span>
          </button>
        )}
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          title="Cerrar sesión"
          className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-paper/60 transition hover:bg-white/5 hover:text-paper ${
            colapsado ? "md:justify-center md:px-0" : ""
          }`}
        >
          <IconLogout />
          <span className={ocultarEnDesktop}>Cerrar sesión</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile: barra superior con botón hamburguesa */}
      <div className="flex items-center justify-between border-b border-line bg-azul px-4 py-3 md:hidden">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded bg-amarillo text-xs font-bold text-ink">IDR</span>
          <span className="text-xs font-semibold uppercase tracking-[0.15em] text-paper">Gestión</span>
        </div>
        <button onClick={() => setAbierto(true)} aria-label="Abrir menú" className="text-paper">
          <IconMenu />
        </button>
      </div>

      {/* Sidebar fija en desktop */}
      <aside className={`hidden md:fixed md:inset-y-0 md:left-0 md:flex md:flex-col md:bg-azul md:transition-[width] md:duration-200 ${
        colapsado ? "md:w-16" : "md:w-56"
      }`}>
        {contenido}
      </aside>

      {reportando && <ReportarProblema onCerrar={() => setReportando(false)} />}

      {/* Drawer en mobile */}
      {abierto && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-azul/60" onClick={() => setAbierto(false)} />
          <aside className="relative flex h-full w-64 flex-col bg-azul" onClick={() => setAbierto(false)}>
            {contenido}
          </aside>
        </div>
      )}

      {/* Barra de navegación inferior en mobile — el pulgar llega natural
          acá abajo (mismo motivo por el que WhatsApp/Instagram la usan en
          vez de un menú hamburguesa como único acceso). El hamburguesa de
          arriba sigue estando para lo que no entra acá — "Más" abre el
          mismo drawer completo (Usuarios/Mail/Importar caso, cerrar sesión).
          safe-area-inset-bottom: para no quedar debajo de la barra de
          gestos/home indicator en celulares con pantalla sin bordes. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-line bg-white/95 backdrop-blur-md shadow-[0_-2px_12px_rgba(20,24,31,.08)] md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {NAV.filter(item => item.enBarraInferior && (!item.soloAdmin || esAdmin)).map(item => {
          const activo = esActivo(item);
          const Icon = item.icon;
          return (
            <a
              key={item.href}
              href={item.href}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition ${
                activo ? "text-azul" : "text-slate"
              }`}
            >
              {item.href === "/panel" && derivados > 0 && (
                <span className="absolute right-[28%] top-1.5 h-2 w-2 rounded-full border-2 border-white bg-fraude" />
              )}
              <Icon />
              {item.label}
            </a>
          );
        })}
        <button
          onClick={() => setAbierto(true)}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-slate"
        >
          <IconMore />
          Más
        </button>
      </nav>
    </>
  );
}

function IconChevron({ colapsado }: { colapsado: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className={`shrink-0 transition-transform ${colapsado ? "rotate-180" : ""}`}>
      <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function IconMetricas() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><path d="M1.5 14.5h13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M3 11.5l3.5-4 3 2.5L14 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/><circle cx="14" cy="4" r="1.2" fill="currentColor"/></svg>;
}
function IconHoy() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1.5" y="2.5" width="13" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 6h13M5 1v3M11 1v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M5.5 10l1.8 1.8L10.8 8.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function IconGrid() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1" y="1" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="9" y="1" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="1" y="9" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="9" y="9" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4"/></svg>;
}
function IconColumnas() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1.2" y="2" width="3.6" height="12" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="6.2" y="2" width="3.6" height="8" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="11.2" y="2" width="3.6" height="5" rx="1" stroke="currentColor" strokeWidth="1.4"/></svg>;
}
function IconOperadores() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><circle cx="5" cy="4.5" r="2" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 11c0-2 1.6-3.3 3.5-3.3S8.5 9 8.5 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M10 4h5M10 7h5M10 10h5M1.5 14h13.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>;
}
function IconTabla() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1.5" y="2" width="13" height="12" rx="1.3" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 6h13M1.5 10h13M6 6v8" stroke="currentColor" strokeWidth="1.4"/></svg>;
}
function IconChat() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><path d="M2 13.5l1-3A5.8 5.8 0 012.2 8 5.8 5.8 0 118 13.8a5.9 5.9 0 01-2.6-.6L2 13.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg>;
}
function IconArchive() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1.5" y="2" width="13" height="3.2" rx="0.8" stroke="currentColor" strokeWidth="1.4"/><path d="M2.3 5.2v7.3a1.5 1.5 0 001.5 1.5h8.4a1.5 1.5 0 001.5-1.5V5.2" stroke="currentColor" strokeWidth="1.4"/><path d="M6.2 8.3h3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>;
}
function IconTrophy() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><path d="M5 2h6v4a3 3 0 01-6 0V2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/><path d="M5 3H2.5v1.2A2.3 2.3 0 005 6.3M11 3h2.5v1.2A2.3 2.3 0 0111 6.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M8 9v2.5M6 14h4M6.5 11.5h3l.4 1.3a1 1 0 01-1 1.2h-1.8a1 1 0 01-1-1.2l.4-1.3z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg>;
}
function IconUsers() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><circle cx="6" cy="5" r="2.3" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 14c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><circle cx="12" cy="5.5" r="1.8" stroke="currentColor" strokeWidth="1.3"/><path d="M10.5 8.2c1.9.2 3.5 1.5 3.5 3.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>;
}
function IconMail() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><rect x="1.5" y="3" width="13" height="10" rx="1.3" stroke="currentColor" strokeWidth="1.4"/><path d="M2 4l6 5 6-5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function IconUpload() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><path d="M8 10.5V2M8 2L4.5 5.5M8 2l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/><path d="M2 11v1.5a1.5 1.5 0 001.5 1.5h9a1.5 1.5 0 001.5-1.5V11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>;
}
function IconLogout() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><path d="M6 14H3.5A1.5 1.5 0 012 12.5v-9A1.5 1.5 0 013.5 2H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M10.5 11l3-3-3-3M13 8H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function IconMenu() {
  return <svg width="20" height="20" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;
}
function IconMore() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0"><circle cx="3" cy="8" r="1.3" fill="currentColor"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="13" cy="8" r="1.3" fill="currentColor"/></svg>;
}
