import { describe, it, expect } from "vitest";
import {
  fechaISO, estadoCampana, aplicaAProducto, aplicarDescuento, precioVigente, validarCampana, pvpConIVA,
} from "./campanas.js";

const polo = { id: "p1", nombre: "Polo", categoria: "Textil", precioVentaSinIVA: 50, porcentajeIVA: 21 }; // PVP 60,50
const bolas = { id: "p2", nombre: "Bolas", categoria: "Bolas", precioVentaSinIVA: 20, porcentajeIVA: 21 }; // PVP 24,20

const base = { activa: true, fechaInicio: "2026-12-01", fechaFin: "2026-12-31" };

describe("fechas y estado", () => {
  it("usa la fecha local", () => {
    expect(fechaISO(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
    expect(fechaISO("2026-03-04T10:00:00")).toBe("2026-03-04");
  });
  it("incluye el primer y el último día", () => {
    expect(estadoCampana(base, "2026-12-01")).toBe("vigente");
    expect(estadoCampana(base, "2026-12-31")).toBe("vigente");
    expect(estadoCampana(base, "2026-11-30")).toBe("programada");
    expect(estadoCampana(base, "2027-01-01")).toBe("caducada");
  });
  it("fechas vacías = sin límite; pausada gana a todo", () => {
    expect(estadoCampana({ activa: true }, "2030-01-01")).toBe("vigente");
    expect(estadoCampana({ ...base, activa: false }, "2026-12-10")).toBe("pausada");
  });
});

describe("productos afectados", () => {
  it("por productos, categorías o toda la tienda", () => {
    expect(aplicaAProducto({ alcance: "productos", productoIds: ["p1"] }, polo)).toBe(true);
    expect(aplicaAProducto({ alcance: "productos", productoIds: ["p1"] }, bolas)).toBe(false);
    expect(aplicaAProducto({ alcance: "categorias", categorias: ["Bolas"] }, bolas)).toBe(true);
    expect(aplicaAProducto({ alcance: "categorias", categorias: ["Bolas"] }, polo)).toBe(false);
    expect(aplicaAProducto({ alcance: "todos" }, polo)).toBe(true);
  });
  it("entiende las ofertas antiguas con un solo productoId", () => {
    expect(aplicaAProducto({ productoId: "p2" }, bolas)).toBe(true);
    expect(aplicaAProducto({ productoId: "p2" }, polo)).toBe(false);
  });
});

describe("cálculo del descuento", () => {
  it("porcentaje, importe y precio especial sobre el PVP con IVA", () => {
    expect(pvpConIVA(polo)).toBe(60.5);
    expect(aplicarDescuento(60.5, { tipoDescuento: "porcentaje", valor: 20 })).toBe(48.4);
    expect(aplicarDescuento(60.5, { tipoDescuento: "importe", valor: 10 })).toBe(50.5);
    expect(aplicarDescuento(60.5, { tipoDescuento: "precioFijo", valor: 45 })).toBe(45);
  });
  it("nunca baja de 0 ni sube del PVP", () => {
    expect(aplicarDescuento(24.2, { tipoDescuento: "importe", valor: 100 })).toBe(0);
    expect(aplicarDescuento(24.2, { tipoDescuento: "porcentaje", valor: 150 })).toBe(0);
    expect(aplicarDescuento(24.2, { tipoDescuento: "precioFijo", valor: 30 })).toBe(24.2);
  });
});

describe("motor: precio vigente", () => {
  const campanas = [
    { id: "c1", ...base, alcance: "categorias", categorias: ["Textil"], tipoDescuento: "porcentaje", valor: 10 },
    { id: "c2", ...base, alcance: "productos", productoIds: ["p1"], tipoDescuento: "importe", valor: 15 },
    { id: "c3", activa: true, fechaInicio: "2027-01-07", alcance: "todos", tipoDescuento: "porcentaje", valor: 50 },
  ];

  it("sin campañas, precio normal", () => {
    const r = precioVigente(bolas, [], "2026-12-10");
    expect(r.campana).toBeNull();
    expect(r.precioConIVA).toBe(24.2);
    expect(r.precioSinIVA).toBe(20);
  });
  it("elige la campaña que deja el precio más bajo, sin acumular", () => {
    const r = precioVigente(polo, campanas, "2026-12-10");
    expect(r.campana.id).toBe("c2");
    expect(r.precioConIVA).toBe(45.5);
    expect(r.ahorroConIVA).toBe(15);
    expect(r.precioSinIVA * 1.21).toBeCloseTo(45.5, 10);
  });
  it("respeta las fechas", () => {
    expect(precioVigente(polo, campanas, "2026-11-30").campana).toBeNull();
    expect(precioVigente(bolas, campanas, "2026-12-10").campana).toBeNull();
    const rebajas = precioVigente(bolas, campanas, "2027-01-07");
    expect(rebajas.campana.id).toBe("c3");
    expect(rebajas.precioConIVA).toBe(12.1);
  });
  it("ignora campañas pausadas", () => {
    const pausadas = campanas.map((c) => ({ ...c, activa: false }));
    expect(precioVigente(polo, pausadas, "2026-12-10").campana).toBeNull();
  });
});

describe("validación", () => {
  it("acepta una campaña correcta", () => {
    expect(validarCampana({ ...base, alcance: "productos", productoIds: ["p1"], tipoDescuento: "porcentaje", valor: 10 })).toEqual([]);
  });
  it("detecta errores típicos", () => {
    expect(validarCampana({ alcance: "productos", productoIds: [], tipoDescuento: "porcentaje", valor: 0 })).toHaveLength(2);
    expect(validarCampana({ alcance: "todos", tipoDescuento: "porcentaje", valor: 120 })).toHaveLength(1);
    expect(validarCampana({ alcance: "categorias", categorias: ["Bolas"], tipoDescuento: "importe", valor: 5, fechaInicio: "2026-12-10", fechaFin: "2026-12-01" })).toHaveLength(1);
  });
});
