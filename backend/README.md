# Servicio auxiliar de voz con IA (FastAPI)

Servicio **separado** de las 21 APIs. Solo interpreta la voz y devuelve una **propuesta validada**; no ejecuta movimientos, no modifica la API existente y no toca la base de datos. Valida el token con `GET /auth/yo` y lee el catálogo con `GET /vehiculos/{id}/comandos` de tu API.

| Ruta (nueva, propuesta) | Qué hace |
|---|---|
| `POST /voice/interpret` | multipart: `proveedor` (gemini, groq o reglas), `audio` (≤ 2 MB, ≤ 8 s) o `texto` de prueba, `duracion_ms`. Requiere `Authorization: Bearer <token>`. Devuelve `{valido, transcripcion, codigo, duracion_ms, motivo}` |
| `POST /voice/confirm` | mismo formato; solo transcribe el «sí» / «no» y lo clasifica con reglas fijas → `{transcripcion, respuesta: "si"\|"no"\|"otro"}`. No ejecuta nada |
| `GET /voice/salud` | qué proveedores están configurados (sin mostrar claves) |

Errores: 401 sesión inválida · 413 audio > 2 MB · 415 formato no permitido · 422 datos inválidos · **429 cuota agotada o límite por usuario** · 502 JSON inválido del modelo · 503 proveedor sin configurar · 504 la IA tardó demasiado.

## 1. Obtener las claves gratuitas (sin facturación)
**Gemini**
1. Entra a <https://aistudio.google.com/apikey> e inicia sesión con tu cuenta de Google.
2. Crea una clave en un proyecto **sin facturación**. No actives el plan de pago.
3. En AI Studio revisa qué modelo acepta audio y es gratuito en tu cuenta (por ejemplo, `gemini-3.5-flash-lite`).

**Groq**
1. Entra a <https://console.groq.com/keys> y crea una clave en el **Free Plan**. No contrates Developer.
2. En <https://console.groq.com/docs/models> confirma un modelo de chat gratuito con salida JSON (`llama-3.3-70b-versatile` u `openai/gpt-oss-20b`).

Las cuotas gratuitas son limitadas y pueden cambiar. Si recibes **429**, la cuota se agotó: espera o cambia de proveedor, **no actives pagos**.

## 2. Instalar en el EC2 (Windows), en una carpeta y entorno virtual propios
```powershell
mkdir C:\ServidorIoT\Voz_IA
# copia aquí el contenido de la carpeta backend/
cd C:\ServidorIoT\Voz_IA
python -m venv .venv
.venv\Scripts\activate
python -m pip install -r requirements.txt
copy .env.example .env
notepad .env      # pega GEMINI_API_KEY y/o GROQ_API_KEY y revisa los modelos
```
`.env` vive **solo en el servidor**; nunca lo subas a GitHub.

## 3. Ejecutar y probar en el servidor
```powershell
uvicorn main:app --host 127.0.0.1 --port 8001
```
Abre <http://127.0.0.1:8001/docs> en el EC2. En `/voice/interpret`, pulsa *Authorize* o pon el header `Authorization: Bearer <token del login>`. Prueba primero `proveedor=reglas` con `texto=avanza un poco`, luego `gemini` y `groq`.

## 4. Publicarlo por HTTPS (sin abrir el puerto 8001)
En el proxy inverso que ya sirve `https://iot.leonardoalvarezperez.com`, envía las rutas que empiezan con `/voice/` a `http://127.0.0.1:8001` y deja todo lo demás en el puerto 8000. La configuración exacta depende del proxy que uses. La página espera el servicio en `https://iot.leonardoalvarezperez.com/voice/...` (`assets/js/config.js → IA.BASE`).

## 5. Pruebas
```bash
python -m pytest -q backend/tests     # 55 pruebas: JSON sintético, catálogo, negaciones, órdenes múltiples, «sí»/«no»
```
