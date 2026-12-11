import { describe, it, expect } from "vitest";
import { rangoPeriodo, calcularInforme, resumenVentas, aCSV, diaId } from "./informes.js";

const d = (s) => new Date(s);

describe("rangoPeriodo", () => {
  const hoy = d("2026-12-10T10:00:00"); // jueves
  it("esta semana empieza el lunes", () => {
    const r = rangoPeriodo("semana", hoy);
    expect(diaId(r.desde)).toBe("2026-12-07");
    expect(diaId(r.hasta)).toBe("2026-12-10");
    expect(diaId(r.antDesde)).toBe("2026-12-03");
    expect(diaId(r.antHasta)).toBe("2026-12-06");
  });
  it("mes pasado y su comparación", () => {
    const r = rangoPeriodo("mes_ant", hoy);
    expect(diaId(r.desde)).toBe("2026-11-01");
    expect(diaId(r.hasta)).toBe("2026-11-30");
    expect(diaId(r.antDesde)).toBe("2026-10-01");
    expect(diaId(r.antHasta)).toBe("2026-10-30");
  });
  it("este mes compara con el mismo tramo del mes anterior", () => {
    const r = rangoPeriodo("mes", hoy);
    expect(diaId(r.antDesde)).toBe("2026-11-01");
    expect(diaId(r.antHasta)).toBe("2026-11-10");
  });
  it("fechas elegidas al revés se ordenan", () => {
    const r = rangoPeriodo("personalizado", hoy, "2026-12-05", "2026-12-01");
    expect(diaId(r.desde)).toBe("2026-12-01");
    expect(diaId(r.hasta)).toBe("2026-12-05");
  });
});

describe("calcularInforme", () => {
  const productos = [
    { id: "p1", nombre: "Bolas", categoria: "Bolas", precioCoste: 10, precioVentaSinIVA: 20, porcentajeIVA: 21, stockActual: 5, stockMinimo: 2 },
    { id: "p2", nombre: "Guante", categoria: "Guantes", precioVentaSinIVA: 10, porcentajeIVA: 21, stockActual: 1, stockMinimo: 3 },
  ];
  const ventas = [
    { id: "v1", tipoDoc: "factura_simplificada", creadoEn: d("2026-12-01T10:00:00"), empleadoNombre: "Ana", metodoPago: "Efectivo", total: 48.4, baseImponibleTotal: 40, cuotaIVATotal: 8.4,
      items: [{ productoId: "p1", nombre: "Bolas", cantidad: 2, baseImponible: 40, cuotaIVA: 8.4, subtotal: 48.4, porcentajeIVA: 21 }] },
    { id: "v2", tipoDoc: "factura_simplificada", creadoEn: d("2026-12-02T18:00:00"), empleadoNombre: "Luis", metodoPago: "Tarjeta + Bono regalo",
      pagos: [{ metodo: "Tarjeta", importe: 2.1 }, { metodo: "Bono regalo", importe: 10 }], clienteId: "c1", clienteNombre: "Pepe", total: 12.1, baseImponibleTotal: 10, cuotaIVATotal: 2.1,
      items: [{ productoId: "p2", nombre: "Guante", cantidad: 1, baseImponible: 10, cuotaIVA: 2.1, subtotal: 12.1, porcentajeIVA: 21 }] },
    { id: "v3", tipoDoc: "devolucion", creadoEn: d("2026-12-03T11:00:00"), empleadoNombre: "Ana", metodoPago: "Efectivo", total: -24.2, baseImponibleTotal: -20, cuotaIVATotal: -4.2,
      pagos: [{ metodo: "Efectivo", importe: -24.2 }], devolucionDe: { numeroTicket: "T1" }, motivoDevolucion: "talla",
      items: [{ productoId: "p1", nombre: "Bolas", cantidad: -1, baseImponible: -20, cuotaIVA: -4.2, subtotal: -24.2, porcentajeIVA: 21 }] },
    { id: "v4", tipoDoc: "factura_simplificada", creadoEn: d("2026-12-04T12:00:00"), metodoPago: "Pendiente de pago", pendiente: true, clienteId: "c1", clienteNombre: "Pepe", total: 12.1, baseImponibleTotal: 10, cuotaIVATotal: 2.1,
      items: [{ productoId: "p2", nombre: "Guante", cantidad: 1, baseImponible: 10, cuotaIVA: 2.1, subtotal: 12.1, porcentajeIVA: 21, costeUnitario: 4 }] },
    { id: "v5", tipoDoc: "factura_simplificada", creadoEn: d("2026-11-20T12:00:00"), metodoPago: "Bizum", fueFiada: true, pagadoEn: d("2026-12-05T09:00:00"), total: 5, baseImponibleTotal: 4.13, cuotaIVATotal: 0.87, items: [] },
  ];
  const caja = [{ fecha: "2026-12-01", estado: "cerrada", diferencia: -2.5, retiradas: [{ id: "a", importe: 100, motivo: "Ingreso en el banco", fecha: "2026-12-01T18:00:00Z" }, { id: "b", importe: 20, anulada: true }] }, { fecha: "2026-12-02", estado: "abierta", retiradas: [{ id: "c", importe: 15.5, motivo: "Gastos varios", fecha: "2026-12-02T10:00:00Z" }] }];
  const entradas = [{ fecha: "2026-12-02", proveedor: "Titleist", unidades: 10, totalCoste: 100 }, { fecha: "2026-12-03", proveedor: "X", anulada: true, totalCoste: 999 }];
  const inf = calcularInforme({ ventas, productos, caja, entradas, desde: d("2026-12-01T00:00:00"), hasta: d("2026-12-31T23:59:59") });

  it("resumen de ventas con devoluciones", () => {
    expect(inf.resumen.brutas).toBe(72.6);
    expect(inf.resumen.devoluciones).toBe(-24.2);
    expect(inf.resumen.netas).toBe(48.4);
    expect(inf.resumen.tickets).toBe(3);
    expect(inf.resumen.unidades).toBe(3);
    expect(inf.resumen.base).toBe(40);
  });
  it("margen con coste del producto o del ticket", () => {
    // Bolas: base 40-20=20, coste 10*(2-1)=10. Guante v4: base 10, coste 4. Guante v2 sin coste.
    expect(inf.resumen.coste).toBe(14);
    expect(inf.resumen.margen).toBe(16);
    expect(inf.resumen.lineasSinCoste).toBe(1);
    const bolas = inf.porProducto.find((p) => p.id === "p1");
    expect(bolas.unidades).toBe(1);
    expect(bolas.margen).toBe(10);
  });
  it("cobros por fecha de cobro, sin contar bonos ni fiados", () => {
    expect(inf.resumen.cobrado).toBe(r(48.4 + 2.1 - 24.2 + 5));
    expect(inf.resumen.pagadoConBono).toBe(10);
    expect(inf.resumen.fiadoEnPeriodo).toBe(12.1);
    expect(inf.resumen.pendienteTotal).toBe(12.1);
    expect(inf.cobros.find((c) => c.metodo === "Efectivo").importe).toBe(24.2);
  });
  it("caja, compras y stock", () => {
    expect(inf.resumen.descuadre).toBe(-2.5);
    expect(inf.resumen.cajasSinCerrar).toBe(1);
    expect(inf.resumen.retiradas).toBe(115.5);
    expect(inf.resumen.numRetiradas).toBe(2);
    expect(inf.cajas[0].retiradas).toBe(100);
    expect(inf.retiradas[0].motivo).toBe("Ingreso en el banco");
    expect(inf.resumen.compras).toBe(100);
    expect(inf.resumen.valorStockCoste).toBe(50);
    expect(inf.bajoMinimo.map((p) => p.nombre)).toEqual(["Guante"]);
  });
  it("resumen para comparar", () => {
    expect(resumenVentas(ventas, d("2026-11-01T00:00:00"), d("2026-11-30T23:59:59")).netas).toBe(5);
  });
});

