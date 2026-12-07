import { describe, expect, it } from 'vitest';
import {
  afectado,
  borrarCategoria,
  borrarDeuda,
  borrarMeta,
  destinosCategoria,
  destinosDeuda,
  destinosMeta,
  type DatosBorrables,
} from './borrar';
import { cuentaDelMes, saldoHasta } from './cuentas';
import { CATEGORIAS, DEUDAS, METAS, PLAN } from './fixtures';
import type { AporteMes, Deuda, Movimiento, Plan } from './model';
import { saldoDeuda, saldoMeta, totalCompartido } from './plan';

const plan: Plan = { ...PLAN, vigenteDesde: '2026-11' };
const plan2: Plan = {
  ...PLAN,
  vigenteDesde: '2026-12',
  presupuesto: { ...PLAN.presupuesto, mascota: 5_000 },
};

let n = 0;
const mov = (o: Partial<Movimiento>): Movimiento => ({
  id: `m${++n}`,
  fecha: '2026-12-10',
  tipo: 'gasto',
  persona: 'carlos',
  para: null,
  anotadoPor: o.persona ?? 'carlos',
  categoriaId: 'mascota',
  metaId: null,
  deudaId: null,
  moneda: 'USD',
  montoCents: o.realCents ?? 1,
  tasaBcv: null,
  tasaCompra: null,
  tasaManual: false,
  realCents: 0,
  bsCents: null,
  ahorroCents: 0,
  nota: '',
  planCubiertoCents: 0,
  creadoEn: 0,
  ...o,
});
const ap = (o: Partial<AporteMes>): AporteMes => ({
  mes: '2026-12',
  persona: 'carlos',
  clave: 'viaje',
  montoCents: 15_000,
  hecho: true,
  tasaCompra: null,
  ...o,
});

const OTRA_DEUDA: Deuda = { ...DEUDAS[0], id: 'deuda-carlos-2', nombre: 'Otra en Bs' } as Deuda;

const base = (movimientos: Movimiento[], aportes: AporteMes[] = []): DatosBorrables => ({
  categorias: CATEGORIAS,
  metas: METAS,
  deudas: [...DEUDAS, OTRA_DEUDA],
  planes: [plan, plan2],
  movimientos,
  aportes,
});

