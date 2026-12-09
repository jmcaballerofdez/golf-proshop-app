// ════════════════════════════════════════════════════════════════════
// CAMPAÑAS DE OFERTA — modelo y motor de descuentos
// ════════════════════════════════════════════════════════════════════
// Las campañas se guardan en la colección "proshop_ofertas". Una campaña:
//   nombre         texto libre ("Black Friday", "Rebajas de verano"…)
//   alcance        "productos" | "categorias" | "todos"
//   productoIds    [id…]     productos afectados (alcance "productos")
//   categorias     [nombre…] categorías afectadas (alcance "categorias")
//   tipoDescuento  "porcentaje" | "importe" | "precioFijo"
//   valor          número: % de descuento, € de descuento o precio final (€)
//   fechaInicio    "AAAA-MM-DD" (vacío = desde siempre), día incluido
//   fechaFin       "AAAA-MM-DD" (vacío = sin fin), día incluido
//   activa         false para pausarla sin borrarla
// Las ofertas antiguas (un solo "productoId") se siguen entendiendo.
// "importe" y "precioFijo" van sobre el PVP con IVA, que es el que ve el cliente.
// Si varias campañas afectan al mismo producto, gana la que deja el precio más
// bajo (los descuentos no se acumulan).

export const TIPOS_DESCUENTO = {
  porcentaje: "Porcentaje (%)",
  importe: "Importe fijo (€ menos)",
  precioFijo: "Precio especial (€)",
};

export const ALCANCES = {
  productos: "Productos concretos",
  categorias: "Categorías enteras",
  todos: "Toda la tienda",
};

const redondear = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Fecha local (no UTC) en formato AAAA-MM-DD, para comparar con las de la campaña.
export function fechaISO(fecha = new Date()) {
  if (typeof fecha === "string") return fecha.slice(0, 10);
  const d = fecha?.toDate ? fecha.toDate() : new Date(fecha);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function alcanceDe(c) {
  if (c?.alcance) return c.alcance;
  return "productos"; // ofertas antiguas
}

export function productosDe(c) {
  if (Array.isArray(c?.productoIds) && c.productoIds.length) return c.productoIds;
  return c?.productoId ? [c.productoId] : [];
}

// "programada" | "vigente" | "caducada" | "pausada"
export function estadoCampana(c, fecha = new Date()) {
  if (!c || c.activa === false) return "pausada";
  const hoy = fechaISO(fecha);
  if (c.fechaInicio && hoy < c.fechaInicio) return "programada";
  if (c.fechaFin && hoy > c.fechaFin) return "caducada";
  return "vigente";
}

export function campanaVigente(c, fecha = new Date()) {
  return estadoCampana(c, fecha) === "vigente";
}

export function aplicaAProducto(c, producto) {
  if (!c || !producto) return false;
  const alcance = alcanceDe(c);
  if (alcance === "todos") return true;
  if (alcance === "categorias") return (c.categorias || []).includes(producto.categoria);
  return productosDe(c).includes(producto.id);
}

export function pvpConIVA(producto) {
  return redondear((Number(producto?.precioVentaSinIVA) || 0) * (1 + (Number(producto?.porcentajeIVA) || 0) / 100));
}

// Precio con IVA tras aplicar UNA campaña a un PVP. Nunca negativo ni mayor que el PVP.
export function aplicarDescuento(pvp, c) {
  const valor = Number(c?.valor) || 0;
  let precio = pvp;
  if (c?.tipoDescuento === "porcentaje") precio = pvp * (1 - Math.min(Math.max(valor, 0), 100) / 100);
  else if (c?.tipoDescuento === "importe") precio = pvp - Math.max(valor, 0);
  else if (c?.tipoDescuento === "precioFijo") precio = valor;
  return redondear(Math.min(Math.max(precio, 0), pvp));
}

// Motor: precio vigente de un producto en una fecha, con la mejor campaña aplicable.
export function precioVigente(producto, campanas = [], fecha = new Date()) {
  const iva = Number(producto?.porcentajeIVA) || 0;
  const precioOriginalSinIVA = Number(producto?.precioVentaSinIVA) || 0;
  const precioOriginalConIVA = pvpConIVA(producto);
  let mejor = null;
  let mejorPrecio = precioOriginalConIVA;
  for (const c of campanas || []) {
    if (!campanaVigente(c, fecha) || !aplicaAProducto(c, producto)) continue;
    const p = aplicarDescuento(precioOriginalConIVA, c);
    if (p < mejorPrecio) { mejor = c; mejorPrecio = p; }
  }
  if (!mejor) {
    return { precioSinIVA: precioOriginalSinIVA, precioConIVA: precioOriginalConIVA, precioOriginalSinIVA, precioOriginalConIVA, ahorroConIVA: 0, campana: null };
  }
  return {
    precioSinIVA: mejorPrecio / (1 + iva / 100),
    precioConIVA: mejorPrecio,
    precioOriginalSinIVA,
    precioOriginalConIVA,
    ahorroConIVA: redondear(precioOriginalConIVA - mejorPrecio),
    campana: mejor,
  };
}

// Devuelve una lista de errores (vacía si la campaña es válida).
export function validarCampana(c) {
  const errores = [];
  const valor = Number(c?.valor);
  const alcance = alcanceDe(c);
  if (!TIPOS_DESCUENTO[c?.tipoDescuento]) errores.push("Elige el tipo de descuento.");
  if (!(valor > 0) && !(c?.tipoDescuento === "precioFijo" && valor === 0)) errores.push("El valor del descuento debe ser mayor que 0.");
  if (c?.tipoDescuento === "porcentaje" && valor > 100) errores.push("El porcentaje no puede pasar del 100 %.");
  if (c?.fechaInicio && c?.fechaFin && c.fechaFin < c.fechaInicio) errores.push("La fecha de fin es anterior a la de inicio.");
  if (alcance === "productos" && productosDe(c).length === 0) errores.push("Elige al menos un producto.");
  if (alcance === "categorias" && !(c?.categorias || []).length) errores.push("Elige al menos una categoría.");
  return errores;
}

export function textoDescuento(c, euros = (n) => `${n} €`) {
  if (c?.tipoDescuento === "porcentaje") return `-${c.valor}%`;
  if (c?.tipoDescuento === "precioFijo") return `${euros(c.valor)}`;
  return `-${euros(c?.valor)}`;
}
