/**
 * Sheet to write down a movement. The main flow is an expense:
 * amount → who paid → who it is for → category (optional) → date → save.
 * Contributions, withdrawals and debt payments are a secondary action at the bottom; "Saldar" opens
 * this same sheet as a payment between the two. The cost is valued in real dollars with the rates
 * of the movement's date and frozen on save.
 */
import { costoReal, PRECIOS, TasaFaltante, tasasDelDia, type Moneda, type Precio } from '../core/fx';
import { diaCorto, hoy, haceDias, mesActual, mesLargo } from '../core/fechas';
import { centsToInput, fmtBs, fmtTasa, fmtUSD, parseDecimal, parseMonto, type Cents } from '../core/money';
import {
  INICIO_CUENTAS,
  PERSONAS,
  mesDe,
  otra,
  type Movimiento,
  type Para,
  type Persona,
  type TipoMovimiento,
} from '../core/model';
import { aportesPlan, itemHecho } from '../core/plan';
import { paraDe, rentaId } from '../core/cuentas';
import { catsGrupo, catsPersona, deudasActivas, metasActivas, plan as planDe } from '../app/selectores';
import { get, getRepo, recargar, recordar, set } from '../app/store';
import { nuevoId } from '../data/repo';
import { haptic, toast, toastError } from '../ui/feedback';
import { $, html } from '../ui/html';
import { icon } from '../ui/icons';
import { abrirSheet, cerrarSheet, sheetMarkup } from '../ui/sheet';
import { NOMBRE, t } from '../strings';

interface Form {
  editando: Movimiento | null;
  tipo: TipoMovimiento;
  moneda: Moneda;
  /** Who paid (expense and payment between the two). */
  pago: Persona;
  para: Para;
  /** Category (optional, expense), goal or debt. */
  destino: string | null;
  fecha: string;
  /** Bolívares bought at their own rate instead of Binance of the day. */
  miTasa: boolean;
}

/** Opens the sheet as "Saldar": a payment from `de` to the other one, amount prefilled. */
export interface Saldar {
  de: Persona;
  montoCents: Cents;
}

const leer = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

let f: Form;
let dlg: HTMLDialogElement | null = null;

const esPrecio = (x: string | null): x is Precio => (PRECIOS as readonly string[]).includes(x ?? '');
/** How the last price in bolívares was quoted, to start there next time. */
const ultimoPrecio = (): Precio => {
  const p = leer('precio') ?? leer('moneda');
  return esPrecio(p) ? p : 'VES';
};

const PARAS: Para[] = ['casa', 'dos', 'carlos', 'sofia'];

