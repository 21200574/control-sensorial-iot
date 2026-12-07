"""Adaptadores de proveedores de IA (intercambiables: SRP, OCP y DIP).

Cada proveedor recibe el audio (o un texto de prueba) y el catálogo autorizado, y devuelve el JSON
crudo del modelo como dict. No valida ni ejecuta nada: eso lo hacen schemas.py y el navegador.
"""
from __future__ import annotations

import json
import os
import re
import unicodedata
from abc import ABC, abstractmethod
from typing import Optional

# Significado de cada código en ESTA excavadora (el firmware del ESP32 decide el movimiento físico).
DESCRIPCIONES = {
    "AVANZAR": "«Adelante»: avanzar, ir hacia adelante",
    "RETROCEDER": "«Retroceder»: ir hacia atrás, reversa",
    "GIRAR_IZQUIERDA": "«Girar brazo izquierda»: girar EL BRAZO a la izquierda (solo si menciona el brazo)",
    "GIRAR_DERECHA": "«Girar brazo derecha»: girar EL BRAZO a la derecha (solo si menciona el brazo)",
    "SUBIR_BRAZO": "«Subir brazo»: subir o levantar el brazo, la pala o la cuchara",
    "BAJAR_BRAZO": "«Bajar brazo»: bajar el brazo, la pala o la cuchara",
    "CERRAR_PALA": "«Girar izquierda»: girar o voltear a la izquierda sin mencionar el brazo (el carrito, la cabina o el cuerpo)",
    "ABRIR_PALA": "«Girar derecha»: girar o voltear a la derecha sin mencionar el brazo (el carrito, la cabina o el cuerpo)",
    "LUZ_ENCENDER": "encender la luz",
    "LUZ_APAGAR": "apagar la luz",
    "SILENCIO_ACTIVAR": "silenciar, quitar el sonido",
    "SILENCIO_DESACTIVAR": "activar el sonido, quitar el silencio",
    "DETENER": "detener, parar, alto, frena, detén todo",
}


class ErrorProveedor(Exception):
    """Error del proveedor. cuota=True cuando responde 429 (cuota gratuita agotada)."""

    def __init__(self, mensaje: str, cuota: bool = False):
        super().__init__(mensaje)
        self.cuota = cuota


def construir_instruccion(permitidos: set[str]) -> str:
    lineas = "\n".join(f"- {c}: {DESCRIPCIONES.get(c, c.replace('_', ' ').lower())}" for c in sorted(permitidos))
    return (
        "Eres el intérprete de órdenes de voz en español para una excavadora de juguete IoT.\n"
        "Interpreta ÚNICAMENTE un movimiento del catálogo autorizado:\n"
        f"{lineas}\n"
        "Responde SOLO un objeto JSON con exactamente estas claves:\n"
        '{"valido": bool, "transcripcion": str, "codigo": str o null, "duracion_ms": int}\n'
        "Reglas:\n"
        "- transcripcion: lo que dijo la persona, en español.\n"
        "- codigo: uno de los códigos de la lista, escrito igual; nunca inventes otro.\n"
        "- duracion_ms: entre 500 y 1000 (500 si dice «un poco», 1000 si dice «más» o «bastante»); 0 para luz, sonido y DETENER.\n"
        "- valido=false y codigo=null si: hay negación («no avances»), es ambiguo, hay varias órdenes,"
        " es conversación casual, silencio, ruido, audio incompleto o algo ajeno a la excavadora.\n"
        "- Nunca devuelvas rutas, URLs, SQL ni código.\n"
        'Ejemplo: {"valido": true, "transcripcion": "avanza un poco", "codigo": "AVANZAR", "duracion_ms": 500}'
    )


def _json(texto: Optional[str]) -> dict:
    if not texto:
        raise ErrorProveedor("respuesta vacía del modelo")
    limpio = texto.strip()
    if limpio.startswith("```"):
        limpio = re.sub(r"^```(json)?|```$", "", limpio, flags=re.MULTILINE).strip()
    try:
        datos = json.loads(limpio)
    except json.JSONDecodeError as e:
        raise ErrorProveedor(f"JSON inválido del modelo: {e.msg}") from e
    if not isinstance(datos, dict):
        raise ErrorProveedor("el modelo no devolvió un objeto JSON")
    return datos


def _es_cuota(e: Exception) -> bool:
    codigo = getattr(e, "status_code", None) or getattr(e, "code", None)
    return codigo == 429 or "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e)


class Proveedor(ABC):
    nombre = "base"

    @abstractmethod
    def configurado(self) -> bool: ...

    @abstractmethod
    def interpretar(self, audio: Optional[bytes], mime: Optional[str], texto: Optional[str], permitidos: set[str]) -> dict: ...

    @abstractmethod
    def transcribir(self, audio: Optional[bytes], mime: Optional[str], texto: Optional[str]) -> str:
        """Solo transcribe (se usa para el «sí» / «no» de la confirmación)."""


