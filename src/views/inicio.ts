/**
 * Inicio: the balance between the two, who pays the house (pie chart), Sofía towards the rent,
 * what you have left, and the checklist.
 */
import { mesActual } from '../core/fechas';
import { fmtUSD, sumCents } from '../core/money';
import { AJUSTE_CASA, INICIO_CUENTAS, PERSONAS, otra, type Persona } from '../core/model';
import { checklistDe, presupuestoPersonal, type ItemChecklist } from '../core/plan';
import { cuentaDelMes, gastadoPara, quienDebe, quienPagaCasa, saldoHasta } from '../core/cuentas';
import { nombreClave, plan as planDe } from '../app/selectores';
import { get, getRepo, set, type Estado } from '../app/store';
import type { Datos } from '../data/repo';
import { onChange, onClick } from '../ui/eventos';
import { haptic, toast, toastError } from '../ui/feedback';
import { cx, html, type Html } from '../ui/html';
import { icon } from '../ui/icons';
import { NOMBRE, t } from '../strings';
import { cabecera, diasRestantes, selectorMes } from './comunes';
import { abrirMovimiento } from './movimiento';

function itemTexto(d: Datos, i: ItemChecklist): { titulo: string; sub: string } {
  if (i.tipo === 'ajuste') return { titulo: t.ajusteCasa(otra(i.persona)), sub: t.ajusteCasaSub };
  if (i.tipo === 'deuda') return { titulo: t.pagoDeuda(nombreClave(d, i.clave)), sub: '' };
  const meta = d.metas.find((m) => m.id === i.clave);
  return { titulo: t.aporteA(meta?.nombre ?? i.clave), sub: meta?.cuenta ?? '' };
}

function pendientes(d: Datos, e: Estado): Html {
  const plan = planDe(d, e.mes);
  if (!plan) return html``;
  const mios = checklistDe(plan, d.categorias, d.aportes, e.mes, e.persona, d.deudas);
  const otros = checklistDe(plan, d.categorias, d.aportes, e.mes, otra(e.persona), d.deudas);
  const falta = sumCents(mios.filter((i) => !i.hecho).map((i) => i.montoCents));
  const hechos = mios.filter((i) => i.hecho).length;
  const fila = (i: ItemChecklist, editable: boolean) => {
    const { titulo, sub } = itemTexto(d, i);
    const id = `ck-${i.persona}-${i.clave}`;
    return html`<label class="${cx('check', i.hecho && 'done')}" for="${id}">
      <input
        type="checkbox"
        id="${id}"
        data-change="marcar"
        data-clave="${i.clave}"
        data-monto="${i.montoCents}"
        ${i.hecho ? 'checked' : ''}
        ${editable ? '' : 'disabled'}
      />
      <span class="grow"
        ><span class="title">${titulo}</span>${sub ? html`<span class="subtitle">${sub}</span>` : ''}</span
      >
      <span class="num">${fmtUSD(i.montoCents, 'whole')}</span>
    </label>`;
  };
  const otrosHechos = otros.filter((i) => i.hecho).length;
  if (!mios.length && !otros.length) return html``;
  return html`<details class="card disclosure" style="padding-block:4px">
    <summary>
      <span
        >${t.pendientes}
        <span class="tag ${hechos === mios.length ? 'good' : ''}" style="margin-left:6px"
          >${hechos} de ${mios.length}</span
        ></span
      >
    </summary>
    <div class="list" style="box-shadow:none;margin:0 -16px">
      ${mios.length ? mios.map((i) => fila(i, true)) : html`<p class="cell muted">${t.pendientesListo}</p>`}
    </div>
    <p class="t-foot muted" style="padding:8px 0">${falta ? t.pendientesFalta(falta) : t.pendientesListo}</p>
    ${
      otros.length
        ? html`<details class="disclosure" style="padding-block:4px">
            <summary>${t.pendientesOtro(otra(e.persona), otrosHechos, otros.length)}</summary>
            <div class="list" style="box-shadow:none;margin:0 -16px">${otros.map((i) => fila(i, false))}</div>
            <p class="t-foot muted" style="padding:8px 0">${t.soloOtro(otra(e.persona))}</p>
          </details>`
        : ''
    }
  </details>`;
}

