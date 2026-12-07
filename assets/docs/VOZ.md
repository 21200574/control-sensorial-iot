# Control por voz con IA (práctica 5.3)

Modo conversación: el usuario activa la escucha una vez; la detección de voz por energía (umbral = 3.5 × ruido de fondo medido al inicio) corta cada frase tras 0.9 s de silencio (máx. 8 s). La app responde con la voz del navegador y pausa la escucha mientras habla. La confirmación se hace diciendo «sí» / «no» (`POST /voice/confirm`: el servidor solo transcribe y decide con reglas fijas; una frase larga cuenta como orden nueva). DETENER se ejecuta sin preguntar porque detener siempre es seguro. El modo manual (Grabar / Finalizar) sigue disponible.

Flujo: micrófono → `POST /voice/interpret` (servicio auxiliar en EC2) → Gemini o Groq → propuesta JSON → validación (Pydantic en el servidor y otra vez en el navegador) → **confirmación** → `POST /movimiento` (API existente) → evento WSS.
La IA **propone**; nunca ejecuta, ni genera rutas, SQL o código.

## Frases y códigos reales
| Di algo como… | Código real | Acción física en esta excavadora |
|---|---|---|
| «Avanza un poco» | `AVANZAR` | Avanzar |
| «Muévete hacia atrás» | `RETROCEDER` | Retroceder |
| «Gira a la izquierda» | `GIRAR_IZQUIERDA` | Girar orugas a la izquierda |
| «Gira a la derecha» | `GIRAR_DERECHA` | Girar orugas a la derecha |
| «Gira la cabina a la izquierda» | `CERRAR_PALA` | Girar cabina a la izquierda |
| «Gira la cabina a la derecha» | `ABRIR_PALA` | Girar cabina a la derecha |
| «Levanta el brazo», «sube la pala» | `SUBIR_BRAZO` | Subir la pala |
| «Baja la cuchara» | `BAJAR_BRAZO` | Bajar la pala |
| «Enciende / apaga la luz» | `LUZ_ENCENDER` / `LUZ_APAGAR` | Luz |
| «Silencia» / «activa el sonido» | `SILENCIO_ACTIVAR` / `SILENCIO_DESACTIVAR` | Sonido |
| «Detente», «alto» | `DETENER` | Detener |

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
