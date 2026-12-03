# Contratos reales utilizados (backend existente, sin cambios)

Base: `https://iot.leonardoalvarezperez.com` · WSS: `wss://iot.leonardoalvarezperez.com/ws/vehiculos/{id}` · Vehículo de prueba: `1` · Swagger: `<API_BASE>/docs`

| Uso | Método y ruta | Autenticación | Solicitud | Respuesta / códigos |
|---|---|---|---|---|
| API disponible | `GET /` | ninguna | — | 200 `{proyecto, docs, websocket}` |
| RDS disponible | `GET /salud/bd` | ninguna | — | 200 `{bd:"disponible"}` · 503 · 404 si el backend es anterior (la app muestra «Sin verificar») |
| Iniciar sesión | `POST /auth/login` | ninguna | `{correo, password}` | 200 `{token, tipo, expira_en, usuario{id_usuario,nombre,correo,rol}}` · 401 · 429 |
| Entrar como invitado | `POST /invitado/entrar` | ninguna | — | 201 igual que login + `sesion` · 409 si la unidad está ocupada · 403 si está desactivado |
| Cerrar sesión | `POST /auth/logout` | Bearer | — | 200 |
| Catálogo de comandos | `GET /vehiculos/{id}/comandos` | Bearer (opcional según configuración) | — | 200 lista `{id_comando, codigo, nombre, activo, …}` |
| Lista de DEMOs | `GET /vehiculos/{id}/demos` | Bearer | — | 200 lista `{id_demo, nombre, …}` |
| Ejecutar DEMO | `POST /demos/{id_demo}/ejecutar` | Bearer | — | 202 · 403 (invitado) · 409 (ya hay una en curso) |
| Cancelar DEMO | `POST /vehiculos/{id}/demos/cancelar` | Bearer | — | 200 · 404 si no había DEMO |
| Enviar comando | `POST /movimiento` | `Authorization: Bearer <token>` | `{"id_vehiculo": 1, "id_comando": <id>}` | 200 `{mensaje:"Movimiento registrado", estado}` · 401 · 403 (comando no permitido) · 404 · 409 (reserva de invitado o DEMO en ejecución) · 503 |

## Evento WSS de comando (real)
```json
{ "tipo": "movimiento_manual", "id_vehiculo": 1, "id_comando": 3, "estado": [ ... ], "fecha_hora": "..." }
```
Otros eventos: `estado_inicial` (al conectar), `demo_*`, `sesion_invitado_*`. La app solo usa `tipo`, `id_vehiculo`, `id_comando` y `fecha_hora`; **no inventa campos**.

Autenticación WSS desde el navegador: subprotocolos `["iot.v1", "auth.<token en base64url>"]` (los navegadores no pueden enviar encabezados). Postman/ESP32 usan `Authorization: Bearer <token>`.

## Catálogo (comandos usados)
`AVANZAR, RETROCEDER, GIRAR_IZQUIERDA, GIRAR_DERECHA, SUBIR_BRAZO, BAJAR_BRAZO, ABRIR_PALA, CERRAR_PALA, LUZ_ENCENDER, LUZ_APAGAR, SILENCIO_ACTIVAR, SILENCIO_DESACTIVAR, DETENER` y la DEMO por su propio endpoint. Se enlazan **por nombre** con el catálogo real (`assets/js/config.js → NOMBRES`); los `id_comando` se leen de la API, no se fijan en el código.
Si el catálogo no trae alguno, ese gesto no se envía y la consola lo avisa. Si falta `DETENER`, no se permite habilitar el envío.

## Bloqueos / límites
- No existe endpoint para «estado de ejecución física»: un evento WSS = la API registró y difundió la orden.
- No se modificó backend, base de datos ni la aplicación CONTROL.

## Correspondencia con la excavadora (esta práctica)
El catálogo no tiene comandos llamados «cabina» ni «subir/bajar pala». En esta unidad el firmware del ESP32 ejecuta:

| Acción de la práctica | Comando real del catálogo | Qué hace la excavadora |
|---|---|---|
| Girar cabina a la izquierda | `CERRAR_PALA` | gira el cuerpo a la izquierda |
| Girar cabina a la derecha | `ABRIR_PALA` | gira el cuerpo a la derecha |
| Subir la pala | `SUBIR_BRAZO` | sube (abre) la pala |
| Bajar la pala | `BAJAR_BRAZO` | baja (cierra) la pala |

Se configura en `assets/js/config.js → NOMBRES`; los `id_comando` siempre se leen de la API. No se inventan códigos.
