/** Resumen: all charts with view (together / each), period, comparison and stage filters. */
import type { Base, Vista } from '../core/agregados';
import {
  etiquetaPeriodo,
  mesActual,
  mesLargo,
  moverPeriodo,
  rangoMeses,
  rangoPeriodo,
  sumarMeses,
  type Periodo,
} from '../core/fechas';
import { fmtUSD, sumCents } from '../core/money';
import { aportesPlan, partesCasa, presupuestoPersonal, sobrante } from '../core/plan';
import { plan as planDe, primerMes } from '../app/selectores';
import { get, set, type Estado } from '../app/store';
import type { Datos } from '../data/repo';
import { onChange, onClick } from '../ui/eventos';
import { haptic } from '../ui/feedback';
import { html, type Html } from '../ui/html';
import { icon } from '../ui/icons';
import { NOMBRE, t, tg } from '../strings';
import { cabecera } from './comunes';
import { grafico1, grafico2, grafico3, grafico4, grafico5 } from './graficos';

export const base = (d: Datos): Base => d;

/** Ranges for trend charts (several months) and snapshot charts (the selected period). */
export function rangos(
  d: Datos,
  e: Estado,
): { tendencia: [string, string]; corte: [string, string]; previo: [string, string] | null } {
  const hoy = mesActual();
  const primer = primerMes(d, hoy);
  const r = e.resumen;
  const clip = ([a, z]: [string, string]): [string, string] => [a < primer ? primer : a, z > hoy ? hoy : z];
  const etapa = r.etapa ? d.etapas.find((x) => x.id === r.etapa) : null;
  let tendencia: [string, string], corte: [string, string];
  if (etapa) {
    tendencia = corte = clip([etapa.desde, etapa.hasta ?? hoy]);
  } else if (r.periodo === 'mes') {
    corte = [r.ancla, r.ancla];
    tendencia = clip([sumarMeses(r.ancla, -11), r.ancla]);
  } else {
    tendencia = corte = clip(rangoPeriodo(r.periodo, r.ancla, primer));
  }
  let previo: [string, string] | null = null;
  if (r.comparar) {
    const n = rangoMeses(corte[0], corte[1]).length;
    previo = [sumarMeses(corte[0], -n), sumarMeses(corte[1], -n)];
  }
  return { tendencia, corte, previo };
}

/** How a person's income is split by the plan of a month (moved here from Inicio). */
function comoSeReparte(d: Datos, e: Estado): Html {
  const mes = e.resumen.ancla > mesActual() ? mesActual() : e.resumen.ancla;
  const plan = planDe(d, mes);
  if (!plan) return html``;
  const p = e.persona;
  const pres = presupuestoPersonal(plan, d.categorias, p);
  const aportes = sumCents(Object.values(aportesPlan(plan, p)));
  return html`<details class="card disclosure" style="padding-block:4px">
    <summary>${t.comoSeReparte(true, p)} · ${mesLargo(mes)}</summary>
    <dl class="dl" style="padding-bottom:12px">
      <dt>${t.ingreso}</dt>
      <dd>${fmtUSD(plan.ingresos[p], 'whole')}</dd>
      <dt>${t.parteCasa}</dt>
      <dd>−${fmtUSD(partesCasa(plan, d.categorias)[p], 'whole')}</dd>
      <dt>${t.fijosLibre}</dt>
      <dd>−${fmtUSD(pres, 'whole')}</dd>
      <dt>${t.aportesMes}</dt>
      <dd>−${fmtUSD(aportes, 'whole')}</dd>
      <dt class="total">${t.sobrantePlan}</dt>
      <dd class="total">${fmtUSD(sobrante(plan, d.categorias, p), 'whole')}</dd>
    </dl>
  </details>`;
}

