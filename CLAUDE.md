# Finanzas Carlos & Sofía — instrucciones para Claude Code

## Forma de trabajar: grilling siempre

Usa el skill grill-me (/grill-me) al empezar cualquier tarea.

Antes de escribir o cambiar código en CUALQUIER tarea, entrevístame a fondo hasta que entendamos lo mismo.
Recorre cada rama de las decisiones de diseño y resuélvelas una por una, en orden de dependencia.

- Pregunta con opciones de selección (AskUserQuestion), máximo 4 preguntas por ronda, con tu recomendación
  como primera opción y un ejemplo con números cuando ayude.
- Si algo se puede responder leyendo el código o los datos, léelo en vez de preguntar.
- Señala contradicciones entre mis respuestas y pregunta cuál vale.
- No programes nada hasta que yo confirme un resumen final de lo que vas a hacer.
- Al terminar, dime qué probaste y qué no pudiste probar.
- Háblame en español, en términos simples, sin jerga técnica.

## Reglas del proyecto

- Lee el README antes de empezar: dinero en centavos enteros, "dólar real" congelado al guardar, plan versionado por mes.
- Todos los textos van en `src/strings.ts`. La lógica pura va en `src/core/` con tests de vitest.
- Antes de terminar corre `npm run check` y `npm run capturas`, y revisa las capturas en claro y oscuro.
- Cambios de base de datos: un archivo nuevo en `supabase/migrations/` (002, 003…), que se pueda correr
  más de una vez sin error, sin borrar datos, y dime cuándo pegarlo en el SQL Editor de Supabase.
- El repositorio es público: nunca subas montos reales (sueldos, renta, saldos). Los tests y el modo demo
  usan números de ejemplo. Los archivos `*.local*` no se suben.
- "Deuda" en este código es una deuda externa (tarjeta BofA, deuda en Bs). Lo que Carlos y Sofía se deben
  entre ellos es otra cosa: llámalo "Cuentas entre los dos".
