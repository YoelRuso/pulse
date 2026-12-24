# 0016. Código abierto con licencia MIT

- Estado: aceptada
- Fecha: 2026-12-24

## Contexto

Pulse lee carpetas de proyectos y habla con LocalStack. Quien lo instala tiene que fiarse de que no
sale del equipo ni toca nada, y con el código cerrado solo tiene nuestra palabra. Además, desde un
repositorio privado una app no puede buscar sus actualizaciones sin repartir un token a cada usuario.

## Decisión

1. **El repositorio pasa a ser público, con licencia MIT.** Es la más sencilla, y compatible con las
   dependencias.
2. **Se conserva el historial.** Antes de abrirlo se revisó entero en busca de claves: no
   hay ninguna. Los commits antiguos llevan el correo personal del autor, que lo acepta; los nuevos,
   el anónimo de GitHub. Reescribirlo rompería las etiquetas y los enlaces a los PR.
3. **El README es para quien llega de fuera.** El diseño, que estaba ahí, pasa a `docs/design.md`.
4. **El instalador lleva las licencias.** `packages/desktop/scripts/notices.mjs` junta las de las
   dependencias al empaquetar, y van con la de Pulse en la carpeta de recursos de la app.

## Alternativas descartadas

- **Código privado y un repositorio público solo para las descargas.** Permite actualizar, pero no
  mirar qué hace la app. Además, el código de una app de Electron se puede extraer del instalador.
- **Licencias copyleft (GPL, AGPL).** Obligan a abrir los derivados. Para una herramienta de
  desarrollo, pesa más que cualquiera pueda usarla y adaptarla sin dudas.

## Consecuencias

- Todo lo que se sube es público: código, PR, registros de la CI y versiones.
- Los fallos de seguridad se avisan en privado (`SECURITY.md`).
- Se puede pedir la firma gratuita para proyectos de código abierto.
