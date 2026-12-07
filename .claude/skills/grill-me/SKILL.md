---
name: grill-me
description: Entrevistar a fondo a Carlos sobre un plan o cambio antes de programar, hasta entender lo mismo. Úsalo al empezar cualquier tarea de este repo o cuando él diga "grill me", "grilling" o "hazme preguntas".
---
# Grilling

Entrevístame sin descanso sobre cada parte del plan hasta que los dos entendamos exactamente lo mismo.

1. Lee primero el código, los datos y CLAUDE.md. Lo que se pueda responder leyendo, no lo preguntes.
2. Arma el árbol de decisiones del cambio y recórrelo rama por rama, en orden de dependencia
   (primero lo que cambia las demás respuestas).
3. Pregunta con AskUserQuestion: máximo 4 preguntas por ronda, tu recomendación como primera opción
   con "(Recomendado)", y un ejemplo con números de mentira cuando ayude.
4. Después de cada ronda, dime en una línea qué quedó decidido y sigue con la siguiente rama.
5. Si una respuesta contradice otra anterior o lo que hace el código hoy, dilo y pregunta cuál vale.
6. Pregunta también por los casos raros: datos viejos, el otro usuario, meses pasados, deshacer, modo demo.
7. Cuando no quede nada abierto, muéstrame un resumen final (qué cambia, qué no, migración SQL si hay,
   tests que vas a escribir) y espera mi "sí" antes de escribir código.
8. Háblame en español simple, sin jerga técnica.
