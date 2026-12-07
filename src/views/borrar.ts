/**
 * Deleting a category, goal, debt or stage from Ajustes: a confirmation that says what it has and,
 * when it has something, where to move it. The item disappears at once with "Deshacer"; the real
 * deletion runs when the toast goes away, so undo only cancels it.
 */
import {
  afectado,
  borrarCategoria,
  borrarDeuda,
  borrarMeta,
  destinosCategoria,
  destinosDeuda,
  destinosMeta,
  esRenta,
} from '../core/borrar';
import { otra } from '../core/model';
import { get, getRepo, ocultarMientras, recargar, soltarPendiente } from '../app/store';
import type { Datos } from '../data/repo';
import { toast } from '../ui/feedback';
import { $, html, type Html } from '../ui/html';
import { abrirSheet, cerrarSheet, sheetMarkup } from '../ui/sheet';
import { t } from '../strings';

interface Pedido {
  titulo: string;
  detalle: string;
  /** Where to move what it has; null = nothing to choose. The first one starts selected. */
  opciones: Array<[string | null, string]> | null;
  etiqueta?: string;
  pie?: string;
  ejecutar: (destino: string | null) => void;
}

function confirmar(p: Pedido): void {
  let destino: string | null = p.opciones?.[0]?.[0] ?? null;
  const chips = () =>
    (p.opciones ?? []).map(
      ([id, n]) =>
        html`<button type="button" data-a="dest" data-v="${id ?? ''}" aria-pressed="${id === destino}">
          ${n}
        </button>`,
    );
  const cuerpo = html`<p class="t-body">${p.detalle}</p>
    ${
      p.opciones
        ? html`<div>
            <span class="field-label" id="br-l">${p.etiqueta ?? ''}</span>
            <div class="pick-grid" role="group" aria-labelledby="br-l" id="br-opc">${chips()}</div>
          </div>`
        : ''
    }
    ${p.pie ? html`<p class="t-foot muted">${p.pie}</p>` : ''}
    <button class="btn destructive wide" id="br-ok" type="button">${t.borrar}</button>`;
  abrirSheet(sheetMarkup('br', p.titulo, cuerpo), (dlg) => {
    dlg.addEventListener('click', (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>('[data-a="dest"]');
      if (b) {
        destino = b.dataset.v || null;
        ($('#br-opc', dlg) as HTMLElement).innerHTML = html`${chips()}`.s;
        return;
      }
      if ((ev.target as Element).closest('#br-ok')) {
        cerrarSheet(dlg);
        p.ejecutar(destino);
      }
    });
  });
}

/** Hides it now, deletes it for real when the undo toast goes away. */
function borrarConDeshacer(
  clave: string,
  nombre: string,
  local: (d: Datos) => Datos,
  servidor: () => Promise<void>,
) {
  ocultarMientras(clave, local);
  toast(
    t.borradoX(nombre),
    {
      label: t.deshacer,
      fn: async () => {
        soltarPendiente(clave);
        await recargar();
        toast(t.seDeshizo);
      },
    },
    () => {
      void (async () => {
        try {
          await servidor();
        } catch (err) {
          console.error(err);
          toast(t.noSeBorro(nombre));
        } finally {
          soltarPendiente(clave);
          await recargar();
        }
      })();
    },
  );
}

export function pedirBorrarCategoria(id: string): void {
  const e = get(),
    d = e.datos;
  const c = d?.categorias.find((x) => x.id === id);
  if (!d || !c) return;
  if (esRenta(d.planes, d.categorias, id)) {
    toast(t.rentaNoSeBorra);
    return;
  }
  const a = afectado(d, 'categoriaId', id, e.persona);
  const destinos = destinosCategoria(d.planes, d.categorias, id);
  confirmar({
    titulo: t.borrarQue(c.nombre),
    detalle: a.movimientos
      ? t.tieneGastos(a.movimientos, a.realCents, a.delOtro, otra(e.persona))
      : t.sinGastosCat,
    opciones: a.movimientos
      ? [...destinos.map((x) => [x.id, x.nombre] as [string, string]), [null, t.sinCategoria]]
      : null,
    etiqueta: t.pasarGastosA,
    pie: t.presupuestoPasa,
    ejecutar: (destino) =>
      borrarConDeshacer(
        `cat:${id}`,
        c.nombre,
        (x) => ({ ...x, ...borrarCategoria(x, id, destino) }),
        () => getRepo().borrarCategoria(id, destino),
      ),
  });
}

export function pedirBorrarMeta(id: string): void {
  const e = get(),
    d = e.datos;
  const m = d?.metas.find((x) => x.id === id);
  if (!d || !m) return;
  const a = afectado(d, 'metaId', id, e.persona);
  const destinos = destinosMeta(d.metas, id);
  const tiene = a.movimientos > 0 || a.marcados > 0 || m.saldoInicialCents > 0;
  confirmar({
    titulo: t.borrarQue(m.nombre),
    detalle: tiene
      ? t.tieneMovs(a.movimientos, a.marcados) + (destinos.length ? '' : ` ${t.seBorranConEl}`)
      : t.sinMovs,
    opciones:
      tiene && destinos.length
        ? [...destinos.map((x) => [x.id, x.nombre] as [string, string]), [null, t.borrarloTodo]]
        : null,
    etiqueta: t.pasarFondoA,
    pie: tiene && destinos.length ? t.fondoPasa : undefined,
    ejecutar: (destino) =>
      borrarConDeshacer(
        `meta:${id}`,
        m.nombre,
        (x) => ({ ...x, ...borrarMeta(x, id, destino) }),
        () => getRepo().borrarMeta(id, destino),
      ),
  });
}

export function pedirBorrarDeuda(id: string): void {
  const e = get(),
    d = e.datos;
  const x = d?.deudas.find((y) => y.id === id);
  if (!d || !x) return;
  const a = afectado(d, 'deudaId', id, e.persona);
  const destinos = destinosDeuda(d.deudas, id);
  const tiene = a.movimientos > 0 || a.marcados > 0;
  confirmar({
    titulo: t.borrarQue(x.nombre),
    detalle: tiene
      ? t.tieneMovs(a.movimientos, a.marcados) + (destinos.length ? '' : ` ${t.seBorranConElla}`)
      : t.sinPagos,
    opciones:
      tiene && destinos.length
        ? [...destinos.map((y) => [y.id, y.nombre] as [string, string]), [null, t.borrarloTodo]]
        : null,
    etiqueta: t.pasarDeudaA,
    pie: tiene && destinos.length ? t.deudaPasa : undefined,
    ejecutar: (destino) =>
      borrarConDeshacer(
        `deuda:${id}`,
        x.nombre,
        (y) => ({ ...y, ...borrarDeuda(y, id, destino) }),
        () => getRepo().borrarDeuda(id, destino),
      ),
  });
}

export function pedirBorrarEtapa(id: string): void {
  const x = get().datos?.etapas.find((y) => y.id === id);
  if (!x) return;
  confirmar({
    titulo: t.borrarQue(x.nombre),
    detalle: t.etapaSeBorra,
    opciones: null,
    ejecutar: () =>
      borrarConDeshacer(
        `etapa:${id}`,
        x.nombre,
        (d) => ({ ...d, etapas: d.etapas.filter((y) => y.id !== id) }),
        () => getRepo().borrarEtapa(id),
      ),
  });
}

/** Tag next to something archived before deleting existed; now it can only be deleted. */
export const etiquetaArchivada = (archivada: boolean): Html =>
  archivada ? html` <span class="tag">${t.archivada}</span>` : html``;