export function abrirMovimiento(id: string | null, saldar?: Saldar): void {
  const e = get(),
    d = e.datos;
  if (!d) return;
  const m = id ? (d.movimientos.find((x) => x.id === id) ?? null) : null;
  if (m && m.anotadoPor !== e.persona) return;
  const tipo: TipoMovimiento = m?.tipo ?? (saldar ? 'saldo' : 'gasto');
  const para: Para = m?.tipo === 'gasto' ? paraDe(m, d.categorias) : 'casa';
  f = {
    editando: m,
    tipo,
    moneda: m?.moneda ?? (saldar ? 'USD' : ((leer('moneda') as Moneda | null) ?? 'USD')),
    pago: m?.persona ?? saldar?.de ?? e.persona,
    para,
    destino: m ? (m.categoriaId ?? m.metaId ?? m.deudaId) : tipo === 'gasto' ? leer(`cat-${para}`) : null,
    fecha: m?.fecha ?? (saldar || e.mes === mesActual() ? hoy() : `${e.mes}-01`),
    miTasa: m?.tasaManual ?? false,
  };
  const monto = m ? centsToInput(m.montoCents) : saldar ? centsToInput(saldar.montoCents) : '';

  const esGasto = tipo === 'gasto';
  const cuerpo = html`<div id="mv-modo"></div>
    <div>
      <span class="field-label">${t.comoPagaste}</span>
      <div id="mv-pagoen"></div>
    </div>
    <div id="mv-precio"></div>
    <div class="amount-field">
      <span class="cur" id="mv-cur" aria-hidden="true">$</span>
      <input
        id="mv-monto"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        placeholder="0"
        aria-label="${t.monto}"
        value="${monto}"
        aria-describedby="mv-equiv"
      />
    </div>
    <div id="mv-compra" class="stack" style="gap:8px">
      <div id="mv-compra-seg"></div>
      <div class="list" id="mv-mia-fila" ${f.miTasa ? '' : 'hidden'}>
        <label class="cell"
          ><span class="grow">${t.miTasaLabel}</span>
          <input
            type="text"
            inputmode="decimal"
            id="mv-tasa-in"
            value="${m?.tasaManual && m.tasaCompra ? String(m.tasaCompra).replace('.', ',') : ''}"
        /></label>
      </div>
      <p class="t-foot muted" id="mv-tasa-info" style="margin:0 4px"></p>
    </div>
    <p class="equiv" id="mv-equiv" aria-live="polite"></p>
    <div>
      <label class="field-label" for="mv-nota" id="mv-nota-l">${esGasto ? t.nombreGasto : t.nota}</label>
      <input
        id="mv-nota"
        class="text-input"
        type="text"
        maxlength="120"
        autocomplete="off"
        placeholder="${esGasto ? t.nombreGastoEj : t.notaEj}"
        value="${m?.nota ?? ''}"
      />
    </div>
    <div id="mv-quien"></div>
    <div id="mv-para"></div>
    <div id="mv-destino"></div>
    <p class="notice info" id="mv-hint" hidden></p>
    <div>
      <span class="field-label">${t.fecha}</span>
      <div class="row" style="justify-content:flex-start;flex-wrap:wrap;gap:8px">
        <div class="pick-grid" id="mv-dias"></div>
        <input
          type="date"
          id="mv-fecha"
          class="text-input"
          style="width:auto;flex:1;min-width:10em"
          aria-label="${t.otraFecha}"
          value="${f.fecha}"
          max="${hoy()}"
        />
      </div>
    </div>
    <p class="error-text" id="mv-err" role="alert" hidden></p>
    <button class="btn wide" id="mv-guardar" type="button">${t.guardarGasto}</button>
    ${m ? html`<button class="btn destructive wide" id="mv-borrar" type="button">${t.borrar}</button>` : ''}
    <div id="mv-otros"></div>`;

  abrirSheet(sheetMarkup('mv', titulo(), cuerpo), (dd) => {
    dlg = dd;
    dd.addEventListener('click', clic);
    dd.addEventListener('input', entrada);
    dd.addEventListener('change', entrada);
    pintar();
    setTimeout(() => $<HTMLInputElement>('#mv-monto', dd)?.focus(), 60);
  });
}

const titulo = () => (f.editando ? t.editar[f.tipo] : t.nuevo[f.tipo]);

const seg = <K extends string>(opts: Array<[K, string]>, sel: K | null, accion: string, label: string) =>
  html`<div class="seg" role="group" aria-label="${label}">
    ${opts.map(([k, n]) => html`<button type="button" data-a="${accion}" data-v="${k}" aria-pressed="${k === sel}">${n}</button>`)}
  </div>`;

