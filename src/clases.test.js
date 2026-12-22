import { describe, it, expect } from "vitest";
import { pendientesDeAlumno, precioPendiente, cobrarPendientes, enlazarPagado, cobrarSuelto, anularCobro, cobrosSinEnlazar } from "./clases.js";

const HOY = "2026-12-22", ana = { id: "a", nombre: "Ana" };
const base = (x = {}) => ({
  alumnos: [{ id: "a", nombre: "Ana", tipoEscuela: "adultos" }, { id: "n", nombre: "Niño", tipoEscuela: "infantil" }],
  agendaAdultos: [
    { id: "c1", tipo: "individual", titulo: "Ana", fecha: "2026-12-10", hora: "10:00", alumnoIds: ["a"] },
    { id: "c2", tipo: "individual", titulo: "Ana", fecha: "2026-12-17", hora: "10:00", alumnoIds: ["a"] },
  ],
  cobros: [{ id: "k1", alumnoId: "a", claseId: "c1", grupoKey: "ind", concepto: "Ana · clase del 2026-12-10", periodo: "2026-12-10", importe: 38, estado: "pendiente", fechaEmision: "2026-12-10" }],
  ingresos: [], categoriasIngreso: [{ nombre: "Cursos y grupos" }], cobrosGrupos: {}, agendaGrupos: {}, ...x,
});
let n = 0;
const op = (x) => ({ alumno: ana, metodo: "Efectivo", fecha: HOY, hoy: HOY, ahora: "t", nuevoId: () => "x" + ++n, ...x });
const claves = (d, id = "a") => pendientesDeAlumno(d, id, HOY).map((p) => p.clave);
const cobrar = (d, lineas, x) => ({ ...d, ...cobrarPendientes(d, op({ lineas, ...x })) });
const suelto = (x = {}) => ({ id: "ps-s", fecha: HOY, fechaClase: HOY, alumnoId: "a", alumnoNombre: "Ana", concepto: "Clase individual — Ana", importeTotal: 38, numClases: 1, tipoClaseId: "clase-individual", tipoClase: "Clase individual", metodo: "Efectivo", origen: "proshop", ...x });

describe("pendientes", () => {
  it("lo anotado y las clases de la agenda sin anotar, con el último precio", () => {
    expect(pendientesDeAlumno(base(), "a", HOY).map((p) => [p.clave, p.fecha, p.importe])).toEqual([["cobro:k1", "2026-12-10", 38], ["clase:c2", "2026-12-17", 38]]);
    expect(claves(base(), "n")).toEqual([]);
  });
  it("no salen canceladas, personales, excluidas ni escuela infantil del club", () => {
    const e = { fecha: "2026-12-15", hora: "9:00", alumnoIds: ["a", "n"], tipo: "individual" };
    const d = base({ cobros: [], cobrosGrupos: { ind: { importe: "38" } }, agendaAdultos: [{ ...e, id: "1", cancelada: true }, { ...e, id: "2", tipo: "personal" }, { ...e, id: "3", excluidos: ["a"], alumnoIds: ["a"] }, { ...e, id: "4", tipo: "escuela", titulo: "Pollitos" }] });
    expect([claves(d), claves(d, "n")]).toEqual([[], []]);
    expect(claves({ ...d, gruposCurso: [{ id: "g", nombre: "Pollitos" }], cobrosGrupos: { "inf:g": { incluir: true }, pollitos: { importe: "20" } } }, "n")).toEqual(["clase:4"]);
  });
  it("misma fecha y hora repetida en la agenda = una sola clase", () => {
    const d = base(); d.agendaAdultos.push({ ...d.agendaAdultos[0], id: "c1bis" });
    expect(claves(d)).toEqual(["cobro:k1", "clase:c2"]);
    expect(claves(cobrar(d, [{ clave: "cobro:k1", importe: 38 }]))).toEqual(["clase:c2"]);
  });
  it("lo pagado y archivado no vuelve a salir", () => {
    const d = base({ cobros: [], archivoFinanzas: [{ corte: "2026-12-12", cobros: [{ id: "z", alumnoId: "a", claseId: "c1", grupoKey: "ind", importe: 38, estado: "pagado" }] }] });
    expect(claves(d)).toEqual(["clase:c2"]);
  });
  it("curso de pago único: una vez y con precio según forma de pago", () => {
    const e = { tipo: "curso", titulo: "CURSO HCP A", hora: "17:00" };
    const d = base({ cobros: [], agendaGrupos: { "curso hcp a": ["a"] }, agendaAdultos: [{ ...e, id: "h1", fecha: "2026-12-01" }, { ...e, id: "h2", fecha: "2026-12-08" }] });
    const [p, ...mas] = pendientesDeAlumno(d, "a", HOY);
    expect(mas).toEqual([]);
    expect([precioPendiente(p, "Efectivo"), precioPendiente(p, "Bizum")]).toEqual([164.95, 174.95]);
    const r = cobrar(d, [{ clave: p.clave, importe: 164.95 }]);
    expect(claves(r)).toEqual([]);
    // Academia reconoce el curso como pagado con estos mismos campos (cobroCursoDe)
    expect(r.cobros.find((c) => c.grupoKey === "curso hcp a" && c.alumnoId === "a" && !c.claseId && (c.periodo || "") === "").estado).toBe("pagado");
  });
});

