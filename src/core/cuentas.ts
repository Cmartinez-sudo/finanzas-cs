/**
 * "Cuentas entre los dos": who owes whom, month by month, from INICIO_CUENTAS on.
 * Sign convention: a positive balance means Carlos owes Sofía; negative, Sofía owes Carlos.
 *
 * House (groups casa + imprevisto, rent excluded): Sofía covers the first R (the month's rent budget),
 * Carlos pays the rent. If Sofía stays under R she owes the difference. What goes over R (Sofía's excess
 * plus whatever Carlos paid in the house besides the rent) is split by income.
 *   E = max(S − R, 0) + C
 *   neto_casa = rC·E − C − max(R − S, 0)
 * "Los dos": 50/50. Paying something that is the other's: they owe 100 %. Own expenses don't count.
 * Rounding: amounts are added up for the month and rounded to the cent once.
 */
import { roundHalfAway, type Cents } from './money';
import { rangoMeses } from './fechas';
import {
  INICIO_CUENTAS,
  mesDe,
  type Categoria,
  type Movimiento,
  type Para,
  type Persona,
  type Plan,
} from './model';
import { planDelMes } from './plan';

/** Who an expense is for. Old rows have no `para`: it comes from the category. */
export function paraDe(m: Movimiento, cats: readonly Categoria[]): Para {
  if (m.para) return m.para;
  const c = m.categoriaId ? cats.find((x) => x.id === m.categoriaId) : undefined;
  if (!c) return 'casa';
  if (c.grupo === 'personal') return c.persona ?? m.persona;
  return c.grupo === 'dos' ? 'dos' : 'casa';
}

/** Real dollars spent in a month on things that are for a person, whoever paid ("Te queda"). */
export function gastadoPara(
  movs: readonly Movimiento[],
  cats: readonly Categoria[],
  mes: string,
  p: Persona,
): Cents {
  let t = 0;
  for (const m of movs)
    if (m.tipo === 'gasto' && mesDe(m.fecha) === mes && paraDe(m, cats) === p) t += m.realCents;
  return t;
}

/** The rent category: the one chosen in the plan, else the active house category named "Renta". */
export function rentaId(plan: Plan | null, cats: readonly Categoria[]): string | null {
  if (plan?.rentaId && cats.some((c) => c.id === plan.rentaId)) return plan.rentaId;
  const c = cats.find((x) => x.grupo === 'casa' && !x.archivada && x.nombre.trim().toLowerCase() === 'renta');
  return c?.id ?? null;
}

/** Carlos's share of what goes over the rent: his income over both incomes (half if there are none). */
export function parteCarlos(plan: Plan | null): { num: number; den: number } {
  const c = Math.max(0, plan?.ingresos.carlos ?? 0),
    s = Math.max(0, plan?.ingresos.sofia ?? 0);
  return c + s > 0 ? { num: c, den: c + s } : { num: 1, den: 2 };
}

export interface CuentaMes {
  mes: string;
  /** Rent budget of the month. */
  rentaCents: Cents;
  /** What Sofía paid in the house (rent excluded). */
  sofiaCasaCents: Cents;
  /** What Carlos paid in the house besides the rent. */
  carlosCasaCents: Cents;
  /** Over the rent, to split by income: max(S − R, 0) + C. */
  excedenteCents: Cents;
  /** Carlos's share of the excess, rounded once: rC·E. */
  parteCarlosCents: Cents;
  /** 0..1, for display. */
  pctCarlos: number;
  /** What Sofía fell short of the rent: max(R − S, 0). */
  faltaSofiaCents: Cents;
  netoCasa: Cents;
  /** "Los dos" paid by each one. */
  dosCarlosCents: Cents;
  dosSofiaCents: Cents;
  netoDos: Cents;
  /** Things one paid that were the other's. */
  netoDelOtro: Cents;
  /** Payments between the two ("Saldar"). */
  netoPagos: Cents;
  /** Everything above. */
  neto: Cents;
}

const vacia = (mes: string): CuentaMes => ({
  mes,
  rentaCents: 0,
  sofiaCasaCents: 0,
  carlosCasaCents: 0,
  excedenteCents: 0,
  parteCarlosCents: 0,
  pctCarlos: 0,
  faltaSofiaCents: 0,
  netoCasa: 0,
  dosCarlosCents: 0,
  dosSofiaCents: 0,
  netoDos: 0,
  netoDelOtro: 0,
  netoPagos: 0,
  neto: 0,
});