function pintar() {
  if (!dlg) return;
  const e = get(),
    d = e.datos;
  if (!d) return;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => $<T>(s, dlg as HTMLDialogElement) as T;
  q('#mv-t').textContent = titulo();
  const gasto = f.tipo === 'gasto',
    saldo = f.tipo === 'saldo',
    otro = !gasto && !saldo;

  // Contributions, withdrawals and debt payments: their own picker and a way back to expenses.
  q('#mv-modo').innerHTML = otro
    ? html`${seg(
        (['aporte', 'retiro', 'pago_deuda'] as const).map((k) => [k, t.tipos[k]] as [TipoMovimiento, string]),
        f.tipo,
        'tipo',
        'Tipo',
      )}${f.editando ? '' : html`<button type="button" class="link" data-a="tipo" data-v="gasto" style="margin-top:6px">${icon('izq')} ${t.esGasto}</button>`}`
        .s
    : '';
  q('#mv-otros').innerHTML =
    gasto && !f.editando
      ? html`<p class="t-foot muted" style="text-align:center;margin:4px 0 0">
          ${t.noEsGasto}
          ${(['aporte', 'retiro', 'pago_deuda'] as const).map((k, i) => html`${i ? ' · ' : ' '}<button type="button" class="link" data-a="tipo" data-v="${k}">${t.tipos[k]}</button>`)}
        </p>`.s
      : '';

  // How it was paid: dollars, or bolívares with how the price was quoted and what the bolívares cost.
  const bs = f.moneda !== 'USD';
  const tasas = tasasDelDia(d.historial, f.fecha);
  q('#mv-pagoen').innerHTML = seg(
    (['USD', 'BS'] as const).map((k) => [k, t.pagoEn[k]] as ['USD' | 'BS', string]),
    bs ? 'BS' : 'USD',
    'pagoen',
    t.comoPagaste,
  ).s;
  q('#mv-precio').innerHTML = bs
    ? html`<span class="field-label">${t.precioEstaba}</span>${seg(
          PRECIOS.map((k) => [k, t.precios[k]] as [Precio, string]),
          f.moneda as Precio,
          'precio',
          t.precioEstaba,
        )}`.s
    : '';
  q('#mv-cur').textContent = t.simbolo[f.moneda];
  q('#mv-compra').hidden = !bs;
  q('#mv-compra-seg').innerHTML = html`<span class="field-label">${t.comprasteA}</span>${seg(
      [
        ['binance', t.binanceChip(fmtTasa(tasas.binance))],
        ['mia', t.miTasa],
      ] as Array<['binance' | 'mia', string]>,
      f.miTasa ? 'mia' : 'binance',
      'compra',
      t.comprasteA,
    )}`.s;
  q('#mv-mia-fila').hidden = !f.miTasa;
  q('#mv-tasa-info').textContent = t.tasaDelDia(
    diaCorto(f.fecha),
    fmtTasa(tasas.bcv),
    fmtTasa(tasas.euro),
    fmtTasa(tasas.binance),
  );
  const gastoAhora = f.tipo === 'gasto';
  q('#mv-nota-l').textContent = gastoAhora ? t.nombreGasto : t.nota;
  q<HTMLInputElement>('#mv-nota').placeholder = gastoAhora ? t.nombreGastoEj : t.notaEj;

  // Who paid (and, for a payment between the two, the other one receives it).
  q('#mv-quien').innerHTML =
    gasto || saldo
      ? html`<span class="field-label">${t.quienPago}</span>${seg(
            PERSONAS.map((p) => [p, NOMBRE[p]] as [Persona, string]),
            f.pago,
            'pago',
            t.quienPago,
          )}`.s
      : '';
  q('#mv-para').innerHTML = gasto
    ? html`<span class="field-label">${t.paraQuien}</span>${seg(
          PARAS.map((p) => [p, p === 'casa' ? t.casa : p === 'dos' ? t.losDos : NOMBRE[p]] as [Para, string]),
          f.para,
          'para',
          t.paraQuien,
        )}`.s
    : '';

  // Category (optional) / goal / debt
  let opciones: Array<[string, string]> = [];
  let etiqueta = t.categoriaOpcional;
  if (gasto) {
    const cats =
      f.para === 'casa'
        ? [...catsGrupo(d, 'casa'), ...catsGrupo(d, 'imprevisto')]
        : f.para === 'dos'
          ? catsGrupo(d, 'dos')
          : catsPersona(d, f.para);
    opciones = cats.map((c) => [c.id, c.nombre]);
    if (!opciones.some(([id]) => id === f.destino)) f.destino = null;
  } else if (f.tipo === 'pago_deuda') {
    etiqueta = t.queDeuda;
    opciones = deudasActivas(d)
      .sort((a, b) => Number(b.persona === e.persona) - Number(a.persona === e.persona))
      .map((x) => [x.id, x.nombre]);
  } else if (otro) {
    etiqueta = f.tipo === 'aporte' ? t.aQueFondo : t.deQueFondo;
    opciones = metasActivas(d)
      .filter((m) => m.persona === null || m.persona === e.persona)
      .map((m) => [m.id, m.nombre]);
  }
  if (otro && !opciones.some(([id]) => id === f.destino)) f.destino = opciones[0]?.[0] ?? null;
  q('#mv-destino').innerHTML = saldo
    ? ''
    : html`<span class="field-label" id="mv-dest-l">${etiqueta}</span>
        <div class="pick-grid" role="group" aria-labelledby="mv-dest-l">
          ${opciones.length ? opciones.map(([id, n]) => html`<button type="button" data-a="destino" data-v="${id}" aria-pressed="${id === f.destino}">${n}</button>`) : html`<p class="t-foot muted">${gasto ? t.sinCategorias : f.tipo === 'pago_deuda' ? t.sinDeudas : t.sinFondos}</p>`}
        </div>`.s;

  q('#mv-dias').innerHTML = html`${(
    [
      [hoy(), t.hoy],
      [haceDias(1), t.ayer],
    ] as Array<[string, string]>
  ).map(
    ([k, n]) =>
      html`<button type="button" data-a="dia" data-v="${k}" aria-pressed="${k === f.fecha}">${n}</button>`,
  )}`.s;
  q('#mv-guardar').textContent = f.editando ? t.guardar : saldo ? t.saldar : t.guardarGasto;
  calcular();
}

