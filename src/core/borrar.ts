/**
 * Deleting a category, a goal or a debt for good, moving what it had somewhere else first.
 * Pure functions over the data; the demo uses them directly and supabase/migrations/003 does the same
 * in SQL (borrar_categoria, borrar_meta, borrar_deuda). Keep both in step.
 *
 * - Category: its expenses go to `destino` (same group, never the rent) or to no category. Each expense
 *   keeps who it was for, so "Cuentas entre los dos" doesn't change. Its budget is added to the
 *   destination's in every plan version, past ones included.
 * - Goal: contributions, withdrawals, ticked checklist lines, planned contributions and the starting
 *   balance go to `destino`; with no destination they are deleted with it.
 * - Debt: the same, except the starting balance (the debt is gone).
 * Checklist lines of the same month and person are merged so fund and debt balances stay the same.
 */
import { roundHalfAway, type Cents } from './money';
import { paraDe, rentaId } from './cuentas';
import type { AporteMes, Categoria, Deuda, Meta, Movimiento, Persona, Plan } from './model';

export interface DatosBorrables {
  categorias: Categoria[];
  metas: Meta[];
  deudas: Deuda[];
  planes: Plan[];
  movimientos: Movimiento[];
  aportes: AporteMes[];
}

/** Which "bucket" a category's expenses belong to: the house (casa + imprevisto), los dos, or a person. */
const cubo = (c: Categoria): string =>
  c.grupo === 'personal' ? `p:${c.persona}` : c.grupo === 'dos' ? 'dos' : 'casa';

/** Categories that are the rent in some plan version (or, with no plans, the one named "Renta"). */
export function categoriasRenta(planes: readonly Plan[], cats: readonly Categoria[]): Set<string> {
  const ids = new Set<string>();
  for (const p of planes.length ? planes : [null]) {
    const id = rentaId(p, cats);
    if (id) ids.add(id);
  }
  return ids;
}

export const esRenta = (planes: readonly Plan[], cats: readonly Categoria[], id: string): boolean =>
  categoriasRenta(planes, cats).has(id);

/** Where a category's expenses can go: active categories of the same bucket, never the rent. */
export function destinosCategoria(
  planes: readonly Plan[],
  cats: readonly Categoria[],
  id: string,
): Categoria[] {
  const c = cats.find((x) => x.id === id);
  if (!c) return [];
  const renta = categoriasRenta(planes, cats);
  return cats
    .filter((x) => x.id !== id && !x.archivada && !renta.has(x.id) && cubo(x) === cubo(c))
    .sort((a, b) => a.grupo.localeCompare(b.grupo) || a.orden - b.orden);
}

/** Where a goal's money can go: another active goal that is shared or belongs to the same person. */
export function destinosMeta(metas: readonly Meta[], id: string): Meta[] {
  const m = metas.find((x) => x.id === id);
  if (!m) return [];
  return metas
    .filter((x) => x.id !== id && !x.archivada && (x.persona === null || x.persona === m.persona))
    .sort((a, b) => a.orden - b.orden);
}

/** Where a debt's payments can go: another active debt of the same person. */
export function destinosDeuda(deudas: readonly Deuda[], id: string): Deuda[] {
  const d = deudas.find((x) => x.id === id);
  if (!d) return [];
  return deudas.filter((x) => x.id !== id && !x.archivada && x.persona === d.persona);
}

export interface Afectado {
  movimientos: number;
  realCents: Cents;
  /** Movements the given person did not write down. */
  delOtro: number;
  /** Ticked checklist lines (goals and debts). */
  marcados: number;
}

/** What deleting would touch, for the confirmation. */
export function afectado(
  d: Pick<DatosBorrables, 'movimientos' | 'aportes'>,
  campo: 'categoriaId' | 'metaId' | 'deudaId',
  id: string,
  yo: Persona,
): Afectado {
  const movs = d.movimientos.filter((m) => m[campo] === id);
  return {
    movimientos: movs.length,
    realCents: movs.reduce((t, m) => t + m.realCents, 0),
    delOtro: movs.filter((m) => m.anotadoPor !== yo).length,
    marcados: campo === 'categoriaId' ? 0 : d.aportes.filter((a) => a.clave === id && a.hecho).length,
  };
}

/** Moves a key's amount onto another key in a map (adding), or drops it. */
function pasarClave(map: Record<string, Cents>, id: string, destino: string | null): Record<string, Cents> {
  if (!(id in map)) return map;
  const { [id]: v, ...resto } = map;
  if (destino && v) resto[destino] = (resto[destino] ?? 0) + v;
  return resto;
}

export function borrarCategoria(d: DatosBorrables, id: string, destino: string | null): DatosBorrables {
  if (esRenta(d.planes, d.categorias, id)) throw new Error('La categoría de la renta no se puede borrar');
  if (destino && !destinosCategoria(d.planes, d.categorias, id).some((c) => c.id === destino))
    throw new Error('Destino inválido');
  return {
    ...d,
    categorias: d.categorias.filter((c) => c.id !== id),
    movimientos: d.movimientos.map((m) =>
      m.tipo === 'gasto' && m.categoriaId === id
        ? { ...m, para: paraDe(m, d.categorias), categoriaId: destino }
        : m,
    ),
    planes: d.planes.map((p) => {
      const { [id]: _quien, ...pagos } = p.pagosCompartidos;
      return { ...p, presupuesto: pasarClave(p.presupuesto, id, destino), pagosCompartidos: pagos };
    }),
  };
}

