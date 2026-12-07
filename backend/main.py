"""Servicio auxiliar de IA para la excavadora IoT (práctica 5.3).

Es un servicio APARTE de las 21 APIs: no las modifica ni accede a la base de datos.
  POST /voice/interpret  -> recibe audio (o texto de prueba), consulta Gemini o Groq y devuelve una
                            PROPUESTA validada. No ejecuta movimientos: el navegador pide confirmación
                            y luego usa POST /movimiento de la API existente.
  GET  /voice/salud      -> qué proveedores están configurados (sin exponer claves).

Seguridad: token de sesión validado con GET /auth/yo de la API existente, CORS por lista de orígenes,
límite de peticiones por usuario, tamaño máx. 2 MB, duración máx. 8 s, MIME permitido y timeout.
El audio solo vive en memoria durante la petición: no se guarda.

Ejecutar:  uvicorn main:app --host 127.0.0.1 --port 8001
"""
from __future__ import annotations

import asyncio
import os
import time
from collections import defaultdict, deque
from typing import Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from providers import PROVEEDORES, ErrorProveedor
from schemas import Confirmacion, Propuesta, catalogo_permitido, clasificar_confirmacion, rechazo, validar_propuesta

load_dotenv()

API_BASE = os.getenv("API_BASE", "http://127.0.0.1:8000").rstrip("/")
VEHICLE_ID = int(os.getenv("VEHICLE_ID", "1"))
MAX_BYTES = int(os.getenv("VOZ_MAX_BYTES", str(2 * 1024 * 1024)))
MAX_MS = int(os.getenv("VOZ_MAX_MS", "8000"))
TIMEOUT_IA = float(os.getenv("VOZ_TIMEOUT_S", "20"))
LIMITE_POR_MINUTO = int(os.getenv("VOZ_LIMITE_MINUTO", "20"))   # conversación: orden + «sí» cuentan como 2
MIME_PERMITIDOS = {"audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/aac"}
ORIGENES = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "https://21200574.github.io,http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080").split(",") if o.strip()]

app = FastAPI(title="Servicio auxiliar de voz con IA", version="1.0.0",
              description="Interpreta órdenes de voz y devuelve una propuesta validada. No ejecuta movimientos.")
app.add_middleware(CORSMiddleware, allow_origins=ORIGENES, allow_methods=["GET", "POST"],
                   allow_headers=["Authorization", "Content-Type"], allow_credentials=False)

_sesiones: dict[str, tuple[float, dict]] = {}     # token -> (expira, usuario)   caché de 60 s
_catalogo: dict[str, tuple[float, set[str]]] = {}  # token -> (expira, códigos)  caché de 5 min
_peticiones: dict[str, deque] = defaultdict(deque)


async def _usuario(authorization: Optional[str]) -> tuple[str, dict]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Falta el token de sesión")
    token = authorization[7:].strip()
    ahora = time.monotonic()
    if token in _sesiones and _sesiones[token][0] > ahora:
        return token, _sesiones[token][1]
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get(f"{API_BASE}/auth/yo", headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError:
        raise HTTPException(503, "No se pudo validar la sesión con la API")
    if r.status_code != 200:
        raise HTTPException(401, "Sesión no válida o expirada")
    usuario = r.json()
    _sesiones[token] = (ahora + 60, usuario)
    return token, usuario


async def _permitidos(token: str) -> set[str]:
    ahora = time.monotonic()
    if token in _catalogo and _catalogo[token][0] > ahora:
        return _catalogo[token][1]
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get(f"{API_BASE}/vehiculos/{VEHICLE_ID}/comandos", headers={"Authorization": f"Bearer {token}"})
        r.raise_for_status()
        lista = r.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "No se pudo leer el catálogo real de comandos")
    nombres = [c.get("nombre", "") for c in lista if isinstance(c, dict) and c.get("activo", 1)]
    permitidos = catalogo_permitido(nombres)
    _catalogo[token] = (ahora + 300, permitidos)
    return permitidos


