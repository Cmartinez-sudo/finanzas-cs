# Finanzas Carlos & Sofía

App para llevar los gastos, aportes, fondos y deudas de la pareja, con gráficos.

- App: https://cmartinez-sudo.github.io/finanzas-cs/
- Sin Supabase configurado (o con `?demo` en la URL) abre en **modo demo** con datos ficticios.

## Cómo funciona el dinero

- Todo se guarda en **centavos enteros**, nunca como decimales flotantes.
- La unidad es el **dólar real**: lo que de verdad salió de sus dólares. A los dos les pagan en dólares y
  consiguen bolívares vendiendo USDT, así que los bolívares valen lo que costó comprarlos.
- Al anotar, primero: **¿Cómo pagaste? Dólares | Bolívares**.
  - **Dólares** (Zelle, tarjeta, efectivo) → el monto tal cual.
  - **Bolívares** → dos preguntas:
    1. **El precio estaba en**: `Bs` (se escriben los bolívares), `$ BCV` o `€ BCV` (se escribe el precio y se
       pasa a bolívares con la tasa BCV del dólar o del euro de ese día).
    2. **Compraste los Bs a**: `Binance` del día (por defecto) o `Mi tasa` (la tasa a la que de verdad los
       compraste; arranca con la Binance del día).
  - Dólar real = `bolívares ÷ tasa de compra`. La app lo muestra en una línea: _Pagaste Bs 9.350 → te costó $8,64_
    (precio $10 a BCV 935, Bs comprados a 1.082).
- El costo se calcula y se **congela al guardar**; cambiar la tasa después no reescribe la historia. Los gastos
  viejos no cambian.
- El plan es **versionado por mes**: editarlo cambia el mes actual en adelante; los meses pasados conservan el suyo.
- **Borrar** una categoría, un fondo o una deuda pasa lo que tenía a otra del mismo tipo (o lo borra con ella):
  los gastos conservan para quién eran, así que el saldo entre los dos no cambia. La renta no se puede borrar.

## Puesta en marcha

1. **Base de datos.** Supabase → SQL Editor → pegar `supabase/migrations/001_esquema_v2.sql`,
   cambiar `CORREO_CARLOS` y `CORREO_SOFIA` por los correos reales → Run. Después, en orden, `002_…` y `003_…`.
   (Opcional: después correr el archivo con el plan inicial, que se guarda fuera de este repo público.)
2. **Usuarios.** Supabase → Authentication → crear los dos usuarios con contraseña y desactivar los registros nuevos.
3. **Configuración.** Poner la Project URL y la anon key en `public/config.js`.
   La anon key es pública por diseño; la seguridad está en las reglas RLS.
4. **Publicación.** GitHub → Settings → Pages → Source: **GitHub Actions**.
   El workflow _Publicar app_ compila y publica con cada push a `main` y después de cada actualización de tasas.

## Tasas

El workflow _Actualizar tasas_ corre dos veces al día, guarda `public/tasas.json` (la de hoy: BCV del dólar,
BCV del euro y Binance) y agrega el día a `public/tasas-historial.json`. Las correcciones a mano desde la app se guardan en Supabase y ganan para ese día.

## Desarrollo

```sh
npm install
npm run dev        # servidor local (modo demo si config.js está vacío)
npm run check      # lint + formato + tests + build
npm run capturas   # capturas de todas las pantallas y gráficos, claro y oscuro (falla si hay errores en consola)
```

Estructura:

- `src/core/` lógica pura con tests: dinero, tasas y dólar real, plan, agregados de los gráficos, fechas.
- `src/data/` almacenamiento: Supabase, demo, tasas publicadas, validación de respaldos.
- `src/views/` pantallas; `src/ui/` piezas comunes (plantillas, sheets, gráficos, feedback).
- `src/strings.ts` todos los textos.