/**
 * Moves the checklist lines of `id` to `destino`. Where both have a line for the same month and person,
 * they become one: the ticked amounts are added and the rate is averaged by amount, so what they add to
 * a fund or take off a debt (amount × rate for a debt in bolívares) stays the same.
 */
export function fusionarAportes(aportes: readonly AporteMes[], id: string, destino: string): AporteMes[] {
  const llave = (a: AporteMes) => `${a.mes}|${a.persona}`;
  const delDestino = new Map(aportes.filter((a) => a.clave === destino).map((a) => [llave(a), a]));
  const fusionados = new Map<string, AporteMes>();
  for (const a of aportes) {
    if (a.clave !== id) continue;
    const b = delDestino.get(llave(a));
    if (!b) {
      fusionados.set(llave(a), { ...a, clave: destino });
      continue;
    }
    const marcados = [a, b].filter((x) => x.hecho);
    if (!marcados.length) {
      fusionados.set(llave(a), b);
      continue;
    }
    const monto = marcados.reduce((t, x) => t + x.montoCents, 0);
    const conTasa = marcados.filter((x) => x.tasaCompra);
    const tasa =
      conTasa.length === marcados.length && monto > 0
        ? marcados.reduce((t, x) => t + x.montoCents * (x.tasaCompra as number), 0) / monto
        : (b.tasaCompra ?? a.tasaCompra);
    fusionados.set(llave(a), { ...b, montoCents: monto, hecho: true, tasaCompra: tasaGuardada(tasa) });
  }
  return [
    ...aportes.filter((a) => a.clave !== id && !(a.clave === destino && fusionados.has(llave(a)))),
    ...fusionados.values(),
  ];
}

/**
 * Before merging checklists, a contribution only counts its "covered by the plan" part as covered
 * while its own line is ticked. Lines that were not ticked stop covering, so merging can't change it.
 */
function cubiertoSoloSiMarcado(
  movs: readonly Movimiento[],
  aportes: readonly AporteMes[],
  claves: readonly string[],
): Movimiento[] {
  const marcado = (m: Movimiento, clave: string) =>
    aportes.some(
      (a) => a.clave === clave && a.mes === m.fecha.slice(0, 7) && a.persona === m.persona && a.hecho,
    );
  return movs.map((m) =>
    m.tipo === 'aporte' &&
    m.metaId &&
    claves.includes(m.metaId) &&
    m.planCubiertoCents > 0 &&
    !marcado(m, m.metaId)
      ? { ...m, planCubiertoCents: 0 }
      : m,
  );
}

const pasarPlan = (p: Plan, id: string, destino: string | null): Plan => ({
  ...p,
  aportes: {
    carlos: pasarClave(p.aportes.carlos ?? {}, id, destino),
    sofia: pasarClave(p.aportes.sofia ?? {}, id, destino),
  },
});

export function borrarMeta(d: DatosBorrables, id: string, destino: string | null): DatosBorrables {
  const meta = d.metas.find((m) => m.id === id);
  if (!meta) return d;
  if (destino && !destinosMeta(d.metas, id).some((m) => m.id === destino))
    throw new Error('Destino inválido');
  if (!destino)
    return {
      ...d,
      metas: d.metas.filter((m) => m.id !== id),
      movimientos: d.movimientos.filter((m) => m.metaId !== id),
      aportes: d.aportes.filter((a) => a.clave !== id),
      planes: d.planes.map((p) => pasarPlan(p, id, null)),
    };
  const movs = cubiertoSoloSiMarcado(d.movimientos, d.aportes, [id, destino]);
  return {
    ...d,
    metas: d.metas
      .filter((m) => m.id !== id)
      .map((m) =>
        m.id === destino ? { ...m, saldoInicialCents: m.saldoInicialCents + meta.saldoInicialCents } : m,
      ),
    movimientos: movs.map((m) => (m.metaId === id ? { ...m, metaId: destino } : m)),
    aportes: fusionarAportes(d.aportes, id, destino),
    planes: d.planes.map((p) => pasarPlan(p, id, destino)),
  };
}

export function borrarDeuda(d: DatosBorrables, id: string, destino: string | null): DatosBorrables {
  if (!d.deudas.some((x) => x.id === id)) return d;
  if (destino && !destinosDeuda(d.deudas, id).some((x) => x.id === destino))
    throw new Error('Destino inválido');
  return {
    ...d,
    deudas: d.deudas.filter((x) => x.id !== id),
    movimientos: destino
      ? d.movimientos.map((m) => (m.deudaId === id ? { ...m, deudaId: destino } : m))
      : d.movimientos.filter((m) => m.deudaId !== id),
    aportes: destino ? fusionarAportes(d.aportes, id, destino) : d.aportes.filter((a) => a.clave !== id),
    planes: d.planes.map((p) => pasarPlan(p, id, destino)),
  };
}

/** Rounds a merged average rate the way the database stores it (numeric(14,4)). */
export const tasaGuardada = (t: number | null): number | null =>
  t === null ? null : roundHalfAway(t * 10_000) / 10_000;
