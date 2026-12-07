import { describe, expect, it } from 'vitest';
import { generarDemo } from './demo';
import { RespaldoInvalido, validarRespaldo } from './respaldo';
import { combinarTasas } from './tasas';
import { saldoDeuda } from '../core/plan';
import { saldoHasta } from '../core/cuentas';

describe('combinarTasas', () => {
  const publicadas = {
    hoy: { fecha: '2026-11-23', bcv: 919.82, binance: 1089.56, fuente: 'BCV; Binance' },
    historial: { '2026-11-22': { bcv: null, binance: 1080 } },
  };
  it('adds today to the history and shows it', () => {
    const r = combinarTasas(publicadas, {});
    expect(r.historial['2026-11-23']).toEqual({ bcv: 919.82, binance: 1089.56, euro: null });
    expect(r.tasaHoy).toMatchObject({ fecha: '2026-11-23', manual: false, fuente: 'BCV; Binance' });
  });
  it('lets a manual correction win for its day', () => {
    const r = combinarTasas(publicadas, { '2026-11-23': { bcv: 920, binance: 1100 } });
    expect(r.historial['2026-11-23']).toEqual({ bcv: 920, binance: 1100, euro: null });
    expect(r.tasaHoy).toMatchObject({ bcv: 920, manual: true });
  });
  it('keeps the automatic euro unless it was corrected by hand', () => {
    const conEuro = { ...publicadas, hoy: { ...publicadas.hoy, euro: 1013.25 } };
    expect(combinarTasas(conEuro, {}).tasaHoy?.euro).toBe(1013.25);
    expect(combinarTasas(conEuro, { '2026-11-23': { bcv: 920, binance: 1100 } }).tasaHoy?.euro).toBe(1013.25);
    expect(
      combinarTasas(conEuro, { '2026-11-23': { bcv: 920, binance: 1100, euro: 1020 } }).tasaHoy?.euro,
    ).toBe(1020);
  });
  it('handles no rates at all', () =>
    expect(combinarTasas({ hoy: null, historial: {} }, {}).tasaHoy).toBeNull());
});

describe('demo data', () => {
  const d = generarDemo(new Date(2026, 10, 23));
  it('is deterministic', () => expect(generarDemo(new Date(2026, 10, 23))).toEqual(d));
  it('covers April to November with real-dollar costs', () => {
    expect(d.movimientos.length).toBeGreaterThan(200);
    expect(d.movimientos.every((m) => m.fecha >= '2026-04-01' && m.fecha <= '2026-11-23')).toBe(true);
    const bs = d.movimientos.filter((m) => m.moneda !== 'USD');
    expect(bs.length).toBeGreaterThan(20);
    expect(bs.every((m) => m.tasaCompra && m.realCents > 0)).toBe(true);
  });
  it('pays the bolívar loan off while the plan is in its first stage', () => {
    const deuda = d.deudas.find((x) => x.moneda === 'VES');
    expect(deuda).toBeDefined();
    if (deuda) expect(saldoDeuda(deuda, d.aportes, d.movimientos).saldoCents).toBe(0);
  });
  it('round-trips through backup validation', () => {
    const { historial: _h, ...datos } = d;
    expect(() => validarRespaldo({ version: 3, exportado: '', datos })).not.toThrow();
  });
});

describe('validarRespaldo', () => {
  it('rejects other files', () => {
    expect(() => validarRespaldo({ version: 2, docs: [] })).toThrow(RespaldoInvalido);
    expect(() => validarRespaldo(null)).toThrow(RespaldoInvalido);
  });
  it('rejects bad movements', () => {
    const { historial: _h, ...datos } = generarDemo(new Date(2026, 4, 2));
    const malo = { ...datos, movimientos: [{ ...datos.movimientos[0], montoCents: -5 }] };
    expect(() => validarRespaldo({ version: 3, exportado: '', datos: malo })).toThrow(/movimientos/);
  });
});

describe('demo data in December 2026', () => {
  const d = generarDemo(new Date(2026, 11, 18));
  const dic = d.movimientos.filter((m) => m.fecha >= '2026-12-01');
  it('says who each December expense is for and leaves out the house transfer', () => {
    expect(dic.length).toBeGreaterThan(10);
    expect(dic.every((m) => m.tipo !== 'gasto' || m.para !== null)).toBe(true);
    expect(dic.some((m) => m.para === 'dos')).toBe(true);
    expect(d.aportes.some((a) => a.mes === '2026-12' && a.clave === 'ajuste-casa')).toBe(false);
  });
  it('makes a balance between the two', () =>
    expect(saldoHasta(d.planes, d.categorias, d.movimientos, '2026-12').total).not.toBe(0));
  it('has prices in euros at BCV, and backups with them load', () => {
    const { historial: _h, ...datos } = d;
    expect(d.movimientos.some((m) => m.moneda === 'EUR_BCV' && m.tasaBcv !== null)).toBe(true);
    expect(() => validarRespaldo({ version: 3, exportado: '', datos })).not.toThrow();
  });
  it('older backups without "para" or "anotadoPor" still load', () => {
    const { historial: _h, ...datos } = generarDemo(new Date(2026, 4, 2));
    const viejos = datos.movimientos.map(({ para: _p, anotadoPor: _a, ...m }) => m);
    const r = validarRespaldo({ version: 3, exportado: '', datos: { ...datos, movimientos: viejos } });
    expect(r.datos.movimientos.every((m) => m.anotadoPor === m.persona && m.para === null)).toBe(true);
  });
});
