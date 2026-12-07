import { describe, expect, it } from 'vitest';
import {
  cuentaDelMes,
  gastadoPara,
  paraDe,
  parteCarlos,
  quienDebe,
  quienPagaCasa,
  rentaId,
  saldoHasta,
} from './cuentas';
import { CATEGORIAS, PLAN } from './fixtures';
import type { Movimiento, Plan } from './model';

// Made-up incomes 5,238 / 4,762 → Carlos's share 52.38 %. Rent budget $1,000.
const plan: Plan = {
  ...PLAN,
  vigenteDesde: '2026-01',
  ingresos: { carlos: 523_800, sofia: 476_200 },
  presupuesto: { ...PLAN.presupuesto, renta: 100_000 },
};
const PLANES = [plan];

let n = 0;
const mov = (o: Partial<Movimiento>): Movimiento => ({
  id: `m${++n}`,
  fecha: '2026-12-10',
  tipo: 'gasto',
  persona: 'carlos',
  para: 'casa',
  anotadoPor: o.persona ?? 'carlos',
  categoriaId: 'mercado',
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
const renta = mov({ persona: 'carlos', categoriaId: 'renta', realCents: 100_000 });
const sofiaCasa = (c: number, fecha = '2026-12-10') => mov({ persona: 'sofia', realCents: c, fecha });
const carlosCasa = (c: number) => mov({ persona: 'carlos', realCents: c });
const neto = (movs: Movimiento[], mes = '2026-12') => cuentaDelMes(PLANES, CATEGORIAS, movs, mes).neto;

describe('cuentas entre los dos: the cases agreed with Carlos and Sofía', () => {
  it('1. Sofía 1,300 in the house, Carlos 80 extra → Carlos owes $119.04', () => {
    const c = cuentaDelMes(PLANES, CATEGORIAS, [renta, sofiaCasa(130_000), carlosCasa(8_000)], '2026-12');
    expect(c.excedenteCents).toBe(38_000);
    expect(c.parteCarlosCents).toBe(19_904); // 0.5238 × 380 = 199.044 → 199.04
    expect(c.neto).toBe(11_904);
  });
  it('2. Sofía 800, Carlos no extra → Sofía owes $200', () =>
    expect(neto([renta, sofiaCasa(80_000)])).toBe(-20_000));
  it('3. Sofía 800, Carlos 100 extra → Sofía owes $247.62', () =>
    expect(neto([renta, sofiaCasa(80_000), carlosCasa(10_000)])).toBe(-24_762));
  it('4. a $60 dinner Carlos paid "for both" → Sofía owes $30', () =>
    expect(neto([renta, sofiaCasa(100_000), mov({ para: 'dos', categoriaId: null, realCents: 6_000 })])).toBe(
      -3_000,
    ));
  it("5. Carlos pays Sofía's $220 gym → Sofía owes $220", () =>
    expect(
      neto([renta, sofiaCasa(100_000), mov({ para: 'sofia', categoriaId: 's-gym', realCents: 22_000 })]),
    ).toBe(-22_000));
  it('6. an unsettled month carries over; "Saldar" brings it to $0', () => {
    const dic = [renta, sofiaCasa(80_000)];
    const ene = [{ ...renta, id: 'r2', fecha: '2027-01-01' }, sofiaCasa(100_000, '2027-01-10')];
    const s = saldoHasta(PLANES, CATEGORIAS, [...dic, ...ene], '2027-01');
    expect(s).toMatchObject({ anterior: -20_000, total: -20_000 });
    const pago = mov({
      tipo: 'saldo',
      persona: 'sofia',
      para: 'carlos',
      categoriaId: null,
      realCents: 20_000,
      fecha: '2027-01-31',
    });
    expect(saldoHasta(PLANES, CATEGORIAS, [...dic, ...ene, pago], '2027-01').total).toBe(0);
  });
  it('6b. a partial payment leaves the rest for next month', () => {
    const pago = mov({
      tipo: 'saldo',
      persona: 'sofia',
      para: 'carlos',
      categoriaId: null,
      realCents: 20_000,
    });
    const s = saldoHasta(PLANES, CATEGORIAS, [renta, sofiaCasa(80_000), carlosCasa(10_000), pago], '2026-12');
    expect(s.total).toBe(-4_762);
    expect(
      saldoHasta(PLANES, CATEGORIAS, [renta, sofiaCasa(80_000), carlosCasa(10_000), pago], '2027-01').total,
    ).toBe(-4_762 - 100_000);
  });
  it('7. a bolívar expense counts by its frozen real cost', () => {
    const bs = mov({
      persona: 'sofia',
      moneda: 'VES',
      montoCents: 87_000_000,
      tasaCompra: 1087.5,
      bsCents: 87_000_000,
      realCents: 80_000,
    });
    expect(neto([renta, bs])).toBe(-20_000);
  });
  it('8. November 2026 makes no balance', () => {
    const nov = [renta, sofiaCasa(10_000)].map((m) => ({ ...m, fecha: '2026-11-10' }));
    expect(neto(nov, '2026-11')).toBe(0);
    expect(saldoHasta(PLANES, CATEGORIAS, nov, '2026-11').total).toBe(0);
    expect(saldoHasta(PLANES, CATEGORIAS, nov, '2026-12')).toMatchObject({ anterior: 0, total: -100_000 });
  });
});

describe('cuentas entre los dos: other rules', () => {
  it('own expenses do not count', () =>
    expect(
      neto([renta, sofiaCasa(100_000), mov({ para: 'carlos', categoriaId: 'c-gym', realCents: 5_000 })]),
    ).toBe(0));
  it('if Sofía pays the rent "for Carlos", Carlos owes it all and her house total is unchanged', () => {
    const c = cuentaDelMes(
      PLANES,
      CATEGORIAS,
      [
        mov({ persona: 'sofia', para: 'carlos', categoriaId: 'renta', realCents: 100_000 }),
        sofiaCasa(100_000),
      ],
      '2026-12',
    );
    expect(c.sofiaCasaCents).toBe(100_000);
    expect(c.neto).toBe(100_000);
  });
  it('rent written as a house expense never counts, whoever paid it', () =>
    expect(
      neto([renta, sofiaCasa(100_000), mov({ persona: 'sofia', categoriaId: 'renta', realCents: 5_000 })]),
    ).toBe(0));
  it('an expense without category counts for whom it is', () =>
    expect(
      neto([renta, sofiaCasa(80_000), mov({ persona: 'sofia', categoriaId: null, realCents: 20_000 })]),
    ).toBe(0));
  it('old rows without "para" are read from the category', () => {
    const viejo = mov({ para: null, categoriaId: 's-gym', realCents: 22_000 });
    expect(paraDe(viejo, CATEGORIAS)).toBe('sofia');
    expect(paraDe(mov({ para: null, categoriaId: 'imprevisto' }), CATEGORIAS)).toBe('casa');
    expect(neto([renta, sofiaCasa(100_000), viejo])).toBe(-22_000);
  });
  it('"los dos" is added up for the month and halved once', () =>
    expect(
      neto([
        renta,
        sofiaCasa(100_000),
        mov({ persona: 'sofia', para: 'dos', categoriaId: null, realCents: 1_001 }),
        mov({ persona: 'sofia', para: 'dos', categoriaId: null, realCents: 1_001 }),
      ]),
    ).toBe(1_001));
  it('Carlos paying Sofía lowers what he owes', () => {
    const pago = mov({
      tipo: 'saldo',
      persona: 'carlos',
      para: 'sofia',
      categoriaId: null,
      realCents: 11_904,
    });
    expect(neto([renta, sofiaCasa(130_000), carlosCasa(8_000), pago])).toBe(0);
  });
  it('the rent is the category chosen in the plan, else the house one named "Renta"', () => {
    expect(rentaId(plan, CATEGORIAS)).toBe('renta');
    expect(rentaId({ ...plan, rentaId: 'condominio' }, CATEGORIAS)).toBe('condominio');
    expect(rentaId({ ...plan, rentaId: 'no-existe' }, CATEGORIAS)).toBe('renta');
    expect(rentaId(null, [])).toBeNull();
  });
  it('the split is always by income, whatever the plan "reparto" says', () => {
    expect(parteCarlos({ ...plan, reparto: { tipo: 'mitad' } })).toEqual({ num: 523_800, den: 1_000_000 });
    expect(parteCarlos({ ...plan, ingresos: { carlos: 0, sofia: 0 } })).toEqual({ num: 1, den: 2 });
  });
  it('says who owes whom', () => {
    expect(quienDebe(-24_762)).toEqual({ de: 'sofia', a: 'carlos', montoCents: 24_762 });
    expect(quienDebe(11_904)).toEqual({ de: 'carlos', a: 'sofia', montoCents: 11_904 });
    expect(quienDebe(0)).toBeNull();
  });
});

describe('gastadoPara', () => {
  it('counts what is for a person, whoever paid, and leaves out the house and "los dos"', () => {
    const movs = [
      mov({ persona: 'carlos', para: 'sofia', categoriaId: 's-gym', realCents: 22_000 }),
      mov({ persona: 'sofia', para: 'sofia', categoriaId: 's-libre', realCents: 3_000 }),
      mov({ persona: 'sofia', para: 'dos', categoriaId: null, realCents: 6_000 }),
      sofiaCasa(10_000),
    ];
    expect(gastadoPara(movs, CATEGORIAS, '2026-12', 'sofia')).toBe(25_000);
    expect(gastadoPara(movs, CATEGORIAS, '2026-12', 'carlos')).toBe(0);
  });
});

describe('quienPagaCasa (la torta de Inicio)', () => {
  // Case 5: Carlos rent $1,000 (plan) + groceries $80; Sofía groceries $1,300 → 45.4 % / 54.6 %.
  it('credits Carlos with the rent of the plan and splits by who paid', () => {
    const r = quienPagaCasa(
      PLANES,
      CATEGORIAS,
      [renta, mov({ persona: 'carlos', realCents: 8_000 }), sofiaCasa(130_000)],
      '2026-12',
    );
    expect(r.carlosCents).toBe(108_000);
    expect(r.sofiaCents).toBe(130_000);
    expect(r.carlosDecimas).toBe(454);
    expect(1000 - (r.carlosDecimas as number)).toBe(546);
  });

  it('does not add the rent written down as an expense on top of the plan', () => {
    const sin = quienPagaCasa(PLANES, CATEGORIAS, [], '2026-12');
    const con = quienPagaCasa(PLANES, CATEGORIAS, [renta], '2026-12');
    expect(con).toEqual(sin);
    expect(sin.carlosCents).toBe(100_000);
    expect(sin.carlosDecimas).toBe(1000);
  });

  it('counts imprevistos and "Los dos" by who paid; not personal things nor "Saldar"', () => {
    const r = quienPagaCasa(
      PLANES,
      CATEGORIAS,
      [
        mov({ persona: 'sofia', categoriaId: 'imprevisto', realCents: 5_000 }),
        mov({ persona: 'sofia', para: 'dos', categoriaId: 'dos-salidas', realCents: 6_000 }),
        mov({ persona: 'carlos', para: 'dos', categoriaId: null, realCents: 2_000 }),
        mov({ persona: 'sofia', para: 'carlos', categoriaId: null, realCents: 9_999 }),
        mov({ persona: 'carlos', para: 'carlos', categoriaId: 'c-gym', realCents: 9_999 }),
        mov({ tipo: 'saldo', persona: 'carlos', para: 'sofia', categoriaId: null, realCents: 50_000 }),
      ],
      '2026-12',
    );
    expect(r.sofiaCents).toBe(11_000);
    expect(r.carlosCents).toBe(102_000);
  });

  it('is empty with no plan and no expenses', () => {
    const r = quienPagaCasa([], CATEGORIAS, [], '2026-12');
    expect(r.totalCents).toBe(0);
    expect(r.carlosDecimas).toBeNull();
  });
});
