/** Gastos: every movement of the month from both of them, grouped by day, with the budgets folded below. */
import { diaLegible } from '../core/fechas';
import { fmtBs, fmtEUR, fmtUSD, sumCents } from '../core/money';
import { INICIO_CUENTAS, PERSONAS, mesDe, type Movimiento } from '../core/model';
import { paraDe, rentaId } from '../core/cuentas';
import { catsGrupo, catsPersona, destino, movsDelMes, plan as planDe } from '../app/selectores';
import type { Estado } from '../app/store';
import type { Datos } from '../data/repo';
import { onClick } from '../ui/eventos';
import { html, type Html } from '../ui/html';
import { icon } from '../ui/icons';
import { NOMBRE, t } from '../strings';
import { bloquePresupuesto, cabecera, selectorMes, vacio } from './comunes';
import { abrirMovimiento } from './movimiento';

/**
 * Second line of a row: group (or, for a named expense, its category) · who paid
 * (· "se reparte" for Carlos's house extras).
 */
function subtitulo(d: Datos, e: Estado, m: Movimiento, primero: string): string {
  const partes = [primero];
  if (m.tipo === 'gasto' || m.tipo === 'saldo') {
    if (m.tipo === 'gasto') partes.push(t.pago(m.persona, e.persona));
    if (
      m.tipo === 'gasto' &&
      mesDe(m.fecha) >= INICIO_CUENTAS &&
      m.persona === 'carlos' &&
      paraDe(m, d.categorias) === 'casa' &&
      m.categoriaId !== rentaId(planDe(d, mesDe(m.fecha)), d.categorias)
    )
      partes.push(t.seReparte);
  } else partes.push(m.persona === e.persona ? t.tu : NOMBRE[m.persona]);
  if (m.anotadoPor !== m.persona && m.anotadoPor !== e.persona) partes.push(t.anotoOtro(m.anotadoPor));
  return partes.join(' · ');
}

function presupuestos(d: Datos, e: Estado): Html {
  const plan = planDe(d, e.mes);
  if (!plan) return html``;
  const b = (titulo: string, eyebrow: string, k: string, cats: ReturnType<typeof catsGrupo>) =>
    cats.length ? bloquePresupuesto(titulo, eyebrow, k, cats, plan, d.movimientos, e.mes) : '';
  return html`<details class="card disclosure" style="padding-block:4px">
    <summary>${t.presupuestosMes}</summary>
    <div class="stack" style="padding-bottom:12px">
      ${b(t.casa, t.compartido, 'casa', catsGrupo(d, 'casa'))}
      ${b(t.imprevisto, t.compartido, 'imprevisto', catsGrupo(d, 'imprevisto'))}
      ${b(t.losDos, t.compartido, 'dos', catsGrupo(d, 'dos'))}
      ${PERSONAS.map((p) => b(t.fijosDeP(p), NOMBRE[p], p, catsPersona(d, p)))}
    </div>
  </details>`;
}

export function vistaGastos(e: Estado): Html {
  const d = e.datos as Datos;
  const items = movsDelMes(d, e.mes).sort(
    (a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn - a.creadoEn,
  );
  const total = sumCents(items.filter((m) => m.tipo === 'gasto').map((m) => m.realCents));
  const dias: Array<{ f: string; xs: Movimiento[] }> = [];
  for (const m of items) {
    const last = dias.at(-1);
    if (last && last.f === m.fecha) last.xs.push(m);
    else dias.push({ f: m.fecha, xs: [m] });
  }
  const fila = (m: Movimiento) => {
    const x = destino(d, m);
    // With a name, the name is the title and the category (or what it went to) moves to the second line.
    const nombre = m.nota.trim();
    const titulo = nombre || x.nombre;
    const primero = !nombre
      ? x.grupo
      : m.tipo === 'gasto'
        ? m.categoriaId
          ? x.nombre
          : x.grupo
        : m.tipo === 'saldo'
          ? x.nombre
          : `${x.nombre} · ${x.grupo}`;
    const sub = subtitulo(d, e, m, primero);
    const signo = m.tipo === 'retiro' ? '−' : '';
    const precio =
      m.moneda === 'USD_BCV'
        ? ` · ${fmtUSD(m.montoCents)} BCV`
        : m.moneda === 'EUR_BCV'
          ? ` · ${fmtEUR(m.montoCents)} BCV`
          : '';
    const bs = m.bsCents !== null ? html`<small>${fmtBs(m.bsCents)}${precio}</small>` : '';
    const inner = html`<span class="badge-icon k-${x.k}">${icon(x.icono)}</span>
      <span class="grow">
        <span class="title">${titulo}</span>
        <span class="subtitle">${sub}</span>
      </span>
      <span class="amount">${signo}${fmtUSD(m.realCents)}${bs}</span>`;
    const label = `${titulo}, ${fmtUSD(m.realCents)}, ${sub}`;
    return m.anotadoPor === e.persona
      ? html`<button
          class="cell has-icon mov"
          data-on="editar-mov"
          data-id="${m.id}"
          aria-label="Editar: ${label}"
        >
          ${inner}
        </button>`
      : html`<div class="cell has-icon mov" aria-label="${label}">${inner}</div>`;
  };
  return html`${cabecera(t.tabs.gastos)}
    <div class="stack">
      ${selectorMes()}
      <div class="row" style="margin:0 4px">
        <span class="t-foot muted">${t.nGastos(items.length)}</span>
        <b class="num">${fmtUSD(total)}</b>
      </div>
      ${
        dias.length
          ? dias.map(
              (g) =>
                html`<section>
                  <h2 class="day-head">
                    <span>${diaLegible(g.f)}</span
                    ><span class="num"
                      >${fmtUSD(sumCents(g.xs.filter((m) => m.tipo === 'gasto').map((m) => m.realCents)))}</span
                    >
                  </h2>
                  <div class="list">${g.xs.map(fila)}</div>
                </section>`,
            )
          : vacio(
              'gastos',
              t.sinGastos,
              t.sinGastosSub,
              html`<button class="btn" data-on="anotar">${t.anotarUno}</button>`,
            )
      }
      ${items.some((m) => m.anotadoPor === e.persona) ? html`<p class="t-foot muted" style="text-align:center">${t.tocaParaEditar}</p>` : ''}
      ${presupuestos(d, e)}
    </div>`;
}

onClick('editar-mov', (el) => abrirMovimiento(el.dataset.id ?? null));