describe('borrarCategoria', () => {
  // Old rows have no "para": it comes from the category, so moving them must keep it.
  const movs = [
    mov({ persona: 'sofia', realCents: 3_000 }),
    mov({ persona: 'carlos', realCents: 2_000 }),
    mov({ persona: 'sofia', anotadoPor: 'carlos', realCents: 1_234, para: 'casa' }),
    mov({ persona: 'carlos', categoriaId: 'renta', realCents: 85_000 }),
    mov({ persona: 'sofia', categoriaId: 'mercado', realCents: 40_000 }),
    mov({ persona: 'carlos', para: 'dos', categoriaId: 'dos-salidas', realCents: 7_000 }),
    mov({ persona: 'sofia', fecha: '2026-11-05', realCents: 999 }),
  ];

  it('6. moving the expenses to another category keeps "Cuentas entre los dos" the same', () => {
    const d = base(movs);
    for (const destino of ['mercado', 'imprevisto', null]) {
      const r = borrarCategoria(d, 'mascota', destino);
      for (const mes of ['2026-11', '2026-12'])
        expect(saldoHasta(r.planes, r.categorias, r.movimientos, mes)).toEqual(
          saldoHasta(d.planes, d.categorias, d.movimientos, mes),
        );
      expect(r.movimientos.filter((m) => m.categoriaId === 'mascota')).toHaveLength(0);
      expect(r.categorias.some((c) => c.id === 'mascota')).toBe(false);
    }
  });

  it("a personal expense moved to no category is still that person's", () => {
    const d = base([mov({ persona: 'sofia', categoriaId: 's-belleza', realCents: 4_000 })]);
    const r = borrarCategoria(d, 's-belleza', null);
    expect(r.movimientos[0]?.para).toBe('sofia');
    expect(cuentaDelMes(r.planes, r.categorias, r.movimientos, '2026-12')).toEqual(
      cuentaDelMes(d.planes, d.categorias, d.movimientos, '2026-12'),
    );
  });

  it('adds the budget to the destination in every plan version, past ones included', () => {
    const d = base([]);
    const r = borrarCategoria(d, 'mascota', 'mercado');
    expect(r.planes[0]?.presupuesto.mercado).toBe(45_000 + 9_000);
    expect(r.planes[1]?.presupuesto.mercado).toBe(45_000 + 5_000);
    expect(r.planes.every((p) => !('mascota' in p.presupuesto))).toBe(true);
    for (const i of [0, 1])
      expect(totalCompartido(r.planes[i] as Plan, r.categorias)).toBe(
        totalCompartido(d.planes[i] as Plan, d.categorias),
      );
  });

  it('with no destination the budget leaves the plan', () => {
    const r = borrarCategoria(base([]), 'mascota', null);
    expect(totalCompartido(r.planes[0] as Plan, r.categorias)).toBe(
      totalCompartido(plan, CATEGORIAS) - 9_000,
    );
  });

  it('the rent cannot be deleted nor receive expenses', () => {
    const d = base(movs);
    expect(() => borrarCategoria(d, 'renta', 'mercado')).toThrow(/renta/);
    expect(destinosCategoria(d.planes, d.categorias, 'mascota').map((c) => c.id)).not.toContain('renta');
    expect(() => borrarCategoria(d, 'mascota', 'renta')).toThrow();
  });

  it('only offers categories of the same bucket', () => {
    const ids = (id: string) => destinosCategoria([plan], CATEGORIAS, id).map((c) => c.id);
    expect(ids('mascota')).toContain('imprevisto');
    expect(ids('mascota')).not.toContain('dos-salidas');
    expect(ids('s-belleza')).toEqual(['s-gym', 's-seguro', 's-gasolina', 's-libre']);
    expect(ids('dos-salidas')).toEqual(['dos-regalos', 'dos-viajes']);
    expect(() => borrarCategoria(base([]), 'mascota', 's-libre')).toThrow();
  });

  it('counts what it touches, and how many the other one wrote down', () => {
    const a = afectado(base(movs), 'categoriaId', 'mascota', 'carlos');
    expect(a).toMatchObject({ movimientos: 4, realCents: 3_000 + 2_000 + 1_234 + 999, delOtro: 2 });
  });
});

describe('borrarMeta', () => {
  const movs = [
    mov({ tipo: 'aporte', categoriaId: null, metaId: 'viaje', realCents: 20_000, planCubiertoCents: 15_000 }),
    mov({ tipo: 'retiro', categoriaId: null, metaId: 'viaje', realCents: 5_000, fecha: '2026-12-12' }),
    mov({ tipo: 'aporte', categoriaId: null, metaId: 'emergencia', persona: 'sofia', realCents: 7_000 }),
    // Covered the plan, but the line was unticked later: it counts in full.
    mov({
      tipo: 'aporte',
      categoriaId: null,
      metaId: 'emergencia',
      realCents: 13_000,
      planCubiertoCents: 12_500,
      fecha: '2026-11-03',
    }),
  ];
  const aportes = [
    ap({ clave: 'viaje', persona: 'carlos', mes: '2026-12', montoCents: 15_000 }),
    ap({ clave: 'viaje', persona: 'sofia', mes: '2026-12', montoCents: 15_000 }),
    ap({ clave: 'viaje', persona: 'carlos', mes: '2026-11', montoCents: 15_000, hecho: false }),
    ap({ clave: 'emergencia', persona: 'carlos', mes: '2026-12', montoCents: 12_500 }),
    ap({ clave: 'emergencia', persona: 'carlos', mes: '2026-11', montoCents: 12_500, hecho: false }),
    ap({ clave: 'emergencia', persona: 'sofia', mes: '2026-11', montoCents: 12_500 }),
  ];
  const metas = METAS.map((m) =>
    m.id === 'viaje'
      ? { ...m, saldoInicialCents: 50_000 }
      : m.id === 'emergencia'
        ? { ...m, saldoInicialCents: 80_000 }
        : m,
  );

  it('moves everything to the destination: the total saved stays the same', () => {
    const d = { ...base(movs, aportes), metas };
    const antes =
      saldoMeta(metas[0] as never, d.aportes, d.movimientos).saldoCents +
      saldoMeta(metas[1] as never, d.aportes, d.movimientos).saldoCents;
    const r = borrarMeta(d, 'viaje', 'emergencia');
    const emergencia = r.metas.find((m) => m.id === 'emergencia');
    expect(emergencia?.saldoInicialCents).toBe(130_000);
    expect(r.metas.some((m) => m.id === 'viaje')).toBe(false);
    expect(saldoMeta(emergencia as never, r.aportes, r.movimientos).saldoCents).toBe(antes);
    expect(r.movimientos.some((m) => m.metaId === 'viaje')).toBe(false);
    expect(r.aportes.some((a) => a.clave === 'viaje')).toBe(false);
    // Lines of the same month and person become one, with the ticked amounts added.
    const dic = r.aportes.filter(
      (a) => a.clave === 'emergencia' && a.mes === '2026-12' && a.persona === 'carlos',
    );
    expect(dic).toEqual([expect.objectContaining({ montoCents: 27_500, hecho: true })]);
    expect(r.planes[0]?.aportes.carlos.emergencia).toBe(12_500 + 15_000);
    expect(r.planes[0]?.aportes.carlos.viaje).toBeUndefined();
  });

  it('only offers shared goals or ones of the same person', () => {
    expect(destinosMeta(METAS, 'inv-carlos').map((m) => m.id)).toEqual(['viaje', 'emergencia']);
    expect(destinosMeta(METAS, 'viaje').map((m) => m.id)).toEqual(['emergencia']);
  });

  it('with no destination its movements and checklist go with it', () => {
    const r = borrarMeta(base(movs, aportes), 'viaje', null);
    expect(r.movimientos).toHaveLength(2);
    expect(r.aportes.filter((a) => a.clave === 'viaje')).toHaveLength(0);
    expect(r.planes.every((p) => !('viaje' in p.aportes.carlos))).toBe(true);
  });
});