/** Shown until there is a plan: the setup steps in order, each one ticked when done. */
function primerosPasos(d: Datos): Html {
  const pasos: Array<[boolean, string, string, string, boolean]> = [
    [d.categorias.some((c) => !c.archivada), 'categorias', t.pasos.categorias, t.pasos.categoriasSub, false],
    [d.planes.length > 0, 'plan', t.pasos.montos, t.pasos.montosSub, false],
    [d.metas.length > 0, 'metas', t.pasos.fondos, t.pasos.fondosSub, true],
    [d.deudas.length > 0, 'deudas', t.pasos.deudas, t.pasos.deudasSub, true],
  ];
  return html`<div class="stack">
    <section class="card">
      <h2 class="t-title3">${t.pasos.titulo}</h2>
      <p class="muted t-sub" style="margin-top:4px">${t.pasos.sub}</p>
    </section>
    <div class="list">
      ${pasos.map(
        ([hecho, pagina, titulo, sub, opcional], i) =>
          html`<button class="cell has-icon" data-on="ir-ajustes" data-pagina="${pagina}">
            <span class="badge-icon ${hecho ? 'k-casa' : 'k-otra'}"
              >${hecho ? icon('check') : html`<b>${i + 1}</b>`}</span
            >
            <span class="grow wrap"
              ><span class="title"
                >${titulo}${opcional ? html` <span class="tag">${t.pasos.opcional}</span>` : ''}</span
              ><span class="subtitle">${sub}</span></span
            >${icon('der', 'i chev')}
          </button>`,
      )}
    </div>
    <p class="section-foot">${t.pasos.pie}</p>
  </div>`;
}

/** The balance between the two, with "Saldar". */
function tarjetaSaldo(d: Datos, e: Estado): Html {
  if (e.mes < INICIO_CUENTAS)
    return html`<section class="card" aria-label="${t.cuentas}">
      <p class="t-foot muted">${t.cuentas}</p>
      <p class="t-sub" style="margin-top:4px">${t.empiezaDic}</p>
    </section>`;
  const s = saldoHasta(d.planes, d.categorias, d.movimientos, e.mes);
  const debe = quienDebe(s.total);
  // "Saldar" settles the balance as of today, from any month up to this one.
  const hoyMes = mesActual();
  const actual = e.mes === hoyMes ? s : saldoHasta(d.planes, d.categorias, d.movimientos, hoyMes);
  const pendiente = e.mes <= hoyMes ? quienDebe(actual.total) : null;
  const sub =
    s.anterior === 0
      ? ''
      : debe && Math.sign(s.anterior) === Math.sign(s.total)
        ? t.incluyeAnterior(Math.abs(s.anterior))
        : t.incluyeAFavor(Math.abs(s.anterior));
  return html`<section class="hero" aria-label="${t.cuentas}">
    <p class="eyebrow">${debe ? t.leDebe(debe.de, debe.a) : t.cuentas}</p>
    <p class="big">${debe ? fmtUSD(debe.montoCents, 'exact') : t.aMano}</p>
    ${debe ? (sub ? html`<p>${sub}</p>` : '') : html`<p>${t.aManoSub}</p>`}
    ${
      pendiente
        ? html`<button
            class="btn small saldar"
            data-on="saldar"
            data-de="${pendiente.de}"
            data-monto="${pendiente.montoCents}"
          >
            ${t.saldar}
          </button>`
        : ''
    }
  </section>`;
}

const pct = (decimas: number) => `${(decimas / 10).toFixed(1).replace('.', ',')} %`;