export function vistaResumen(e: Estado): Html {
  const d = e.datos as Datos;
  const r = e.resumen;
  const b = base(d);
  const hoy = mesActual();
  const primer = primerMes(d, hoy);
  const { tendencia, corte, previo } = rangos(d, e);
  const vistas: Array<[Vista, string]> = [
    ['juntos', 'Juntos'],
    ['carlos', NOMBRE.carlos],
    ['sofia', NOMBRE.sofia],
  ];
  const periodos: Array<[Periodo, string]> = [
    ['mes', 'Mes'],
    ['trimestre', 'Trimestre'],
    ['año', 'Año'],
    ['todo', 'Todo'],
  ];
  const etapa = r.etapa ? d.etapas.find((x) => x.id === r.etapa) : null;
  const etiqueta = etapa ? etapa.nombre : etiquetaPeriodo(r.periodo, r.ancla, primer);
  const puedeAtras = !etapa && r.periodo !== 'todo' && rangoPeriodo(r.periodo, r.ancla, primer)[0] > primer;
  const puedeAdelante = !etapa && r.periodo !== 'todo' && rangoPeriodo(r.periodo, r.ancla, primer)[1] < hoy;
  return html`${cabecera(t.tabs.resumen)}
    <div class="stack">
      <div class="seg" role="group" aria-label="Ver">
        ${vistas.map(([k, n]) => html`<button data-on="vista" data-v="${k}" aria-pressed="${r.vista === k}">${n}</button>`)}
      </div>
      <div class="seg compact" role="group" aria-label="Periodo">
        ${periodos.map(([k, n]) => html`<button data-on="periodo" data-v="${k}" aria-pressed="${!etapa && r.periodo === k}">${n}</button>`)}
      </div>
      <div class="row" style="flex-wrap:wrap">
        <div class="stepper" role="group" aria-label="Periodo">
          <button
            data-on="mover-periodo"
            data-k="-1"
            aria-label="${t.periodoAnterior}"
            ${puedeAtras ? '' : 'disabled'}
          >
            ${icon('izq')}
          </button>
          <span class="lbl" aria-live="polite">${etiqueta}</span>
          <button
            data-on="mover-periodo"
            data-k="1"
            aria-label="${t.periodoSiguiente}"
            ${puedeAdelante ? '' : 'disabled'}
          >
            ${icon('der')}
          </button>
        </div>
        <label class="row t-sub" style="gap:8px;min-height:44px">
          <input
            type="checkbox"
            role="switch"
            data-change="comparar"
            ${r.comparar ? 'checked' : ''}
            style="width:1.3em;height:1.3em"
          />
          ${tg.comparar}
        </label>
      </div>
      ${
        etapa
          ? html`<p class="banner">
              ${icon('etapas')}<span
                >Etapa: <b>${etapa.nombre}</b> (${mesLargo(etapa.desde)} –
                ${etapa.hasta ? mesLargo(etapa.hasta) : 'hoy'})</span
              >
              <button class="link" data-on="etapa" data-id="" style="margin-left:auto">${tg.todas}</button>
            </p>`
          : ''
      }
      <div class="wide-2">
        <div class="stack">
          ${grafico1(b, tendencia[0], tendencia[1], r.vista, hoy, { comparar: previo, etapa: r.etapa })}
          ${grafico2(b, corte[0], corte[1], r.vista, previo)}
          ${grafico5(b, tendencia[0], tendencia[1], r.vista)}
        </div>
        <div class="stack">
          ${grafico3(b, corte[0], corte[1], r.vista)}
          ${grafico4(b, tendencia[0], tendencia[1], r.vista, { etapa: r.etapa })}
        </div>
      </div>
      ${comoSeReparte(d, e)}
      <p class="t-foot muted" style="margin:0 4px">
        Todo en dólar real: lo pagado en bolívares vale lo que costó en dólares a tasa Binance del día.
      </p>
    </div>`;
}

const resumen = (patch: Partial<Estado['resumen']>) => set({ resumen: { ...get().resumen, ...patch } });

onClick('vista', (el) => resumen({ vista: el.dataset.v as Vista }));
onClick('periodo', (el) => resumen({ periodo: el.dataset.v as Periodo, etapa: null }));
onClick('mover-periodo', (el) => {
  haptic();
  const r = get().resumen;
  const ancla = moverPeriodo(r.periodo, r.ancla, Number(el.dataset.k));
  resumen({ ancla: ancla > mesActual() ? mesActual() : ancla });
});
onClick('etapa', (el) => {
  const id = el.dataset.id || null;
  const actual = get().resumen.etapa;
  set({ tab: 'resumen', resumen: { ...get().resumen, etapa: id === actual ? null : id } });
});
onChange('comparar', (el) => resumen({ comparar: (el as HTMLInputElement).checked }));
