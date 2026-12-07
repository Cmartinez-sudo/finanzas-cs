/** App state: one object, replaced on every change; views re-render from it. */
import type { Periodo } from '../core/fechas';
import { mesActual } from '../core/fechas';
import type { Persona } from '../core/model';
import type { Datos, Repo } from '../data/repo';

export type Tab = 'inicio' | 'gastos' | 'resumen' | 'fondos' | 'ajustes';
export type Vista = 'juntos' | Persona;

export interface Estado {
  datos: Datos | null;
  error: string | null;
  persona: Persona;
  mes: string;
  tab: Tab;
  /** Sub-page inside Ajustes, e.g. 'plan', 'categorias'. */
  pagina: string | null;
  resumen: { vista: Vista; periodo: Periodo; ancla: string; comparar: boolean; etapa: string | null };
}

const leer = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
export const recordar = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode: remembering is only a convenience */
  }
};

const TABS: Tab[] = ['inicio', 'gastos', 'resumen', 'fondos'];
const tabGuardada = leer('tab') as Tab | null;

let estado: Estado = {
  datos: null,
  error: null,
  persona: 'carlos',
  mes: mesActual(),
  tab: tabGuardada && TABS.includes(tabGuardada) ? tabGuardada : 'inicio',
  pagina: null,
  resumen: { vista: 'juntos', periodo: 'mes', ancla: mesActual(), comparar: false, etapa: null },
};

const oyentes = new Set<(e: Estado) => void>();

export const get = (): Estado => estado;

export function set(patch: Partial<Estado>): void {
  estado = { ...estado, ...patch };
  for (const f of oyentes) f(estado);
}

export function alCambiar(f: (e: Estado) => void): void {
  oyentes.add(f);
}

let repo: Repo | null = null;
export const setRepo = (r: Repo): void => {
  repo = r;
};
export function getRepo(): Repo {
  if (!repo) throw new Error('Repo not ready');
  return repo;
}

/**
 * Deletions waiting for their undo toast to go away. They are applied on top of every reload,
 * so a change from the other person doesn't bring the item back to the screen meanwhile.
 */
const pendientes = new Map<string, (d: Datos) => Datos>();

export function ocultarMientras(clave: string, f: (d: Datos) => Datos): void {
  pendientes.set(clave, f);
  const d = estado.datos;
  if (d) set({ datos: f(d) });
}
export const soltarPendiente = (clave: string): void => void pendientes.delete(clave);

function conPendientes(d: Datos): Datos {
  for (const f of pendientes.values()) {
    try {
      d = f(d);
    } catch {
      /* the other person already changed it: show what is stored */
    }
  }
  return d;
}

/** Reloads everything from storage and keeps the current screen. */
export async function recargar(): Promise<void> {
  try {
    set({ datos: conPendientes(await getRepo().cargar()), error: null });
  } catch (e) {
    console.error(e);
    const rls = /row-level security|42501|permission/i.test(
      String((e as { message?: string })?.message ?? e),
    );
    set({ error: rls ? 'sin-acceso' : 'carga' });
  }
}