/** Pie chart: how much of the shared expenses each one paid this month (rent of the plan included). */
function tortaCasa(d: Datos, e: Estado): Html {
  if (e.mes < INICIO_CUENTAS) return html``;
  const q = quienPagaCasa(d.planes, d.categorias, d.movimientos, e.mes);
  if (q.carlosDecimas === null)
    return html`<section class="card" aria-label="${t.torta.titulo}">
      <h2 class="t-headline">${t.torta.titulo}</h2>
      <p class="t-sub muted" style="margin-top:4px">${t.torta.vacio}</p>
    </section>`;
  const partes: Record<Persona, { decimas: number; cents: number }> = {
    carlos: { decimas: q.carlosDecimas, cents: q.carlosCents },
    sofia: { decimas: 1000 - q.carlosDecimas, cents: q.sofiaCents },
  };
  // Donut: Sofía is the full ring, Carlos's arc is drawn on top from twelve o'clock.
  const r = 15.915; // circumference 100, so the dash is the percentage
  const etiqueta = PERSONAS.map((p) => `${NOMBRE[p]} ${pct(partes[p].decimas)}`).join(', ');
  return html`<section class="card torta" aria-label="${t.torta.titulo}">
    <h2 class="t-headline">${t.torta.titulo}</h2>
    <div class="torta-cuerpo">
      <svg viewBox="0 0 42 42" role="img" aria-label="${etiqueta}">
        <circle cx="21" cy="21" r="${r}" fill="none" stroke="var(--sofia)" stroke-width="7"></circle>
        <circle
          cx="21"
          cy="21"
          r="${r}"
          fill="none"
          stroke="var(--carlos)"
          stroke-width="7"
          stroke-dasharray="${(partes.carlos.decimas / 10).toFixed(2)} ${(100 - partes.carlos.decimas / 10).toFixed(2)}"
          transform="rotate(-90 21 21)"
        ></circle>
      </svg>
      <ul class="torta-leyenda">
        ${PERSONAS.map(
          (p) =>
            html`<li class="p-${p}">
              <span class="punto" aria-hidden="true"></span>
              <span class="grow">${NOMBRE[p]}</span>
              <b class="num">${pct(partes[p].decimas)}</b>
              <span class="num muted">${fmtUSD(partes[p].cents)}</span>
            </li>`,
        )}
      </ul>
    </div>
    <p class="t-foot muted" style="margin-top:8px">${t.torta.pie}</p>
  </section>`;
}

/** How far Sofía is towards the month's rent. */
function haciaRenta(d: Datos, e: Estado): Html {
  if (e.mes < INICIO_CUENTAS) return html``;
  const c = cuentaDelMes(d.planes, d.categorias, d.movimientos, e.mes);
  if (!c.rentaCents) return html``;
  const pct = Math.min(100, (c.sofiaCasaCents / c.rentaCents) * 100);
  return html`<section class="card k-sofia" aria-label="${t.hastaRenta('sofia')}">
    <div class="row">
      <h2 class="t-headline">${t.hastaRenta('sofia')}</h2>
      <span class="num">${t.deRenta(c.sofiaCasaCents, c.rentaCents)}</span>
    </div>
    <div class="bar" aria-hidden="true" style="margin-top:10px"><i style="width:${pct.toFixed(1)}%"></i></div>
    ${c.sofiaCasaCents >= c.rentaCents ? html`<p class="t-foot muted" style="margin-top:8px">${t.rentaCubierta}</p>` : ''}
  </section>`;
}