describe('borrarDeuda', () => {
  const movs = [
    mov({
      tipo: 'pago_deuda',
      categoriaId: null,
      deudaId: 'deuda-carlos',
      moneda: 'VES',
      realCents: 10_000,
      bsCents: 10_820_000,
      tasaCompra: 1082,
    }),
  ];
  const aportes = [
    ap({ clave: 'deuda-carlos', montoCents: 10_000, tasaCompra: 1082 }),
    ap({ clave: 'deuda-carlos-2', montoCents: 5_000, tasaCompra: 1100 }),
    ap({ clave: 'deuda-carlos', mes: '2026-11', montoCents: 10_000, tasaCompra: 1050 }),
  ];

  it('moves the payments: what came off the two debts comes off the destination', () => {
    const d = base(movs, aportes);
    const pagado = (dd: DatosBorrables, id: string) => {
      const x = dd.deudas.find((y) => y.id === id) as Deuda;
      return x.saldoInicialCents - saldoDeuda(x, dd.aportes, dd.movimientos).saldoCents;
    };
    const antes = pagado(d, 'deuda-carlos') + pagado(d, 'deuda-carlos-2');
    const r = borrarDeuda(d, 'deuda-carlos', 'deuda-carlos-2');
    expect(r.deudas.map((x) => x.id)).not.toContain('deuda-carlos');
    // Bolívar amounts are rounded once instead of twice: at most one céntimo apart.
    expect(Math.abs(pagado(r, 'deuda-carlos-2') - antes)).toBeLessThanOrEqual(1);
    expect(r.planes[0]?.aportes.carlos['deuda-carlos-2']).toBe(10_000);
  });

  it('only offers debts of the same person, and deletes everything with no destination', () => {
    expect(destinosDeuda([...DEUDAS, OTRA_DEUDA], 'deuda-carlos').map((x) => x.id)).toEqual([
      'deuda-carlos-2',
    ]);
    expect(destinosDeuda([...DEUDAS, OTRA_DEUDA], 'deuda-sofia')).toEqual([]);
    const r = borrarDeuda(base(movs, aportes), 'deuda-carlos', null);
    expect(r.movimientos).toHaveLength(0);
    expect(r.aportes.map((a) => a.clave)).toEqual(['deuda-carlos-2']);
  });
});
