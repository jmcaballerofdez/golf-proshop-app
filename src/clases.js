// CLASES PENDIENTES DE LA AGENDA — cobro desde el Proshop sin duplicar.
//
// Academia guarda todo en el documento academia/datos:
//   agendaAdultos → las clases (id, fecha, hora, tipo, titulo, alumnoIds…)
//   cobros        → lo que debe o ha pagado cada alumno (claseId = clase de la agenda)
//   ingresos      → el dinero cobrado (cobroId = cobro que paga). Finanzas lee de aquí.
// Una clase se identifica por alumno + clase de la agenda (o su fecha): con un pago, no admite otro.
// Las reglas de qué se debe son las mismas que en golf-academia-app (pendientesTodos, claseAlumnos, cfgCurso).
// Funciones puras: reciben los datos y devuelven los cambios, para usarlas dentro de una transacción.

export const CATEGORIA_CLASES = "Cursos y grupos";
const clave = (t) => String(t || "").trim().toLowerCase();
const num = (v) => Number(String(v ?? "").replace(",", ".")) || 0;
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const dia = (f) => String(f || "").split("-").reverse().join("/");
const importeDe = (i) => Number(i.importeTotal ?? i.importeBase ?? 0);

export function esAdulto(a, hoy) {
  if (a?.tipoForzado) return a.tipoForzado === "adultos";
  if (/^\d{4}-\d{2}-\d{2}/.test(a?.fechaNacimiento || "")) {
    const n = a.fechaNacimiento.slice(0, 10);
    return Number(hoy.slice(0, 4)) - Number(n.slice(0, 4)) - (hoy.slice(5) < n.slice(5) ? 1 : 0) >= 18;
  }
  return a?.tipoEscuela === "adultos";
}

function alumnosDeClase(e, d, hoy) {
  const g = d.agendaGrupos || {}, k = clave(e.titulo);
  let ids = (k && g[k]) || e.alumnoIds || [];
  if (e.excluidos?.length) ids = ids.filter((x) => !e.excluidos.includes(x));
  if (e.tipo === "escuela") ids = ids.filter((x) => !esAdulto((d.alumnos || []).find((a) => a.id === x), hoy));
  return ids;
}

// Los grupos infantiles los cobra el club, salvo los marcados en Academia para cobrarlos José.
function escuelaCobraJose(e, d) {
  const gs = d.gruposCurso || [], auto = String(e.id || "").match(/^auto-(.+)-\d{4}-\d{2}-\d{2}$/);
  const g = gs.find((x) => (e.infId ? x.id === e.infId : auto ? x.id === auto[1] : clave(x.nombre) === clave(e.titulo)));
  return !!(g && d.cobrosGrupos?.["inf:" + g.id]?.incluir);
}

const cfgCurso = (d, k) => ({ ...(k.startsWith("curso hcp") ? { importe: "164.95", importeAlt: "174.95", modo: "unico" } : {}), ...(d.cobrosGrupos?.[k] || {}) });
const esCursoUnico = (e, d) => e.tipo === "curso" && (cfgCurso(d, clave(e.titulo)).modo || "unico") === "unico";

// Cobros actuales y los archivados al «poner a cero» en Academia: una clase antigua pagada sigue pagada.
function todosLosCobros(d) {
  const ids = new Set((d.cobros || []).map((c) => c.id));
  return [...(d.cobros || []), ...(d.archivoFinanzas || []).flatMap((a) => a.cobros || []).filter((c) => !ids.has(c.id))];
}