def _limitar(clave: str) -> None:
    ahora = time.monotonic()
    cola = _peticiones[clave]
    while cola and ahora - cola[0] > 60:
        cola.popleft()
    if len(cola) >= LIMITE_POR_MINUTO:
        raise HTTPException(429, f"Límite de {LIMITE_POR_MINUTO} interpretaciones por minuto. Espera un momento.")
    cola.append(ahora)


@app.get("/voice/salud")
def salud():
    return {
        "servicio": "disponible",
        "proveedores": {n: p.configurado() for n, p in PROVEEDORES.items()},
        "max_ms": MAX_MS, "max_bytes": MAX_BYTES,
    }


async def _entrada(proveedor, audio, texto, duracion_ms, authorization):
    """Autenticación, límite, proveedor y validación del audio o texto (común a las dos rutas)."""
    token, usuario = await _usuario(authorization)
    _limitar(str(usuario.get("id_usuario", token)))
    p = PROVEEDORES.get(proveedor)
    if p is None:
        raise HTTPException(422, "Proveedor desconocido")
    if not p.configurado():
        raise HTTPException(503, f"El proveedor {proveedor} no está configurado en el servidor")
    datos_audio: Optional[bytes] = None
    mime: Optional[str] = None
    if audio is not None:
        mime = (audio.content_type or "").split(";")[0].strip().lower()
        if mime not in MIME_PERMITIDOS:
            raise HTTPException(415, f"Formato de audio no permitido: {mime or 'desconocido'}")
        if duracion_ms <= 0 or duracion_ms > MAX_MS:
            raise HTTPException(422, f"La grabación debe durar entre 0 y {MAX_MS // 1000} s")
        datos_audio = await audio.read(MAX_BYTES + 1)
        if len(datos_audio) > MAX_BYTES:
            raise HTTPException(413, "El audio supera 2 MB")
    else:
        texto = (texto or "").strip()
        if not texto:
            raise HTTPException(422, "Envía audio o un texto de prueba")
        if len(texto) > 200:
            raise HTTPException(422, "El texto de prueba es demasiado largo")
    return token, p, datos_audio, mime, texto


async def _llamar(fn, *args):
    try:
        return await asyncio.wait_for(asyncio.to_thread(fn, *args), TIMEOUT_IA)
    except asyncio.TimeoutError:
        raise HTTPException(504, "La IA tardó demasiado en responder")
    except ErrorProveedor as e:
        raise HTTPException(429 if e.cuota else 502, str(e))


@app.post("/voice/interpret", response_model=Propuesta)
async def interpretar(
    proveedor: str = Form(...),
    audio: Optional[UploadFile] = File(None),
    texto: Optional[str] = Form(None),
    duracion_ms: int = Form(0),
    authorization: Optional[str] = Header(None),
):
    """Orden de voz -> propuesta validada (no ejecuta nada)."""
    token, p, datos_audio, mime, texto = await _entrada(proveedor, audio, texto, duracion_ms, authorization)
    if datos_audio is not None and len(datos_audio) < 1000:
        return rechazo("", "audio vacío o incompleto")
    permitidos = await _permitidos(token)
    crudo = await _llamar(p.interpretar, datos_audio, mime, texto, permitidos)
    return validar_propuesta(crudo, permitidos)


@app.post("/voice/confirm", response_model=Confirmacion)
async def confirmar(
    proveedor: str = Form(...),
    audio: Optional[UploadFile] = File(None),
    texto: Optional[str] = Form(None),
    duracion_ms: int = Form(0),
    authorization: Optional[str] = Header(None),
):
    """«Sí» / «no» para la propuesta vigente. Solo transcribe; la respuesta se decide con reglas fijas.
    No ejecuta nada: el navegador confirma o cancela su propuesta."""
    _, p, datos_audio, mime, texto = await _entrada(proveedor, audio, texto, duracion_ms, authorization)
    if datos_audio is not None and len(datos_audio) < 1000:
        return Confirmacion(transcripcion="", respuesta="otro")
    transcripcion = await _llamar(p.transcribir, datos_audio, mime, texto)
    return clasificar_confirmacion(transcripcion)
