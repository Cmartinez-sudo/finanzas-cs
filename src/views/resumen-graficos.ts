/** Charts shown in context: goals and debts in Fondos. */
import { mesActual, sumarMeses } from '../core/fechas';
import { primerMes } from '../app/selectores';
import type { Estado } from '../app/store';
import type { Datos } from '../data/repo';
import { html, type Html } from '../ui/html';
import { grafico4, grafico5 } from './graficos';

export function graficosFondos(d: Datos, e: Estado): Html {
  const hasta = e.mes > mesActual() ? mesActual() : e.mes;
  const primer = primerMes(d, hasta);
  const desde = sumarMeses(hasta, -11) < primer ? primer : sumarMeses(hasta, -11);
  return html`<div class="wide-2">
    ${grafico4(d, desde, hasta, 'juntos', { id: 'fx4' })}${grafico5(d, desde, hasta, 'juntos', 'fx5')}
  </div>`;
}
