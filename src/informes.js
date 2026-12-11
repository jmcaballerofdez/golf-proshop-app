// ════════════════════════════════════════════════════════════════════
// INFORMES — cálculos puros (sin Firebase ni React) para poder probarlos.
//
//  · Ventas: se cuentan por la fecha del ticket (creadoEn). Las
//    devoluciones son tickets con importes en negativo, así que restan solas.
//  · Cobros (dinero que entra): por la fecha en que se cobró (pagadoEn si
//    era fiada, si no creadoEn). Lo pagado con bono regalo no es dinero.
//  · Coste y margen: coste guardado en el ticket (costeUnitario) o, si es
//    una venta antigua, el precio de coste actual del producto.
// ════════════════════════════════════════════════════════════════════

export const PENDIENTE = "Pendiente de pago";
export const BONO = "Bono regalo";

const num = (x) => Number(x) || 0;
export const r2 = (n) => Math.round(num(n) * 100) / 100;

export function aFecha(ts) {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts.toDate === "function") return ts.toDate();
  if (typeof ts.seconds === "number") return new Date(ts.seconds * 1000);
  const d = new Date(ts);
  return isNaN(d) ? null : d;
}
export function diaId(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
const inicioDia = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const finDia = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
const desdeId = (id) => { const [y, m, d] = id.split("-").map(Number); return new Date(y, m - 1, d); };

export const PERIODOS = [
  ["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["semana_ant", "Semana pasada"],
  ["mes", "Este mes"], ["mes_ant", "Mes pasado"], ["trimestre", "Este trimestre"], ["anio", "Este año"],
  ["anio_ant", "Año pasado"], ["personalizado", "Elegir fechas"],
];

// Devuelve { desde, hasta } (Date) para un periodo, y el periodo anterior de la misma duración.
export function rangoPeriodo(tipo, hoy = new Date(), desdeTxt = "", hastaTxt = "") {
  const h = inicioDia(hoy);
  let desde, hasta;
  const lunes = (d) => { const x = inicioDia(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  switch (tipo) {
    case "ayer": desde = new Date(h); desde.setDate(h.getDate() - 1); hasta = finDia(desde); break;
    case "semana": desde = lunes(h); hasta = finDia(h); break;
    case "semana_ant": desde = lunes(h); desde.setDate(desde.getDate() - 7); hasta = new Date(desde); hasta.setDate(desde.getDate() + 6); hasta = finDia(hasta); break;
    case "mes": desde = new Date(h.getFullYear(), h.getMonth(), 1); hasta = finDia(h); break;
    case "mes_ant": desde = new Date(h.getFullYear(), h.getMonth() - 1, 1); hasta = finDia(new Date(h.getFullYear(), h.getMonth(), 0)); break;
    case "trimestre": desde = new Date(h.getFullYear(), Math.floor(h.getMonth() / 3) * 3, 1); hasta = finDia(h); break;
    case "anio": desde = new Date(h.getFullYear(), 0, 1); hasta = finDia(h); break;
    case "anio_ant": desde = new Date(h.getFullYear() - 1, 0, 1); hasta = finDia(new Date(h.getFullYear() - 1, 11, 31)); break;
    case "personalizado": {
      desde = desdeTxt ? desdeId(desdeTxt) : new Date(h);
      hasta = finDia(hastaTxt ? desdeId(hastaTxt) : h);
      if (hasta < desde) [desde, hasta] = [inicioDia(hasta), finDia(desde)];
      break;
    }
    default: desde = new Date(h); hasta = finDia(h);
  }
  // Periodo anterior: misma duración justo antes (o mismo tramo del mes/año anterior).
  let antDesde, antHasta;
  if (tipo === "mes" || tipo === "mes_ant") {
    antDesde = new Date(desde.getFullYear(), desde.getMonth() - 1, 1);
    const ultimo = new Date(desde.getFullYear(), desde.getMonth(), 0).getDate();
    antHasta = finDia(new Date(antDesde.getFullYear(), antDesde.getMonth(), Math.min(hasta.getDate(), ultimo)));
  } else if (tipo === "anio" || tipo === "anio_ant") {
    antDesde = new Date(desde.getFullYear() - 1, 0, 1);
    antHasta = finDia(new Date(hasta.getFullYear() - 1, hasta.getMonth(), hasta.getDate()));
  } else {
    const dias = Math.round((inicioDia(hasta) - inicioDia(desde)) / 86400000) + 1;
    antHasta = finDia(new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() - 1));
    antDesde = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() - dias);
  }
  return { desde, hasta, antDesde, antHasta };
}

export const enRango = (d, desde, hasta) => !!d && d >= desde && d <= hasta;
export const esDevolucionV = (v) => v?.tipoDoc === "devolucion";
export const pagosV = (v) => (Array.isArray(v?.pagos) && v.pagos.length ? v.pagos : [{ metodo: v?.metodoPago, importe: num(v?.total) }]);

// Precio de coste (sin IVA) de una línea de ticket.
export function costeLinea(it, productosPorId) {
  if (it.costeUnitario !== undefined && it.costeUnitario !== null && it.costeUnitario !== "") return num(it.costeUnitario);
  const p = productosPorId[it.productoId];
  const c = p ? Number(p.precioCoste) : NaN;
  return isFinite(c) && c > 0 ? c : null;
}

const DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

function acumular(mapa, clave, init) {
  if (!mapa.has(clave)) mapa.set(clave, init());
  return mapa.get(clave);
}

// Una venta fiada que luego se anuló (o se modificó en el TPV y se sustituyó por
// otra) nunca llegó a cobrarse: ni ella ni su anulación cuentan como venta.
// Así lo vendido es lo realmente cobrado (igual que el Panel).
export const cuentaComoVenta = (v) => !v?.anuladaPendiente && !(esDevolucionV(v) && v?.metodoPago === PENDIENTE);

// Resumen rápido de ventas (para comparar con el periodo anterior).
export function resumenVentas(ventasTodas, desde, hasta) {
  const ventas = ventasTodas.filter(cuentaComoVenta);
  let brutas = 0, devol = 0, tickets = 0;
  for (const v of ventas) {
    if (!enRango(aFecha(v.creadoEn), desde, hasta)) continue;
    if (esDevolucionV(v)) devol += num(v.total);
    else { brutas += num(v.total); tickets++; }
  }
  return { brutas: r2(brutas), devoluciones: r2(devol), netas: r2(brutas + devol), tickets };
}

// Informe completo de un periodo.
export function calcularInforme({ ventas: ventasTodas = [], productos = [], caja = [], entradas = [], desde, hasta }) {
  const ventas = ventasTodas.filter(cuentaComoVenta);
  const productosPorId = Object.fromEntries(productos.map((p) => [p.id, p]));
  const enPeriodo = ventas.filter((v) => enRango(aFecha(v.creadoEn), desde, hasta));
  const normales = enPeriodo.filter((v) => !esDevolucionV(v));
  const devoluciones = enPeriodo.filter(esDevolucionV);

  // ── Resumen ──
  const brutas = normales.reduce((s, v) => s + num(v.total), 0);
  const importeDevuelto = devoluciones.reduce((s, v) => s + num(v.total), 0);
  const netas = brutas + importeDevuelto;
  const base = enPeriodo.reduce((s, v) => s + num(v.baseImponibleTotal), 0);
  const iva = enPeriodo.reduce((s, v) => s + num(v.cuotaIVATotal), 0);
  let unidades = 0, coste = 0, baseConCoste = 0, lineasSinCoste = 0, dtoManual = 0, dtoOfertas = 0;

  // ── Mapas de desglose ──
  const porProducto = new Map(), porCategoria = new Map(), porEmpleado = new Map(), porCliente = new Map();
  const porDia = new Map(), porHora = new Map(), porSemana = new Map(), porIVA = new Map(), porOferta = new Map();
  const sinCoste = new Map();

  for (const v of enPeriodo) {
    const d = aFecha(v.creadoEn);
    const dev = esDevolucionV(v);
    const dia = acumular(porDia, diaId(d), () => ({ dia: diaId(d), tickets: 0, brutas: 0, devoluciones: 0, netas: 0, unidades: 0 }));
    const emp = acumular(porEmpleado, v.empleadoNombre || "—", () => ({ nombre: v.empleadoNombre || "—", tickets: 0, ventas: 0, devoluciones: 0, unidades: 0 }));
    const hora = acumular(porHora, d.getHours(), () => ({ hora: d.getHours(), tickets: 0, netas: 0 }));
    const ds = (d.getDay() + 6) % 7;
    const sem = acumular(porSemana, ds, () => ({ orden: ds, dia: DIAS_SEMANA[ds], tickets: 0, netas: 0 }));
    if (dev) { dia.devoluciones += num(v.total); emp.devoluciones += num(v.total); }
    else {
      dia.tickets++; dia.brutas += num(v.total); emp.tickets++; emp.ventas += num(v.total); hora.tickets++; sem.tickets++;
      dtoManual += num(v.descuentoTotal);
    }
    dia.netas += num(v.total); hora.netas += num(v.total); sem.netas += num(v.total);
    if (v.clienteId) {
      const cl = acumular(porCliente, v.clienteId, () => ({ id: v.clienteId, nombre: v.clienteNombre || "(sin nombre)", socio: v.numeroSocio || "", tickets: 0, netas: 0, ultima: null }));
      if (!dev) cl.tickets++;
      cl.netas += num(v.total);
      if (!cl.ultima || d > cl.ultima) cl.ultima = d;
    }
    for (const it of v.items || []) {
      const q = num(it.cantidad), sub = num(it.subtotal), b = num(it.baseImponible);
      unidades += q; dia.unidades += q; emp.unidades += q;
      const prod = productosPorId[it.productoId];
      const clave = it.productoId || "nombre:" + it.nombre;
      const pr = acumular(porProducto, clave, () => ({ id: it.productoId || "", nombre: prod?.nombre || it.nombre || "—", categoria: prod?.categoria || "Sin categoría", unidades: 0, importe: 0, base: 0, coste: 0, conCoste: true, stock: prod ? num(prod.stockActual) : null }));
      pr.unidades += q; pr.importe += sub; pr.base += b;
      const cat = acumular(porCategoria, pr.categoria, () => ({ categoria: pr.categoria, unidades: 0, importe: 0, base: 0, coste: 0, conCoste: true }));
      cat.unidades += q; cat.importe += sub; cat.base += b;
      const c = costeLinea(it, productosPorId);
      if (c === null) {
        pr.conCoste = false; cat.conCoste = false; lineasSinCoste++;
        if (it.productoId) acumular(sinCoste, it.productoId, () => pr.nombre);
      } else {
        pr.coste += c * q; cat.coste += c * q; coste += c * q; baseConCoste += b;
      }
      const tipo = num(it.porcentajeIVA);
      const iv = acumular(porIVA, tipo, () => ({ tipo, base: 0, cuota: 0, total: 0 }));
      iv.base += b; iv.cuota += num(it.cuotaIVA); iv.total += sub;
      if (!dev && it.campanaId) {
        const of = acumular(porOferta, it.campanaId, () => ({ nombre: it.campanaNombre || "Oferta", unidades: 0, importe: 0, descuento: 0 }));
        of.unidades += q; of.importe += sub; of.descuento += num(it.descuentoConIVA);
        dtoOfertas += num(it.descuentoConIVA);
      }
    }
  }

  // ── Cobros: dinero que entra por forma de pago (fecha de cobro) ──
  const cobrosPorMetodo = new Map();
  let cobrado = 0, pagadoConBono = 0, numCobros = 0, fiadoCobrado = 0;
  for (const v of ventas) {
    if (v.pendiente || v.metodoPago === PENDIENTE) continue;
    const d = aFecha(v.pagadoEn || v.creadoEn);
    if (!enRango(d, desde, hasta)) continue;
    numCobros++;
    if (v.fueFiada) fiadoCobrado += num(v.total);
    for (const p of pagosV(v)) {
      const m = p.metodo || "—";
      const row = acumular(cobrosPorMetodo, m, () => ({ metodo: m, importe: 0, operaciones: 0 }));
      row.importe += num(p.importe); row.operaciones++;
      if (m === BONO) pagadoConBono += num(p.importe); else cobrado += num(p.importe);
    }
  }
  const fiadoEnPeriodo = normales.filter((v) => v.metodoPago === PENDIENTE).reduce((s, v) => s + num(v.total), 0);
  const pendienteHoy = ventas.filter((v) => v.pendiente && !esDevolucionV(v));
  const deudores = new Map();
  for (const v of pendienteHoy) {
    const k = v.clienteId || "—";
    const row = acumular(deudores, k, () => ({ nombre: v.clienteNombre || "(sin cliente)", socio: v.numeroSocio || "", tickets: 0, importe: 0, desde: null }));
    row.tickets++; row.importe += num(v.total);
    const d = aFecha(v.creadoEn);
    if (d && (!row.desde || d < row.desde)) row.desde = d;
  }

  // ── Caja (cierres del periodo) ──
  const diaDesde = diaId(desde), diaHasta = diaId(hasta);
  const cajas = caja.filter((c) => c.fecha && c.fecha >= diaDesde && c.fecha <= diaHasta)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
    .map((c) => ({ fecha: c.fecha, estado: c.estado || "", abre: c.empleadoAperturaNombre || "", cierra: c.empleadoCierreNombre || "", fondo: num(c.fondoInicial),
      retiradas: r2((Array.isArray(c.retiradas) ? c.retiradas : []).filter((x) => !x.anulada).reduce((s, x) => s + num(x.importe), 0)), esperado: c.efectivoEsperado ?? null, contado: c.efectivoContado ?? null, diferencia: c.diferencia ?? null, total: c.totalVentas ?? null }));
  const descuadre = cajas.reduce((s, c) => s + (c.diferencia === null ? 0 : num(c.diferencia)), 0);
  const cajasSinCerrar = cajas.filter((c) => c.estado !== "cerrada").length;
  // Retiradas de efectivo (las anuladas no cuentan)
  const retiradas = caja.filter((c) => c.fecha && c.fecha >= diaDesde && c.fecha <= diaHasta)
    .flatMap((c) => (Array.isArray(c.retiradas) ? c.retiradas : []).filter((x) => !x.anulada)
      .map((x) => ({ dia: c.fecha, fecha: x.fecha ? new Date(x.fecha) : null, importe: r2(num(x.importe)), motivo: x.motivo || "", nota: x.nota || "", empleado: x.empleadoNombre || "" })))
    .sort((a, b) => (a.fecha || 0) - (b.fecha || 0));
  const totalRetirado = retiradas.reduce((s, x) => s + x.importe, 0);

  // ── Entradas de mercancía (compras) ──
  const entradasP = entradas.filter((e) => e.fecha && e.fecha >= diaDesde && e.fecha <= diaHasta && !e.anulada);
  const porProveedor = new Map();
  for (const e of entradasP) {
    const row = acumular(porProveedor, e.proveedor || "(sin proveedor)", () => ({ proveedor: e.proveedor || "(sin proveedor)", entradas: 0, unidades: 0, coste: 0 }));
    row.entradas++; row.unidades += num(e.unidades); row.coste += num(e.totalCoste);
  }
  const compras = entradasP.reduce((s, e) => s + num(e.totalCoste), 0);

  // ── Stock ──
  const activos = productos.filter((p) => p.activo !== false);
  let valorCoste = 0, valorVenta = 0, prodSinCoste = 0;
  for (const p of activos) {
    const st = Math.max(0, num(p.stockActual));
    const pvp = num(p.precioVentaSinIVA) * (1 + num(p.porcentajeIVA) / 100);
    valorVenta += st * pvp;
    const c = Number(p.precioCoste);
    if (isFinite(c) && c > 0) valorCoste += st * c; else if (st > 0) prodSinCoste++;
  }
  const vendidosIds = new Set(normales.flatMap((v) => (v.items || []).map((it) => it.productoId)));
  const sinVentas = activos.filter((p) => num(p.stockActual) > 0 && !vendidosIds.has(p.id))
    .map((p) => ({ nombre: p.nombre, categoria: p.categoria || "", stock: num(p.stockActual), valor: num(p.stockActual) * (num(p.precioCoste) || num(p.precioVentaSinIVA)) }))
    .sort((a, b) => b.valor - a.valor);
  const bajoMinimo = activos.filter((p) => num(p.stockActual) <= num(p.stockMinimo))
    .map((p) => ({ nombre: p.nombre, categoria: p.categoria || "", stock: num(p.stockActual), minimo: num(p.stockMinimo), proveedor: p.proveedor || "" }))
    .sort((a, b) => a.stock - a.minimo - (b.stock - b.minimo));
  const negativos = activos.filter((p) => num(p.stockActual) < 0).length;

  const conMargen = (r) => ({ ...r, importe: r2(r.importe), base: r2(r.base), coste: r.conCoste ? r2(r.coste) : null, margen: r.conCoste ? r2(r.base - r.coste) : null, margenPct: r.conCoste && r.base > 0 ? r2(((r.base - r.coste) / r.base) * 100) : null });
  const orden = (arr, k) => arr.sort((a, b) => b[k] - a[k]);

  return {
    resumen: {
      brutas: r2(brutas), devoluciones: r2(importeDevuelto), netas: r2(netas), base: r2(base), iva: r2(iva),
      tickets: normales.length, numDevoluciones: devoluciones.length, ticketMedio: normales.length ? r2(brutas / normales.length) : 0,
      unidades, udsPorTicket: normales.length ? r2(unidades / normales.length) : 0,
      coste: r2(coste), margen: r2(baseConCoste - coste), margenPct: baseConCoste > 0 ? r2(((baseConCoste - coste) / baseConCoste) * 100) : null,
      lineasSinCoste, productosSinCoste: [...sinCoste.values()],
      dtoManual: r2(dtoManual), dtoOfertas: r2(dtoOfertas),
      conCliente: normales.filter((v) => v.clienteId).length,
      cobrado: r2(cobrado), pagadoConBono: r2(pagadoConBono), numCobros, fiadoCobrado: r2(fiadoCobrado),
      fiadoEnPeriodo: r2(fiadoEnPeriodo), pendienteTotal: r2(pendienteHoy.reduce((s, v) => s + num(v.total), 0)), numPendientes: pendienteHoy.length,
      compras: r2(compras), numEntradas: entradasP.length, descuadre: r2(descuadre), cajasSinCerrar, retiradas: r2(totalRetirado), numRetiradas: retiradas.length,
      valorStockCoste: r2(valorCoste), valorStockVenta: r2(valorVenta), prodSinCoste, negativos,
    },
    porDia: [...porDia.values()].sort((a, b) => (a.dia < b.dia ? -1 : 1)).map((r) => ({ ...r, brutas: r2(r.brutas), devoluciones: r2(r.devoluciones), netas: r2(r.netas) })),
    porProducto: orden([...porProducto.values()].map(conMargen), "importe"),
    porCategoria: orden([...porCategoria.values()].map(conMargen), "importe"),
    porEmpleado: orden([...porEmpleado.values()].map((r) => ({ ...r, ventas: r2(r.ventas), devoluciones: r2(r.devoluciones), ticketMedio: r.tickets ? r2(r.ventas / r.tickets) : 0 })), "ventas"),
    porCliente: orden([...porCliente.values()].map((r) => ({ ...r, netas: r2(r.netas) })), "netas"),
    porHora: [...porHora.values()].sort((a, b) => a.hora - b.hora).map((r) => ({ ...r, netas: r2(r.netas) })),
    porSemana: [...porSemana.values()].sort((a, b) => a.orden - b.orden).map((r) => ({ ...r, netas: r2(r.netas) })),
    porIVA: [...porIVA.values()].sort((a, b) => b.tipo - a.tipo).map((r) => ({ ...r, base: r2(r.base), cuota: r2(r.cuota), total: r2(r.total) })),
    porOferta: orden([...porOferta.values()].map((r) => ({ ...r, importe: r2(r.importe), descuento: r2(r.descuento) })), "importe"),
    cobros: orden([...cobrosPorMetodo.values()].map((r) => ({ ...r, importe: r2(r.importe) })), "importe"),
    deudores: orden([...deudores.values()].map((r) => ({ ...r, importe: r2(r.importe) })), "importe"),
    devoluciones: devoluciones.map((v) => ({ fecha: aFecha(v.creadoEn), numero: v.numeroTicket || "", de: v.devolucionDe?.numeroTicket || "", motivo: v.motivoDevolucion || "", empleado: v.empleadoNombre || "", importe: r2(v.total) })),
    descuentos: normales.filter((v) => num(v.descuentoTotal) > 0).map((v) => ({ fecha: aFecha(v.creadoEn), numero: v.numeroTicket || "", empleado: v.empleadoNombre || "", cliente: v.clienteNombre || "", descuento: r2(v.descuentoTotal), total: r2(v.total) })),
    cajas, retiradas,
    entradas: entradasP.sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    porProveedor: orden([...porProveedor.values()].map((r) => ({ ...r, coste: r2(r.coste) })), "coste"),
    sinVentas, bajoMinimo,
  };
}

// CSV para Excel (separador ";" y marca BOM para que respete tildes).
export function aCSV(columnas, filas) {
  const celda = (v) => {
    let s;
    if (v === null || v === undefined) s = "";
    else if (v instanceof Date) s = v.toLocaleDateString("es-ES") + " " + v.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    else if (typeof v === "number") s = String(r2(v)).replace(".", ",");
    else s = String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [columnas.map((c) => celda(c.titulo)).join(";"), ...filas.map((f) => columnas.map((c) => celda(typeof c.valor === "function" ? c.valor(f) : f[c.clave])).join(";"))].join("\r\n");
}