/** The numbers behind the balance, folded. */
function comoSeCalculo(d: Datos, e: Estado): Html {
  if (e.mes < INICIO_CUENTAS) return html``;
  const s = saldoHasta(d.planes, d.categorias, d.movimientos, e.mes);
  const c = s.mes;
  const fila = (n: string, v: number, cls = '') =>
    html`<dt class="${cls}">${n}</dt>
      <dd class="${cls}">${fmtUSD(v, 'exact')}</dd>`;
  const conSigno = (n: string, v: number, cls = '') =>
    html`<dt class="${cls}">${n}</dt>
      <dd class="${cls}">${v > 0 ? '+' : ''}${fmtUSD(v, 'exact')}</dd>`;
  return html`<details class="card disclosure" style="padding-block:4px">
    <summary>${t.comoSeCalculo}</summary>
    <dl class="dl" style="padding-bottom:4px">
      ${fila(t.calc.renta, c.rentaCents)} ${fila(t.calc.sofiaCasa, c.sofiaCasaCents)}
      ${c.faltaSofiaCents ? fila(t.calc.faltaSofia, c.faltaSofiaCents) : ''}
      ${fila(t.calc.carlosExtra, c.carlosCasaCents)} ${fila(t.calc.aRepartir, c.excedenteCents)}
      ${fila(t.calc.parteCarlos(c.pctCarlos), c.parteCarlosCents)}
      ${conSigno(t.calc.casa, c.netoCasa, 'total')} ${conSigno(t.calc.dos, c.netoDos)}
      ${conSigno(t.calc.delOtro, c.netoDelOtro)} ${conSigno(t.calc.pagos, c.netoPagos)}
      ${conSigno(t.calc.anterior, s.anterior)} ${conSigno(t.calc.total, s.total, 'total')}
    </dl>
    <p class="t-foot muted" style="padding-bottom:12px">${t.calc.signo}</p>
  </details>`;
}

export function vistaInicio(e: Estado): Html {
  const d = e.datos as Datos;
  const plan = planDe(d, e.mes);
  const head = cabecera(t.hola(e.persona));
  if (!plan) return html`${head}${primerosPasos(d)}`;

  const p = e.persona;
  const pres = presupuestoPersonal(plan, d.categorias, p);
  const gastado = gastadoPara(d.movimientos, d.categorias, e.mes, p);
  const queda = pres - gastado;
  const dr = diasRestantes(e.mes);

  return html`${head}
    <div class="stack">
      ${selectorMes()} ${tarjetaSaldo(d, e)} ${tortaCasa(d, e)} ${haciaRenta(d, e)}
      <section class="${cx('card', `k-${p}`)}" aria-label="${t.teQueda}">
        <div class="row">
          <h2 class="t-headline">${t.teQueda}</h2>
          <b class="${cx('num', queda < 0 && 'bad')}">${fmtUSD(queda)}</b>
        </div>
        <div class="bar" aria-hidden="true" style="margin-top:10px">
          <i style="width:${pres ? Math.min(100, Math.max(0, (gastado / pres) * 100)).toFixed(1) : 0}%"></i>
        </div>
        <p class="t-foot muted" style="margin-top:8px">
          ${t.dePresupuesto(pres)}${dr ? t.diasRestantes(dr) : ''}
        </p>
      </section>
      ${pendientes(d, e)} ${comoSeCalculo(d, e)}
    </div>`;
}

onClick('saldar', (el) =>
  abrirMovimiento(null, { de: el.dataset.de as Persona, montoCents: Number(el.dataset.monto) }),
);

onChange('marcar', async (el) => {
  const input = el as HTMLInputElement;
  const e = get(),
    d = e.datos;
  if (!d) return;
  const clave = input.dataset.clave as string;
  const aporte = {
    mes: e.mes,
    persona: e.persona,
    clave,
    montoCents: Number(input.dataset.monto),
    hecho: input.checked,
    tasaCompra: clave === AJUSTE_CASA ? null : (d.tasaHoy?.binance ?? null),
  };
  haptic();
  const antes = d.aportes;
  const aportes = [
    ...antes.filter((a) => !(a.mes === aporte.mes && a.persona === aporte.persona && a.clave === clave)),
    aporte,
  ];
  set({ datos: { ...d, aportes } });
  try {
    await getRepo().guardarAporte(aporte);
    const plan = planDe(d, e.mes);
    if (
      input.checked &&
      plan &&
      checklistDe(plan, d.categorias, aportes, e.mes, e.persona, d.deudas).every((i) => i.hecho)
    )
      toast(t.pendientesListo);
  } catch (err) {
    console.error(err);
    set({ datos: { ...d, aportes: antes } });
    toastError();
  }
});