// Desde cuándo se avisa de clases y cursos sin nada anotado (lo mismo que hace Academia).
const desdeSinAnotar = (d) => [...(d.archivoFinanzas || []).map((a) => a.corte || ""), "2026-11-01"].sort().pop();
// Se pueden cobrar por adelantado las clases de las dos semanas siguientes.
export const sumarDias = (f, n) => new Date(Date.parse(f + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const DIAS_ADELANTO = 14;

// Lo que debe un alumno: [{ clave, cobroId?, claseId?, grupoKey, concepto, titulo, fecha, importe, importeAlt }]
export function pendientesDeAlumno(d, alumnoId, hoy, hasta = sumarDias(hoy, DIAS_ADELANTO)) {
  if (!alumnoId) return [];
  const suyos = todosLosCobros(d).filter((c) => c.alumnoId === alumnoId);
  const agenda = (d.agendaAdultos || []).filter((e) => !e.cancelada && !e.auto && e.tipo !== "personal");
  const porId = new Map(agenda.map((e) => [e.id, e]));
  const hueco = (e) => `${e.fecha} ${e.hora || e.id}`; // misma fecha y hora = la misma clase, aunque esté repetida en la agenda
  const pagadas = new Set(suyos.filter((c) => c.estado === "pagado" && porId.has(c.claseId)).map((c) => hueco(porId.get(c.claseId))));
  const items = [], puestas = new Set();

  for (const c of d.cobros || []) {
    if (c.alumnoId !== alumnoId || c.estado === "pagado" || !(num(c.importe) > 0)) continue;
    const e = porId.get(c.claseId);
    if (e) {
      if (pagadas.has(hueco(e)) || puestas.has(hueco(e))) continue;
      puestas.add(hueco(e));
    }
    const cfg = cfgCurso(d, c.grupoKey || "");
    const alt = !c.claseId && !c.periodo && num(cfg.importeAlt) && num(c.importe) === num(cfg.importe) ? num(cfg.importeAlt) : 0;
    items.push({ clave: "cobro:" + c.id, cobroId: c.id, claseId: c.claseId || "", grupoKey: c.grupoKey || "", concepto: c.concepto || "Cobro",
      titulo: String(c.concepto || "Cobro").split(" · clase del ")[0], fecha: e?.fecha || c.vence || c.fechaEmision || "", importe: num(c.importe), importeAlt: alt });
  }

  for (const e of agenda) {
    if (!alumnosDeClase(e, d, hoy).includes(alumnoId)) continue;
    const k = clave(e.titulo);
    if (esCursoUnico(e, d)) {
      // Curso de pago único: se debe una vez, no por clase.
      if (puestas.has("curso " + k)) continue;
      puestas.add("curso " + k);
      if (suyos.some((c) => c.grupoKey === k && !c.claseId && !c.periodo)) continue;
      const cfg = cfgCurso(d, k);
      const fechas = agenda.filter((x) => x.tipo === "curso" && clave(x.titulo) === k).map((x) => x.fecha).sort(), primera = fechas[0];
      if (num(cfg.importe) > 0 && fechas.at(-1) >= desdeSinAnotar(d)) items.push({ clave: "curso:" + k, claseId: "", grupoKey: k, concepto: e.titulo.trim(), titulo: e.titulo.trim(), fecha: primera, importe: num(cfg.importe), importeAlt: num(cfg.importeAlt) });
      continue;
    }
    if (e.fecha > hasta || pagadas.has(hueco(e)) || puestas.has(hueco(e))) continue;
    if (e.tipo === "escuela" && !escuelaCobraJose(e, d)) continue;
    const grupoKey = e.tipo === "individual" ? "ind" : k, cfg = d.cobrosGrupos?.[grupoKey] || {};
    if (!["individual", "curso", "grupo", "escuela"].includes(e.tipo) && !cfg.incluir) continue;
    if (suyos.some((c) => c.claseId === e.id)) continue;
    const ultimo = suyos.filter((c) => c.claseId && c.grupoKey === grupoKey && num(c.importe) > 0).sort((a, b) => (b.fechaEmision || "").localeCompare(a.fechaEmision || ""))[0];
    const importe = num(ultimo ? ultimo.importe : cfg.importe);
    if (!importe && e.fecha < desdeSinAnotar(d)) continue;
    puestas.add(hueco(e));
    const titulo = e.titulo || "Clase individual";
    // Sin precio conocido sale con importe 0: hay que escribirlo al cobrar.
    items.push({ clave: "clase:" + e.id, claseId: e.id, grupoKey, concepto: `${titulo} · clase del ${e.fecha}`, titulo, fecha: e.fecha, importe, importeAlt: 0 });
  }
  return items.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export const precioPendiente = (p, metodo) => (metodo !== "Efectivo" && p.importeAlt > 0 ? p.importeAlt : p.importe);

const mismoAlumno = (i, id, nombre) => (id && i.alumnoId ? i.alumnoId === id : !!clave(nombre) && clave(i.alumnoNombre) === clave(nombre));

// Cobros hechos en el Proshop sin decir a qué clase correspondían.
export const cobrosSinEnlazar = (d, alumnoId) => (d.ingresos || []).filter((i) => i.origen === "proshop" && !i.cobroId && alumnoId && i.alumnoId === alumnoId && importeDe(i) > 0);

const conCategoria = (d) => {
  const cats = d.categoriasIngreso || [];
  return cats.some((x) => (x.nombre || x) === CATEGORIA_CLASES) ? {} : { categoriasIngreso: [...cats, { nombre: CATEGORIA_CLASES, precio: 0 }] };
};

function buscarPendiente(d, alumnoId, claveP, hoy) {
  const p = pendientesDeAlumno(d, alumnoId, hoy).find((x) => x.clave === claveP);
  if (!p) throw new Error("Esa clase ya está cobrada o ha cambiado en la agenda. No se ha cobrado nada.");
  return p;
}

// Marca como pagado un pendiente (creando su cobro si la agenda aún no lo tenía).
function pagar(cobros, p, alumnoId, pago, cobroId, hoy) {
  if (p.cobroId) return cobros.map((c) => (c.id === p.cobroId ? { ...c, ...pago, estado: "pagado", importeAntes: c.importe } : c));
  return [...cobros, { id: cobroId, grupoKey: p.grupoKey, alumnoId, concepto: p.concepto, periodo: p.claseId ? p.fecha : "", ...(p.claseId ? { claseId: p.claseId } : {}),
    fechaEmision: hoy, vence: p.fecha, creadoEn: "proshop", ...pago, estado: "pagado" }];
}

// lineas: [{ clave, importe }]. Todo o nada: si una ya está cobrada, no se cobra ninguna.
export function cobrarPendientes(d, { alumno, lineas, metodo, fecha, hoy, nota = "", cobradoPor = "", ahora, nuevoId }) {
  let cobros = d.cobros || [];
  const nuevos = [];
  if (new Set(lineas.map((l) => l.clave)).size !== lineas.length || !lineas.length) throw new Error("Elige qué clases se cobran.");
  for (const l of lineas) {
    const p = buscarPendiente(d, alumno.id, l.clave, hoy), total = r2(l.importe);
    if (!(total > 0)) throw new Error(`Falta el importe de «${p.titulo}».`);
    const id = "ps-" + nuevoId(), cobroId = p.cobroId || "psc-" + nuevoId(), base = r2(total / 1.21);
    nuevos.push({ id, fecha, categoria: CATEGORIA_CLASES, concepto: `${p.concepto} — ${alumno.nombre}`, alumnoId: alumno.id, alumnoNombre: alumno.nombre,
      importeBase: base, ivaPct: 21, ivaImporte: r2(total - base), retencionPct: 0, retencionImporte: 0, importeTotal: total, metodo,
      cobroId, ...(p.claseId ? { claseId: p.claseId, fechaClase: p.fecha } : {}), origen: "proshop", tipoClase: p.titulo, numClases: p.claseId ? 1 : "", nota, cobradoPor, cobradoEn: ahora });
    cobros = pagar(cobros, p, alumno.id, { importe: total, fechaPago: fecha, metodo, ingresoId: id }, cobroId, hoy);
  }
  return { cobros, ingresos: [...(d.ingresos || []), ...nuevos], ...conCategoria(d) };
}

// La clase ya se había pagado en el Proshop sin enlazar: se marca pagada con ese mismo cobro, sin dinero nuevo.
export function enlazarPagado(d, { alumnoId, clave: claveP, ingresoId, hoy, nuevoId }) {
  const p = buscarPendiente(d, alumnoId, claveP, hoy);
  const ing = cobrosSinEnlazar(d, alumnoId).find((i) => i.id === ingresoId);
  if (!ing) throw new Error("Ese cobro ya está enlazado con otra clase.");
  const cobroId = p.cobroId || "psc-" + nuevoId();
  return {
    cobros: pagar(d.cobros || [], p, alumnoId, { importe: importeDe(ing), fechaPago: ing.fecha, metodo: ing.metodo || "", ingresoId }, cobroId, hoy),
    ingresos: d.ingresos.map((i) => (i.id === ingresoId ? { ...i, cobroId, enlazado: true, ...(p.claseId ? { claseId: p.claseId, fechaClase: p.fecha } : {}) } : i)),
  };
}

// Cobro de algo que no está en la agenda. No deja repetir la misma clase (alumno + tipo + fecha de la clase).
export function cobrarSuelto(d, ing) {
  const deEseDia = (i) => (i.fechaClase || i.fecha) === (ing.fechaClase || ing.fecha);
  const rep = (d.ingresos || []).find((i) => importeDe(i) > 0 && mismoAlumno(i, ing.alumnoId, ing.alumnoNombre) && deEseDia(i)
    && (i.tipoClaseId === ing.tipoClaseId && !!i.tipoClaseId || (Number(ing.numClases) === 1 && !!i.claseId)));
  if (rep) throw new Error(`${ing.alumnoNombre} ya tiene cobrada esa clase del ${dia(ing.fechaClase || ing.fecha)} (${rep.concepto}). No se ha cobrado nada.`);
  if (Number(ing.numClases) === 1 && ing.alumnoId) {
    const agenda = new Map((d.agendaAdultos || []).map((e) => [e.id, e]));
    const pagada = todosLosCobros(d).find((c) => c.alumnoId === ing.alumnoId && c.estado === "pagado" && c.claseId && (agenda.get(c.claseId)?.fecha || c.periodo) === ing.fechaClase);
    if (pagada) throw new Error(`${ing.alumnoNombre} ya tiene pagada la clase del ${dia(ing.fechaClase)} en la agenda. No se ha cobrado nada.`);
    const debe = pendientesDeAlumno(d, ing.alumnoId, ing.fecha, ing.fechaClase).find((p) => p.claseId && p.fecha === ing.fechaClase);
    if (debe) throw new Error(`La clase del ${dia(ing.fechaClase)} está en la agenda sin cobrar: cóbrala desde la lista de pendientes (sale desde dos semanas antes).`);
  }
  return { ingresos: [...(d.ingresos || []), ing], ...conCategoria(d) };
}

// Anular un cobro del Proshop: se quita el ingreso y la clase vuelve a quedar pendiente en la agenda.
export function anularCobro(d, id) {
  const ing = (d.ingresos || []).find((i) => i.id === id && i.origen === "proshop");
  if (!ing) return null;
  const upd = { ingresos: d.ingresos.filter((i) => i !== ing) };
  if (ing.cobroId) upd.cobros = (d.cobros || []).flatMap((c) => {
    if (c.id !== ing.cobroId || (c.ingresoId && c.ingresoId !== id)) return [c];
    if (c.creadoEn === "proshop") return [];
    const { fechaPago, ingresoId, metodo, importeAntes, ...resto } = c;
    return [{ ...resto, estado: "pendiente", importe: importeAntes ?? c.importe }];
  });
  return upd;
}
