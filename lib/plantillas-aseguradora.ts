// Plantillas del mail a la aseguradora, según cómo se cierra el caso. Se
// completan solas con los datos del caso; el admin las puede retocar antes de
// enviar. Sirven en el navegador y en el servidor (sin dependencias).

export type Plantilla = "elevado" | "desiste" | "rechazo" | "ampliacion";

export const PLANTILLAS: { v: Plantilla; t: string }[] = [
  { v: "elevado", t: "Elevado — continuidad del trámite" },
  { v: "desiste", t: "Desiste el asegurado" },
  { v: "rechazo", t: "Rechazo" },
  { v: "ampliacion", t: "Ampliación de investigación" },
];

export const ETIQUETA_RESULTADO: Record<string, string> = {
  sin_fraude: "Sin fraude — continuidad del trámite",
  con_fraude: "Fraude — rechazo",
  posible_fraude: "Posible fraude — ampliación de investigación",
  desistido: "Desistimiento del asegurado",
  rechazo: "Rechazo",
  sin_cobertura: "Sin cobertura — rechazo",
};

export function plantillaDeResultado(resultado: string): Plantilla {
  if (resultado === "desistido") return "desiste";
  if (resultado === "posible_fraude") return "ampliacion";
  if (["con_fraude", "rechazo", "sin_cobertura"].includes(resultado)) return "rechazo";
  return "elevado";
}

export type DatosMail = { nro: string | null; gestion: string | null; asegurado: string | null; faltan?: string[] };

export function cuerpoPlantilla(p: Plantilla, resultado: string, d: DatosMail): string {
  const stro = `el siniestro N° ${d.nro ?? "—"}${d.gestion ? ` (gestión ${d.gestion})` : ""}, asegurado ${d.asegurado || "—"}`;
  const parrafo: Record<Plantilla, string[]> = {
    elevado: [
      `Adjuntamos el informe de investigación y el legajo de ${stro}.`,
      "",
      "Del análisis de la denuncia, la entrevista con el asegurado y la documentación relevada no surgen elementos que permitan sostener un supuesto de fraude, por lo que sugerimos dar continuidad al trámite.",
    ],
    desiste: [
      `Les informamos que en ${stro} el asegurado manifestó su voluntad de desistir del reclamo.`,
      "",
      "Adjuntamos el legajo con la nota de desistimiento y el informe de lo actuado.",
    ],
    rechazo: [
      `Adjuntamos el informe de investigación y el legajo de ${stro}.`,
      "",
      "Del cotejo de la denuncia con lo relevado surgen inconsistencias que se detallan en el informe adjunto, por lo que sugerimos el rechazo del siniestro.",
    ],
    ampliacion: [
      `Adjuntamos el informe de lo actuado hasta el momento en ${stro}.`,
      "",
      "Con la documentación disponible no es posible concluir, por lo que sugerimos ampliar la investigación.",
      ...(d.faltan?.length ? ["", "Para avanzar resta obtener:", ...d.faltan.map(f => `- ${f}`)] : []),
    ],
  };
  return [
    "Buenos días,",
    "",
    ...parrafo[p],
    "",
    `Resolución: ${ETIQUETA_RESULTADO[resultado] ?? resultado}.`,
    "",
    "Quedamos a disposición por cualquier consulta.",
    "",
    "Saludos cordiales,",
    "IDR Gestión",
  ].join("\n");
}