function r(n) { return Math.round(n * 100) / 100; }

describe("aCSV", () => {
  it("usa ; y coma decimal", () => {
    const csv = aCSV([{ titulo: "Nombre", clave: "n" }, { titulo: "Importe", clave: "i" }], [{ n: "A;B", i: 1.5 }]);
    expect(csv).toBe("﻿Nombre;Importe\r\n\"A;B\";1,5");
  });
});

describe("ventas fiadas anuladas o sustituidas", () => {
  it("no cuentan ni la fiada anulada ni su anulación; sí la venta nueva", () => {
    const ventas = [
      { id: "a", numeroTicket: "T1", total: 71.9, metodoPago: "Pendiente de pago", pendiente: false, anuladaPendiente: true, creadoEn: new Date("2026-12-05T10:00:00"), items: [] },
      { id: "b", numeroTicket: "R1", tipoDoc: "devolucion", total: -71.9, metodoPago: "Pendiente de pago", creadoEn: new Date("2026-12-11T10:00:00"), items: [] },
      { id: "c", numeroTicket: "T2", total: 70, metodoPago: "Efectivo", pagos: [{ metodo: "Efectivo", importe: 70 }], fueFiada: true, creadoEn: new Date("2026-12-11T10:00:00"), items: [] },
    ];
    const hoy = calcularInforme({ ventas, desde: new Date("2026-12-11T00:00:00"), hasta: new Date("2026-12-11T23:59:59") });
    expect(hoy.resumen.netas).toBe(70);
    expect(hoy.resumen.devoluciones).toBe(0);
    const mes = calcularInforme({ ventas, desde: new Date("2026-12-01T00:00:00"), hasta: new Date("2026-12-31T23:59:59") });
    expect(mes.resumen.netas).toBe(70);
    expect(mes.resumen.tickets).toBe(1);
  });
});