class GeminiProveedor(Proveedor):
    """Gemini: procesa el audio directamente y devuelve JSON (response_mime_type)."""
    nombre = "gemini"

    def configurado(self) -> bool:
        return bool(os.getenv("GEMINI_API_KEY") and os.getenv("GEMINI_MODEL"))

    def interpretar(self, audio, mime, texto, permitidos):
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
        partes: list = [construir_instruccion(permitidos)]
        if audio:
            partes.append(types.Part.from_bytes(data=audio, mime_type=mime))
        else:
            partes.append(f"Instrucción escrita (prueba sin micrófono): {texto}")
        try:
            r = client.models.generate_content(
                model=os.environ["GEMINI_MODEL"],
                contents=partes,
                config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0),
            )
        except Exception as e:  # noqa: BLE001 - se traduce a un error controlado
            raise ErrorProveedor("cuota gratuita de Gemini agotada" if _es_cuota(e) else f"error de Gemini: {type(e).__name__}", _es_cuota(e)) from e
        return _json(r.text)

    def transcribir(self, audio, mime, texto):
        if not audio:
            return texto or ""
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
        try:
            r = client.models.generate_content(
                model=os.environ["GEMINI_MODEL"],
                contents=['Transcribe exactamente lo que dice este audio en español. Responde solo JSON: {"transcripcion": str}',
                          types.Part.from_bytes(data=audio, mime_type=mime)],
                config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0),
            )
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("cuota gratuita de Gemini agotada" if _es_cuota(e) else f"error de Gemini: {type(e).__name__}", _es_cuota(e)) from e
        t = _json(r.text).get("transcripcion", "")
        return t if isinstance(t, str) else ""


class GroqProveedor(Proveedor):
    """Groq: Whisper transcribe y un modelo de chat interpreta con salida JSON."""
    nombre = "groq"

    def configurado(self) -> bool:
        return bool(os.getenv("GROQ_API_KEY") and os.getenv("GROQ_CHAT_MODEL"))

    def _whisper(self, client, audio, mime) -> str:
        extension = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3",
                     "audio/wav": "wav", "audio/x-wav": "wav"}.get(mime or "", "webm")
        t = client.audio.transcriptions.create(
            file=(f"orden.{extension}", audio),
            model=os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
            language="es",
            response_format="json",
        )
        return (t.text or "").strip()

    def transcribir(self, audio, mime, texto):
        if not audio:
            return texto or ""
        from groq import Groq
        try:
            return self._whisper(Groq(api_key=os.environ["GROQ_API_KEY"]), audio, mime)
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("cuota gratuita de Groq agotada" if _es_cuota(e) else f"error de Groq: {type(e).__name__}", _es_cuota(e)) from e

    def interpretar(self, audio, mime, texto, permitidos):
        from groq import Groq

        client = Groq(api_key=os.environ["GROQ_API_KEY"])
        try:
            if audio:
                texto = self._whisper(client, audio, mime)
            r = client.chat.completions.create(
                model=os.environ["GROQ_CHAT_MODEL"],
                messages=[{"role": "system", "content": construir_instruccion(permitidos)},
                          {"role": "user", "content": texto or ""}],
                response_format={"type": "json_object"},
                temperature=0,
            )
        except Exception as e:  # noqa: BLE001
            raise ErrorProveedor("cuota gratuita de Groq agotada" if _es_cuota(e) else f"error de Groq: {type(e).__name__}", _es_cuota(e)) from e
        datos = _json(r.choices[0].message.content)
        datos.setdefault("transcripcion", texto or "")
        return datos


def _plano(t: str) -> str:
    return unicodedata.normalize("NFD", t).encode("ascii", "ignore").decode().lower()


class ReglasProveedor(Proveedor):
    """Sin IA: solo para probar la cadena con TEXTO (no audio). Palabras clave simples."""
    nombre = "reglas"
    REGLAS = [
        ("DETENER", r"\b(detente|deten|detener|para|alto|frena|stop)\b"),
        ("LUZ_ENCENDER", r"\b(enciende|prende)\b.*\bluz"),
        ("LUZ_APAGAR", r"\bapaga\b.*\bluz"),
        ("SILENCIO_ACTIVAR", r"\b(silencia|silencio|calla)\b"),
        ("SILENCIO_DESACTIVAR", r"\b(activa|pon)\b.*\b(sonido|volumen)"),
        # «Girar brazo izquierda/derecha» (GIRAR_*) solo si se menciona el brazo; si no, «Girar izquierda/derecha».
        ("GIRAR_IZQUIERDA", r"\b(gira|voltea|rota|mueve)\b.*\bbrazo\b.*\bizquierda"),
        ("GIRAR_DERECHA", r"\b(gira|voltea|rota|mueve)\b.*\bbrazo\b.*\bderecha"),
        ("SUBIR_BRAZO", r"\b(sube|levanta|eleva)\b.*\b(brazo|pala|cuchara)"),
        ("BAJAR_BRAZO", r"\b(baja|desciende)\b.*\b(brazo|pala|cuchara)"),
        ("CERRAR_PALA", r"^(?!.*\bbrazo\b).*\b(gira|voltea|dobla|rota|mueve)\b.*\bizquierda"),
        ("ABRIR_PALA", r"^(?!.*\bbrazo\b).*\b(gira|voltea|dobla|rota|mueve)\b.*\bderecha"),
        ("RETROCEDER", r"\b(retrocede|reversa|atras|hacia atras)\b"),
        ("AVANZAR", r"\b(avanza|adelante|camina|muevete hacia adelante)\b"),
    ]

    def configurado(self) -> bool:
        return True

    def transcribir(self, audio, mime, texto):
        return "" if audio and not texto else (texto or "")

    def interpretar(self, audio, mime, texto, permitidos):
        if audio and not texto:
            return {"valido": False, "transcripcion": "", "codigo": None, "duracion_ms": 0}
        t = _plano(texto or "")
        encontrados = [c for c, rx in self.REGLAS if c in permitidos and re.search(rx, t)]
        if len(encontrados) != 1:
            return {"valido": False, "transcripcion": texto or "", "codigo": None, "duracion_ms": 0}
        dur = 1000 if re.search(r"\b(mas|bastante|mucho)\b", t) else 500
        return {"valido": True, "transcripcion": texto or "", "codigo": encontrados[0], "duracion_ms": dur}


PROVEEDORES: dict[str, Proveedor] = {p.nombre: p for p in (GeminiProveedor(), GroqProveedor(), ReglasProveedor())}