/** Recomputes the real-cost line and the hint without touching the inputs. */
function calcular(): {
  costo: ReturnType<typeof costoReal> | null;
  monto: number | null;
  error: string | null;
} {
  const d = get().datos;
  if (!dlg || !d) return { costo: null, monto: null, error: null };
  const q = (s: string) => $(s, dlg as HTMLDialogElement) as HTMLElement;
  const monto = parseMonto(($('#mv-monto', dlg) as HTMLInputElement).value);
  const manual = f.miTasa ? parseDecimal(($('#mv-tasa-in', dlg) as HTMLInputElement).value) : null;
  let costo = null,
    error: string | null = null;
  if (monto && monto > 0) {
    try {
      costo = costoReal(f.moneda, monto, tasasDelDia(d.historial, f.fecha), manual);
    } catch (err) {
      error =
        err instanceof TasaFaltante
          ? err.cual === 'bcv'
            ? t.faltaBcv
            : err.cual === 'euro'
              ? t.faltaEuro
              : t.faltaTasa
          : String(err);
    }
  }
  const eq = q('#mv-equiv');
  if (error) eq.textContent = error;
  else if (costo && costo.bsCents !== null)
    eq.innerHTML = html`<b>${t.pagasteCosto(fmtBs(costo.bsCents), fmtUSD(costo.realCents, 'exact'))}</b>`.s;
  else eq.textContent = '';

  const h = q('#mv-hint');
  h.textContent = pista(costo?.realCents ?? 0);
  h.hidden = !h.textContent;
  return { costo, monto, error };
}

/** One line of help under the pickers, or '' for none. */
function pista(real: Cents): string {
  const e = get(),
    d = e.datos;
  if (!d) return '';
  const mes = mesDe(f.fecha);
  const plan = planDe(d, mes);
  if (f.tipo === 'saldo') return t.saldarAyuda(f.pago, otra(f.pago));
  if (f.tipo === 'gasto') {
    if (f.para !== 'casa' || mes < INICIO_CUENTAS) return '';
    const esRenta = f.destino !== null && f.destino === rentaId(plan, d.categorias);
    if (esRenta) return f.pago === 'sofia' ? t.rentaHint : '';
    return f.pago === 'carlos' ? t.extraHint : '';
  }
  if (f.tipo !== 'aporte' || !f.destino || !plan) return '';
  // Contribution hint, as in the original app
  const p = aportesPlan(plan, e.persona)[f.destino] ?? 0;
  const yaCubre =
    f.editando?.tipo === 'aporte' &&
    f.editando.metaId === f.destino &&
    mesDe(f.editando.fecha) === mes &&
    f.editando.planCubiertoCents > 0;
  return !p
    ? t.aporteHint.sinPlan
    : itemHecho(d.aportes, mes, e.persona, f.destino) && !yaCubre
      ? t.aporteHint.yaMarcado(p, mesLargo(mes))
      : real >= p
        ? t.aporteHint.marcara(p, mesLargo(mes), real - p)
        : t.aporteHint.falta(p);
}

