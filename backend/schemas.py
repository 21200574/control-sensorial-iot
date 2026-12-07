"""Esquemas y validación de la propuesta de la IA.

La IA solo PROPONE. Todo lo que devuelve se valida aquí con Pydantic estricto y contra el catálogo
real, sin importar lo que el modelo diga. Nada de lo que genere la IA se ejecuta como ruta, SQL o código.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Iterable, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr, ValidationError

DURACION_MIN_MS = 500
DURACION_MAX_MS = 1000

# Comandos que no son movimiento: se ejecutan una vez, sin pulso.
SIN_PULSO = {"DETENER", "LUZ_ENCENDER", "LUZ_APAGAR", "SILENCIO_ACTIVAR", "SILENCIO_DESACTIVAR"}
# La DEMO nunca se ofrece a la IA.
EXCLUIDOS = {"DEMO"}


class PropuestaIA(BaseModel):
    """Lo que el modelo debe devolver (se ignoran campos extra; solo se usan estos cuatro)."""
    model_config = ConfigDict(strict=True, extra="ignore")

    valido: StrictBool
    transcripcion: StrictStr = Field(max_length=300)
    codigo: Optional[StrictStr] = Field(default=None, max_length=40)
    duracion_ms: StrictInt


class Propuesta(BaseModel):
    """Respuesta del servicio auxiliar al navegador (ya validada)."""
    valido: bool
    transcripcion: str
    codigo: Optional[str]
    duracion_ms: int
    motivo: str = ""


def normalizar_codigo(texto: str) -> str:
    sin_acentos = unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[\s\-]+", "_", sin_acentos.strip().upper())


def catalogo_permitido(nombres: Iterable[str]) -> set[str]:
    return {normalizar_codigo(n) for n in nombres if n and normalizar_codigo(n) not in EXCLUIDOS}


_NEGACION = re.compile(r"\b(no|nunca|jamas|tampoco)\b", re.IGNORECASE)
_MULTIPLE = re.compile(r"\b(y\s+(luego|despues|tambien)|despues|luego|y\s+(avanza|retrocede|gira|sube|baja|abre|cierra|enciende|apaga))\b", re.IGNORECASE)


def _plano(texto: str) -> str:
    return unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode().lower()


def rechazo(transcripcion: str, motivo: str) -> Propuesta:
    return Propuesta(valido=False, transcripcion=transcripcion[:300], codigo=None, duracion_ms=0, motivo=motivo)


def validar_propuesta(datos: object, permitidos: set[str]) -> Propuesta:
    """Valida tipos, catálogo, duración y reglas de seguridad. Nunca lanza: devuelve un rechazo."""
    if not isinstance(datos, dict):
        return rechazo("", "la IA no devolvió un objeto JSON")
    try:
        p = PropuestaIA.model_validate(datos)
    except ValidationError as e:
        return rechazo(str(datos.get("transcripcion", ""))[:300], f"JSON con tipos inválidos ({e.error_count()} errores)")

    texto = p.transcripcion.strip()
    if not p.valido:
        return rechazo(texto, "la IA no reconoció una orden única y clara")
    if not texto:
        return rechazo(texto, "no se entendió ninguna instrucción (silencio)")
    if p.codigo is None:
        return rechazo(texto, "la propuesta no trae código")

    codigo = normalizar_codigo(p.codigo)
    if codigo not in permitidos:
        return rechazo(texto, f"código «{p.codigo}» fuera del catálogo autorizado")

    plano = _plano(texto)
    if codigo != "DETENER" and _NEGACION.search(plano):
        return rechazo(texto, "la instrucción contiene una negación")
    if _MULTIPLE.search(plano):
        return rechazo(texto, "parece contener varias órdenes")

    if codigo in SIN_PULSO:
        return Propuesta(valido=True, transcripcion=texto, codigo=codigo, duracion_ms=0)
    if not (DURACION_MIN_MS <= p.duracion_ms <= DURACION_MAX_MS):
        # Fuera de rango: no se «corrige» en silencio, se rechaza.
        return rechazo(texto, f"duración {p.duracion_ms} ms fuera de {DURACION_MIN_MS}–{DURACION_MAX_MS} ms")
    return Propuesta(valido=True, transcripcion=texto, codigo=codigo, duracion_ms=p.duracion_ms)


# ---------------------------------------------------------------- confirmación por voz («sí» / «no»)
_SI = re.compile(r"^\W*(si|sip|claro|confirmo|confirma|confirmado|dale|hazlo|adelante|ok|okay|de acuerdo|correcto|afirmativo|va|ejecuta)\b", re.IGNORECASE)
_NO = re.compile(r"^\W*(no|nop|cancela|cancelar|cancelado|olvidalo|mejor no|negativo|detente|alto|espera)\b", re.IGNORECASE)


class Confirmacion(BaseModel):
    transcripcion: str
    respuesta: str     # "si" | "no" | "otro"


def clasificar_confirmacion(transcripcion: object) -> Confirmacion:
    """La respuesta se decide aquí con reglas fijas sobre la transcripción, no la decide el modelo."""
    texto = transcripcion.strip()[:300] if isinstance(transcripcion, str) else ""
    plano = _plano(texto)
    if len(plano.split()) > 6:                     # una frase larga es otra orden, no un «sí»/«no»
        return Confirmacion(transcripcion=texto, respuesta="otro")
    if _NO.search(plano):
        return Confirmacion(transcripcion=texto, respuesta="no")
    if _SI.search(plano):
        return Confirmacion(transcripcion=texto, respuesta="si")
    return Confirmacion(transcripcion=texto, respuesta="otro")
