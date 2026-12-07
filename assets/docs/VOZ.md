# Control por voz con IA (práctica 5.3)

Asistente con nombre (estilo «Alexa»), sin tocar nada: al entrar a «Voz · IA» con sesión iniciada, el micrófono empieza a escuchar solo. El asistente se llama **Titán** (se cambia en la página). Solo atiende cuando oye su nombre: «Titán, mueve el carrito a la izquierda». La orden termina cuando te quedas callado **2 s**; entonces la IA la interpreta, se valida con el catálogo real, se ejecuta (pulso corto + DETENER automático) y responde en voz alta. Luego vuelve a esperar su nombre.
- **«Alto» / «detente» / «stop»** detiene al instante **sin** decir el nombre y sin IA.
- Si solo dices «Titán», espera la orden hasta 6 s.
- Opcional: interruptor «Preguntar ¿lo hago? antes de mover» (responde «sí» / «no» sin decir el nombre).
- El botón redondo pausa o reanuda el asistente (se recuerda al recargar).
- Detección del nombre: reconocimiento de voz del navegador (Chrome, Edge, Safari, Chrome Android). En Chrome ese servicio es de Google. Solo el texto de la orden (lo que sigue al nombre) llega a Gemini/Groq, así se gasta muy poca cuota gratuita.
- Navegadores sin reconocimiento (Firefox): modo audio; cada frase va como audio a la IA y solo se obedece si la transcripción trae el nombre (más consumo).
- La primera vez el navegador pide permiso de micrófono; si lo bloquea, basta tocar la página una vez.
- Cuota agotada (429) o sesión inválida → ERROR y **Rearmar** a mano. Fallos momentáneos (red, timeout) → se descarta la orden y sigue escuchando.

Flujo: nombre → orden → `POST /voice/interpret` (servicio auxiliar en EC2) → Gemini o Groq → propuesta JSON → validación (Pydantic en el servidor y otra vez en el navegador) → ejecución directa (o confirmación si está activada) → `POST /movimiento` (API existente) → evento WSS.
La IA **propone**; nunca ejecuta, ni genera rutas, SQL o código.

## Frases y códigos reales
| «Titán,» y luego… | Código real (BD, no cambia) | Nombre que se muestra |
|---|---|---|
| «Avanza un poco», «adelante» | `AVANZAR` | Adelante |
| «Muévete hacia atrás» | `RETROCEDER` | Retroceder |
| «Gira el brazo a la izquierda» | `GIRAR_IZQUIERDA` | Girar brazo izquierda |
| «Gira el brazo a la derecha» | `GIRAR_DERECHA` | Girar brazo derecha |
| «Sube el brazo», «levanta el brazo» | `SUBIR_BRAZO` | Subir brazo |
| «Baja el brazo» | `BAJAR_BRAZO` | Bajar brazo |
| «Gira a la izquierda», «mueve el carrito a la izquierda» | `CERRAR_PALA` | Girar izquierda |
| «Gira a la derecha» | `ABRIR_PALA` | Girar derecha |
| «Enciende / apaga la luz» | `LUZ_ENCENDER` / `LUZ_APAGAR` | Luz |
| «Silencia» / «activa el sonido» | `SILENCIO_ACTIVAR` / `SILENCIO_DESACTIVAR` | Sonido |
| «Alto», «detente» (sin el nombre) | `DETENER` | Detener al instante, sin IA |

Los nombres de la BD no se cambian porque el ESP32 y las apps los usan como identificador; solo cambia el nombre que se muestra.
El ejemplo del enunciado («ELEVAR_BRAZO», «DESCENDER_CUCHARA», «PARADA_GENERAL») no existe en el catálogo: se usan los códigos reales. DEMO nunca se ofrece a la IA.

## Contrato de la IA
`{"valido": bool, "transcripcion": str, "codigo": str|null, "duracion_ms": int}`
- `codigo` debe existir en el catálogo real (se lee de la API con el token del usuario).
- `duracion_ms` entre 500 y 1000 para movimientos; 0 para luz, sonido y DETENER. Fuera de rango se **rechaza**, no se corrige.
- Se rechazan: negaciones, órdenes múltiples, ambigüedad, conversación casual, silencio, audio incompleto y códigos desconocidos.

## Límites y seguridad
Audio ≤ 8 s y ≤ 2 MB, MIME permitido (webm, ogg, mp4, mpeg, wav, aac), timeout de 20 s en el servidor y 25 s en el navegador, 8 interpretaciones por minuto por usuario. El audio no se guarda. Silencio detectado en el navegador = no se consulta a la IA.
Ante 429 (cuota), timeout, JSON inválido, pérdida del WSS o error REST: se invalida la propuesta, se desarma (STOP si había movimiento y hay canal) y se exige **Rearmar**. Nada se reenvía solo.

## Pruebas funcionales (registra lo observado)
Teléfono / navegador: ____________ · Proveedor: ____________ · Hardware **desconectado**.
| ID | Prueba | Esperado | Observado |
|---|---|---|---|
| A | Micrófono real, permiso, grabación y transcripción | onda visible, transcripción correcta | |
| B | Cada código con frases equivalentes | propuesta correcta → confirmar → HTTP 200 → `movimiento_manual` en Postman | |
| C | Silencio, ruido, «no avances», «avanza y gira», «hola», código inventado | rechazo sin movimiento | |
| D | 429, timeout, JSON inválido, WSS caído, error REST | ERROR, sin reenvío, Rearmar | |
| E | Móvil, escritorio, permiso negado, sin micrófono, HTTPS | texto de prueba disponible; funciona en Pages | |