function clic(ev: Event) {
  const b = (ev.target as Element).closest<HTMLElement>('[data-a]');
  if (b) {
    const v = b.dataset.v as string;
    switch (b.dataset.a) {
      case 'tipo':
        f.tipo = v as TipoMovimiento;
        f.destino = f.tipo === 'gasto' ? leer(`cat-${f.para}`) : null;
        break;
      case 'pago':
        f.pago = v as Persona;
        break;
      case 'para':
        f.para = v as Para;
        f.destino = leer(`cat-${f.para}`);
        break;
      case 'destino':
        // In an expense the category is optional: tapping the chosen one again clears it.
        f.destino = f.tipo === 'gasto' && f.destino === v ? null : v;
        break;
      case 'pagoen':
        f.moneda = v === 'USD' ? 'USD' : ultimoPrecio();
        break;
      case 'precio':
        f.moneda = v as Moneda;
        recordar('precio', v);
        break;
      case 'compra': {
        f.miTasa = v === 'mia';
        const input = $<HTMLInputElement>('#mv-tasa-in', dlg as HTMLDialogElement);
        // Starts at Binance of the day; they change it if they bought at another rate.
        const bin = tasasDelDia(get().datos?.historial ?? {}, f.fecha).binance;
        if (f.miTasa && input && !input.value && bin) input.value = String(bin).replace('.', ',');
        pintar();
        if (f.miTasa) input?.focus();
        return;
      }
      case 'dia':
        f.fecha = v;
        ($('#mv-fecha', dlg as HTMLDialogElement) as HTMLInputElement).value = v;
        break;
    }
    pintar();
    return;
  }
  const id = (ev.target as Element).closest('button')?.id;
  if (id === 'mv-guardar') void guardar();
  if (id === 'mv-borrar') void borrar();
}

function entrada(ev: Event) {
  const el = ev.target as HTMLInputElement;
  if (el.id === 'mv-fecha' && el.value) {
    f.fecha = el.value;
    pintar();
  } else if (el.id === 'mv-monto' || el.id === 'mv-tasa-in') calcular();
}

function fallo(msg: string) {
  const err = $('#mv-err', dlg as HTMLDialogElement) as HTMLElement;
  err.textContent = msg;
  err.hidden = false;
}

