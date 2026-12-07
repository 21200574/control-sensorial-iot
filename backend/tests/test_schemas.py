"""Pruebas con JSON sintético: ninguna respuesta inválida debe producir un comando."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from schemas import validar_propuesta, catalogo_permitido
from providers import ReglasProveedor, construir_instruccion, _json, ErrorProveedor
import pytest

CAT = catalogo_permitido(["AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA", "SUBIR_BRAZO", "BAJAR_BRAZO",
                          "ABRIR_PALA", "CERRAR_PALA", "LUZ_ENCENDER", "LUZ_APAGAR", "SILENCIO_ACTIVAR",
                          "SILENCIO_DESACTIVAR", "DETENER", "DEMO"])
ok = lambda **k: {"valido": True, "transcripcion": "avanza un poco", "codigo": "AVANZAR", "duracion_ms": 500, **k}


def test_propuesta_valida():
    p = validar_propuesta(ok(), CAT)
    assert p.valido and p.codigo == "AVANZAR" and p.duracion_ms == 500


def test_demo_nunca_se_permite():
    assert "DEMO" not in CAT
    assert not validar_propuesta(ok(codigo="DEMO"), CAT).valido


@pytest.mark.parametrize("cambio", [
    {"codigo": "VOLAR"}, {"codigo": "SUBIR_PALA"}, {"codigo": "DROP TABLE comandos"}, {"codigo": "/movimiento"},
    {"duracion_ms": -100}, {"duracion_ms": 5000}, {"duracion_ms": 499}, {"duracion_ms": "500"}, {"duracion_ms": 700.5},
    {"valido": "true"}, {"valido": 1}, {"codigo": 3}, {"transcripcion": None}, {"valido": False},
    {"codigo": None}, {"transcripcion": ""}, {"transcripcion": "no avances"},
    {"transcripcion": "avanza y luego gira a la izquierda"}, {"transcripcion": "x" * 400},
])
def test_rechazos_no_generan_comando(cambio):
    p = validar_propuesta(ok(**cambio), CAT)
    assert not p.valido and p.codigo is None


def test_no_objeto_y_campos_faltantes():
    for datos in (None, [], "AVANZAR", 5, {"codigo": "AVANZAR"}):
        assert not validar_propuesta(datos, CAT).valido


def test_detener_y_luz_sin_pulso_y_negacion_permitida_en_detener():
    p = validar_propuesta(ok(codigo="DETENER", transcripcion="detente, no te muevas", duracion_ms=0), CAT)
    assert p.valido and p.codigo == "DETENER" and p.duracion_ms == 0
    assert validar_propuesta(ok(codigo="LUZ_ENCENDER", transcripcion="enciende la luz", duracion_ms=0), CAT).duracion_ms == 0


def test_codigo_se_normaliza():
    assert validar_propuesta(ok(codigo="girar izquierda", transcripcion="gira a la izquierda"), CAT).codigo == "GIRAR_IZQUIERDA"


def test_campos_extra_se_ignoran():
    p = validar_propuesta(ok(sql="DELETE FROM x", ruta="/admin"), CAT)
    assert p.valido and not hasattr(p, "sql")


def test_json_del_modelo():
    assert _json('```json\n{"valido": false, "transcripcion": "", "codigo": null, "duracion_ms": 0}\n```')["valido"] is False
    with pytest.raises(ErrorProveedor):
        _json("no es json")
    with pytest.raises(ErrorProveedor):
        _json("[1, 2]")


def test_instruccion_lista_solo_el_catalogo():
    t = construir_instruccion(CAT)
    assert "AVANZAR" in t and "DEMO" not in t


@pytest.mark.parametrize("frase,codigo", [
    ("Avanza un poco", "AVANZAR"), ("Muévete hacia atrás", "RETROCEDER"), ("Gira el brazo a la izquierda", "GIRAR_IZQUIERDA"),
    ("Gira el brazo a la derecha", "GIRAR_DERECHA"), ("Gira a la izquierda", "CERRAR_PALA"), ("Gira a la derecha", "ABRIR_PALA"),
    ("Mueve el carrito a la izquierda", "CERRAR_PALA"), ("Gira la cabina a la derecha", "ABRIR_PALA"),
    ("Levanta el brazo", "SUBIR_BRAZO"), ("Baja el brazo", "BAJAR_BRAZO"), ("Detente", "DETENER"), ("Enciende la luz", "LUZ_ENCENDER"),
])
def test_reglas_frases_ejemplo(frase, codigo):
    p = validar_propuesta(ReglasProveedor().interpretar(None, None, frase, CAT), CAT)
    assert p.valido and p.codigo == codigo


@pytest.mark.parametrize("frase", ["hola, ¿cómo estás?", "avanza y gira a la izquierda", "no avances", "", "eh..."])
def test_reglas_rechazos(frase):
    assert not validar_propuesta(ReglasProveedor().interpretar(None, None, frase, CAT), CAT).valido


from schemas import clasificar_confirmacion


@pytest.mark.parametrize("frase,esperado", [
    ("Sí", "si"), ("sí, hazlo", "si"), ("dale", "si"), ("Confirmo.", "si"), ("ok", "si"),
    ("No", "no"), ("cancela", "no"), ("mejor no", "no"), ("olvídalo", "no"), ("detente", "no"),
    ("gira a la izquierda", "otro"), ("", "otro"), ("eh...", "otro"), (None, "otro"),
    ("sí pero primero quiero que gires la cabina a la derecha despacio", "otro"),
])
def test_confirmacion_por_voz(frase, esperado):
    assert clasificar_confirmacion(frase).respuesta == esperado
