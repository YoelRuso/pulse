# Contribuir a Pulse

Gracias por querer mejorar Pulse. Es un proyecto pequeño, mantenido por una persona en su tiempo
libre: puede que tarde en responder.

## Antes de empezar

- **Un fallo:** abre una issue con lo que hiciste, lo que esperabas y lo que pasó. Añade tu sistema, la
  versión de Pulse y la de LocalStack. Quita antes los datos privados de capturas y mensajes.
- **Una idea o un cambio grande:** abre una issue y lo hablamos antes de que escribas código.
- **Un fallo de seguridad:** no abras una issue; sigue [SECURITY.md](SECURITY.md).

## Hacer un cambio

1. Prepara el entorno como dice el [README](README.md#desarrollo). La primera vez, instala el
   navegador de las pruebas: `pnpm --filter @pulse/web exec playwright install chromium`.
2. Crea una rama desde `main`, con el tipo delante: `feat/…`, `fix/…`, `docs/…`.
3. Escribe las pruebas junto al código, en el mismo cambio.
4. Comprueba que `pnpm check` pasa: es lo mismo que ejecuta la CI. Las pruebas de integración solo
   corren si hay un LocalStack en marcha, y necesitan la arquitectura de ejemplo (`pnpm infra:up`).
5. Abre el PR contra `main` y cuenta qué cambia y por qué.

Un PR pequeño y con un solo tema se revisa mucho antes.

## Normas del código

- Código e identificadores en inglés; comentarios, documentación, commits y PR en español.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/): `fix(web): …`.
- **Solo local y sin credenciales:** nada que apunte a AWS real, ni claves en código, configuración o
  logs. El resto de reglas y la estructura están en [CLAUDE.md](CLAUDE.md).

Al enviar un cambio aceptas que se publique con la [licencia MIT](LICENSE) del proyecto.