async function guardar() {
  const e = get(),
    d = e.datos;
  if (!d || !dlg) return;
  const { costo, monto, error } = calcular();
  if (!monto || monto <= 0) return fallo(t.montoInvalido);
  if (error || !costo) return fallo(error ?? t.faltaTasa);
  const gasto = f.tipo === 'gasto',
    saldo = f.tipo === 'saldo';
  if (!gasto && !saldo && !f.destino) return fallo(f.tipo === 'pago_deuda' ? t.eligeDeuda : t.eligeFondo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha)) return fallo(t.fecha);

  const repo = getRepo();
  const viejo = f.editando;
  const mov: Movimiento = {
    id: viejo?.id ?? nuevoId(),
    fecha: f.fecha,
    tipo: f.tipo,
    // Contributions, withdrawals and debt payments are always your own.
    persona: gasto || saldo ? f.pago : e.persona,
    para: gasto ? f.para : saldo ? otra(f.pago) : null,
    anotadoPor: viejo?.anotadoPor ?? e.persona,
    categoriaId: gasto ? f.destino : null,
    metaId: f.tipo === 'aporte' || f.tipo === 'retiro' ? f.destino : null,
    deudaId: f.tipo === 'pago_deuda' ? f.destino : null,
    moneda: f.moneda,
    montoCents: monto,
    tasaBcv: costo.tasaBcv,
    tasaCompra: costo.tasaCompra,
    tasaManual: f.moneda !== 'USD' && f.miTasa,
    realCents: costo.realCents,
    bsCents: costo.bsCents,
    ahorroCents: costo.ahorroBrechaCents,
    nota: ($('#mv-nota', dlg) as HTMLInputElement).value.trim().slice(0, 120),
    planCubiertoCents: 0,
    creadoEn: viejo?.creadoEn ?? Date.now(),
  };
  if (!saldo) recordar('moneda', f.moneda);
  if (gasto) recordar(`cat-${f.para}`, f.destino ?? '');
  cerrarSheet(dlg);
  haptic();
  try {
    // An edited contribution that had ticked the checklist gives the tick back first.
    if (viejo?.tipo === 'aporte' && viejo.metaId && viejo.planCubiertoCents > 0)
      await repo.guardarAporte({
        mes: mesDe(viejo.fecha),
        persona: e.persona,
        clave: viejo.metaId,
        montoCents: viejo.planCubiertoCents,
        hecho: false,
        tasaCompra: null,
      });
    let marcar = 0;
    const plan = planDe(d, mesDe(mov.fecha));
    if (mov.tipo === 'aporte' && mov.metaId && plan) {
      const p = aportesPlan(plan, e.persona)[mov.metaId] ?? 0;
      const yaMarcado =
        itemHecho(d.aportes, mesDe(mov.fecha), e.persona, mov.metaId) &&
        !(viejo?.planCubiertoCents && viejo.metaId === mov.metaId && mesDe(viejo.fecha) === mesDe(mov.fecha));
      if (p && !yaMarcado && mov.realCents >= p) marcar = p;
      mov.planCubiertoCents = marcar;
    }
    await repo.guardarMovimiento(mov);
    const marca = (hecho: boolean) =>
      repo.guardarAporte({
        mes: mesDe(mov.fecha),
        persona: e.persona,
        clave: mov.metaId as string,
        montoCents: marcar,
        hecho,
        tasaCompra: mov.tasaCompra,
      });
    if (marcar) await marca(true);
    if (mesDe(mov.fecha) !== e.mes) set({ mes: mesDe(mov.fecha) });
    await recargar();
    const que = t.tipos[mov.tipo];
    toast(viejo ? t.actualizado(que) : t.guardado(que, mov.realCents) + (marcar ? t.yMarcado : ''), {
      label: t.deshacer,
      fn: async () => {
        try {
          if (viejo) await repo.guardarMovimiento(viejo);
          else await repo.borrarMovimiento(mov.id);
          if (marcar) await marca(false);
          await recargar();
          toast(t.seDeshizo);
        } catch {
          toast(t.noSeDeshizo);
        }
      },
    });
  } catch (err) {
    console.error(err);
    toastError(async () => {
      await repo.guardarMovimiento(mov);
      await recargar();
    });
  }
}

async function borrar() {
  const e = get();
  const m = f.editando;
  if (!m || !dlg) return;
  const repo = getRepo();
  cerrarSheet(dlg);
  try {
    await repo.borrarMovimiento(m.id);
    const cubre =
      m.tipo === 'aporte' &&
      m.metaId &&
      m.planCubiertoCents > 0 &&
      e.datos &&
      itemHecho(e.datos.aportes, mesDe(m.fecha), e.persona, m.metaId);
    const marca = (hecho: boolean) =>
      repo.guardarAporte({
        mes: mesDe(m.fecha),
        persona: e.persona,
        clave: m.metaId as string,
        montoCents: m.planCubiertoCents,
        hecho,
        tasaCompra: m.tasaCompra,
      });
    if (cubre) await marca(false);
    await recargar();
    toast(t.borrado(t.tipos[m.tipo]), {
      label: t.deshacer,
      fn: async () => {
        try {
          await repo.guardarMovimiento(m);
          if (cubre) await marca(true);
          await recargar();
          toast(t.seDeshizo);
        } catch {
          toast(t.noSeDeshizo);
        }
      },
    });
  } catch (err) {
    console.error(err);
    toastError();
  }
}