/** One month of the accounts. Months before INICIO_CUENTAS give all zeros. */
export function cuentaDelMes(
  planes: readonly Plan[],
  cats: readonly Categoria[],
  movs: readonly Movimiento[],
  mes: string,
): CuentaMes {
  const r = vacia(mes);
  if (mes < INICIO_CUENTAS) return r;
  const plan = planDelMes(planes, mes);
  const renta = rentaId(plan, cats);
  r.rentaCents = renta && plan ? (plan.presupuesto[renta] ?? 0) : 0;
  let delOtro = 0,
    pagos = 0;
  for (const m of movs) {
    if (mesDe(m.fecha) !== mes) continue;
    if (m.tipo === 'saldo') {
      // Carlos paying Sofía lowers what he owes; Sofía paying Carlos raises it.
      pagos += m.persona === 'carlos' ? -m.realCents : m.realCents;
      continue;
    }
    if (m.tipo !== 'gasto') continue;
    const para = paraDe(m, cats);
    if (para === 'casa') {
      if (renta && m.categoriaId === renta) continue;
      if (m.persona === 'sofia') r.sofiaCasaCents += m.realCents;
      else r.carlosCasaCents += m.realCents;
    } else if (para === 'dos') {
      if (m.persona === 'carlos') r.dosCarlosCents += m.realCents;
      else r.dosSofiaCents += m.realCents;
    } else if (para !== m.persona) {
      // Sofía paid something of Carlos's → Carlos owes it (+); and the other way round.
      delOtro += m.persona === 'sofia' ? m.realCents : -m.realCents;
    }
  }
  const R = r.rentaCents,
    S = r.sofiaCasaCents,
    C = r.carlosCasaCents;
  const rc = parteCarlos(plan);
  r.excedenteCents = Math.max(S - R, 0) + C;
  r.parteCarlosCents = roundHalfAway((r.excedenteCents * rc.num) / rc.den);
  r.pctCarlos = rc.num / rc.den;
  r.faltaSofiaCents = Math.max(R - S, 0);
  r.netoCasa = r.parteCarlosCents - C - r.faltaSofiaCents;
  r.netoDos = roundHalfAway((r.dosSofiaCents - r.dosCarlosCents) / 2);
  r.netoDelOtro = delOtro;
  r.netoPagos = pagos;
  r.neto = r.netoCasa + r.netoDos + r.netoDelOtro + r.netoPagos;
  return r;
}

export interface Saldo {
  /** Balance at the end of the month, everything included. Positive: Carlos owes Sofía. */
  total: Cents;
  /** Carried from earlier months. */
  anterior: Cents;
  mes: CuentaMes;
}

/** Running balance up to the end of a month: every month since INICIO_CUENTAS added up. */
export function saldoHasta(
  planes: readonly Plan[],
  cats: readonly Categoria[],
  movs: readonly Movimiento[],
  mes: string,
): Saldo {
  const actual = cuentaDelMes(planes, cats, movs, mes);
  let anterior = 0;
  if (mes > INICIO_CUENTAS)
    for (const m of rangoMeses(INICIO_CUENTAS, mes).slice(0, -1))
      anterior += cuentaDelMes(planes, cats, movs, m).neto;
  return { total: anterior + actual.neto, anterior, mes: actual };
}

/** Who owes whom for a balance: null when they are even. */
export function quienDebe(saldo: Cents): { de: Persona; a: Persona; montoCents: Cents } | null {
  if (saldo === 0) return null;
  return saldo > 0
    ? { de: 'carlos', a: 'sofia', montoCents: saldo }
    : { de: 'sofia', a: 'carlos', montoCents: -saldo };
}

export interface QuienPagaCasa {
  carlosCents: Cents;
  sofiaCents: Cents;
  totalCents: Cents;
  /** Carlos's share in tenths of a percent (454 = 45.4 %); Sofía's is 1000 minus this. null when empty. */
  carlosDecimas: number | null;
}

/**
 * Who paid the shared expenses of a month (the pie chart in Inicio), in real dollars: the house
 * (groups casa + imprevisto) and "Los dos". Carlos is credited with the month's rent budget, like the
 * balance does, so rent expenses written down are not added again. Payments between the two don't count.
 */
export function quienPagaCasa(
  planes: readonly Plan[],
  cats: readonly Categoria[],
  movs: readonly Movimiento[],
  mes: string,
): QuienPagaCasa {
  const c = cuentaDelMes(planes, cats, movs, mes);
  const carlosCents = c.rentaCents + c.carlosCasaCents + c.dosCarlosCents;
  const sofiaCents = c.sofiaCasaCents + c.dosSofiaCents;
  const totalCents = carlosCents + sofiaCents;
  return {
    carlosCents,
    sofiaCents,
    totalCents,
    carlosDecimas: totalCents > 0 ? Math.round((carlosCents * 1000) / totalCents) : null,
  };
}