describe("cobrar", () => {
  it("queda pagada en la agenda y llega un solo ingreso", () => {
    const r = cobrar(base(), [{ clave: "cobro:k1", importe: 38 }, { clave: "clase:c2", importe: 40 }]);
    expect(claves(r)).toEqual([]);
    expect(r.ingresos.map((i) => [i.importeTotal, i.importeBase, i.ivaImporte, i.claseId])).toEqual([[38, 31.4, 6.6, "c1"], [40, 33.06, 6.94, "c2"]]);
    for (const i of r.ingresos) expect(r.cobros.find((c) => c.id === i.cobroId)).toMatchObject({ estado: "pagado", ingresoId: i.id, claseId: i.claseId });
    expect(r.cobros.length).toBe(2);
  });
  it("no se puede cobrar dos veces, ni repetida en el mismo cobro, ni a medias", () => {
    const r = cobrar(base(), [{ clave: "cobro:k1", importe: 38 }]);
    expect(() => cobrar(r, [{ clave: "clase:c2", importe: 38 }, { clave: "cobro:k1", importe: 38 }])).toThrow(/ya está cobrada/);
    expect(() => cobrar(base(), [{ clave: "clase:c2", importe: 1 }, { clave: "clase:c2", importe: 1 }])).toThrow();
    // Cobrada a la vez desde Academia
    const d = base(); d.cobros[0].estado = "pagado";
    expect(() => cobrar(d, [{ clave: "cobro:k1", importe: 38 }])).toThrow(/ya está cobrada/);
  });
  it("anular devuelve la clase a pendiente", () => {
    let d = cobrar(base(), [{ clave: "cobro:k1", importe: 30 }, { clave: "clase:c2", importe: 38 }]);
    for (const i of d.ingresos) d = { ...d, ...anularCobro(d, i.id) };
    expect(d.ingresos).toEqual([]);
    expect(d.cobros).toEqual(base().cobros);
    expect(anularCobro({ ingresos: [{ id: "q", origen: "academia" }] }, "q")).toBe(null);
  });
});

describe("cobro suelto", () => {
  it("no repite alumno + tipo + fecha, ni una clase ya pagada o pendiente en la agenda", () => {
    const d = { ...base(), ...cobrarSuelto(base(), suelto()) };
    expect(() => cobrarSuelto(d, suelto({ id: "otro" }))).toThrow(/ya tiene cobrada/);
    expect(cobrarSuelto(d, suelto({ id: "otro", fechaClase: "2026-12-21" })).ingresos.length).toBe(2);
    expect(() => cobrarSuelto(base(), suelto({ fechaClase: "2026-12-17" }))).toThrow(/sin cobrar/);
    const pag = base(); pag.cobros[0].estado = "pagado";
    expect(() => cobrarSuelto(pag, suelto({ fechaClase: "2026-12-10" }))).toThrow(/ya tiene pagada/);
    expect(() => cobrarSuelto({ ingresos: [suelto({ alumnoId: "" })] }, suelto({ alumnoId: "", alumnoNombre: " ANA " }))).toThrow();
    expect(cobrarSuelto({ ingresos: [suelto()] }, suelto({ alumnoId: "", alumnoNombre: "Luis" })).ingresos.length).toBe(2);
  });
  it("un cobro antiguo sin asignar se enlaza sin dinero nuevo", () => {
    const d = base({ ingresos: [suelto({ fechaClase: undefined, fecha: "2026-12-17" })] });
    expect(cobrosSinEnlazar(d, "a").length).toBe(1);
    const r = { ...d, ...enlazarPagado(d, { alumnoId: "a", clave: "clase:c2", ingresoId: "ps-s", hoy: HOY, nuevoId: () => "e" }) };
    expect([r.ingresos.length, cobrosSinEnlazar(r, "a").length, claves(r)]).toEqual([1, 0, ["cobro:k1"]]);
    expect(() => enlazarPagado(r, { alumnoId: "a", clave: "cobro:k1", ingresoId: "ps-s", hoy: HOY, nuevoId: () => "f" })).toThrow(/enlazado/);
  });
});
