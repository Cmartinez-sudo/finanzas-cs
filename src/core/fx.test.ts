import { describe, expect, it } from 'vitest';
import { TasaFaltante, costoReal, tasasDelDia, usdABs } from './fx';

const hoy = { bcv: 919.82, binance: 1089.56 };

describe('costoReal (dólar real)', () => {
  it('USD costs exactly what was paid', () => {
    expect(costoReal('USD', 4000, hoy).realCents).toBe(4000);
  });

  it('$40 at BCV costs fewer real dollars than $40 cash', () => {
    const c = costoReal('USD_BCV', 4000, hoy);
    expect(c.bsCents).toBe(3_679_280); // Bs 36.792,80
    expect(c.realCents).toBe(3377); // 36.792,80 / 1.089,56 = $33.77
    expect(c.ahorroBrechaCents).toBe(623);
    expect(c.tasaBcv).toBe(919.82);
    expect(c.tasaCompra).toBe(1089.56);
  });

  it('bolívares are always worth Binance dollars', () => {
    const c = costoReal('VES', 3_679_280, hoy);
    expect(c.realCents).toBe(3377);
    expect(c.ahorroBrechaCents).toBe(0);
  });

  it('a manual purchase rate overrides Binance', () => {
    expect(costoReal('VES', 1_000_000, hoy, 1000).realCents).toBe(1000);
  });

  it('asks for the missing rate', () => {
    expect(() => costoReal('VES', 100, { bcv: 900, binance: null })).toThrow(TasaFaltante);
    expect(() => costoReal('USD_BCV', 100, { bcv: null, binance: 1000 })).toThrow(/BCV/);
  });

  it('converts real dollars to bolívares', () => expect(usdABs(1000, 1089.56)).toBe(1_089_560));
});

// The cases Carlos asked for, with made-up rates: BCV 935, BCV euro 1,050, Binance 1,082.
describe('costoReal: precio y tasa de compra', () => {
  const dia = { bcv: 935, binance: 1082, euro: 1050 };

  it('1. Bs 10.820 bought at Binance 1.082 → $10.00', () => {
    const c = costoReal('VES', 1_082_000, dia);
    expect(c.bsCents).toBe(1_082_000);
    expect(c.realCents).toBe(1000);
  });

  it('2. price $10 at BCV 935, Bs bought at 1.082 → Bs 9.350 → $8.64', () => {
    const c = costoReal('USD_BCV', 1000, dia);
    expect(c.bsCents).toBe(935_000);
    expect(c.realCents).toBe(864);
    expect(c.tasaBcv).toBe(935);
  });

  it('3. price €10 at BCV euro 1.050, Bs bought at 1.082 → Bs 10.500 → $9.70', () => {
    const c = costoReal('EUR_BCV', 1000, dia);
    expect(c.bsCents).toBe(1_050_000);
    expect(c.realCents).toBe(970);
    expect(c.tasaBcv).toBe(1050);
    expect(c.ahorroBrechaCents).toBe(0);
  });

  it('4. Bs 10.000 bought at my own rate 1.000 → $10.00', () => {
    const c = costoReal('VES', 1_000_000, dia, 1000);
    expect(c.realCents).toBe(1000);
    expect(c.tasaCompra).toBe(1000);
  });

  it('my own rate also applies to a price at BCV', () => {
    expect(costoReal('USD_BCV', 1000, dia, 1000).realCents).toBe(935);
  });

  it('asks for the euro rate when it is missing', () => {
    expect(() => costoReal('EUR_BCV', 1000, { bcv: 935, binance: 1082 })).toThrow(TasaFaltante);
    try {
      costoReal('EUR_BCV', 1000, { bcv: 935, binance: 1082, euro: null });
    } catch (e) {
      expect((e as TasaFaltante).cual).toBe('euro');
    }
  });
});

describe('tasasDelDia', () => {
  const h = {
    '2026-11-20': { bcv: 910, binance: 1080 },
    '2026-11-21': { bcv: null, binance: 1085 }, // BCV publishes nothing on Saturday
    '2026-11-23': { bcv: 919.82, binance: 1089.56 },
    '2026-12-07': { bcv: 935, binance: 1082, euro: 1013.25 },
  };
  it('uses the exact day', () => expect(tasasDelDia(h, '2026-11-23')).toMatchObject(hoy));
  it('falls back per rate to the closest earlier day', () =>
    expect(tasasDelDia(h, '2026-11-22')).toEqual({
      fecha: '2026-11-22',
      bcv: 910,
      binance: 1085,
      euro: null,
    }));
  it('returns nulls before history starts', () =>
    expect(tasasDelDia(h, '2026-01-01')).toEqual({
      fecha: '2026-01-01',
      bcv: null,
      binance: null,
      euro: null,
    }));
  it('finds the euro on the days that have it, and the closest earlier one after that', () => {
    expect(tasasDelDia(h, '2026-12-07').euro).toBe(1013.25);
    expect(tasasDelDia(h, '2026-12-08')).toMatchObject({ bcv: 935, euro: 1013.25 });
    expect(tasasDelDia(h, '2026-11-23').euro).toBeNull();
  });
});
