# Pulse

**Mira cómo circulan los mensajes por tu arquitectura de LocalStack, en directo.**

Pulse se conecta al LocalStack de tu equipo, descubre los tópicos, colas, Lambdas y buckets que
tienes, dibuja cómo están conectados y anima cada mensaje que pasa. Lanzas una petición y ves por
dónde va, dónde se queda y dónde falla.

![Pulse con un pedido que recorre la arquitectura](docs/images/canvas.png)

> **In English:** Pulse is a local-only desktop app that discovers your LocalStack resources, draws
> how they are connected and animates every message in real time. The interface and the docs are in
> Spanish.

## Qué hace

- **Descubre solo** SNS, SQS (con sus DLQ), Lambda, S3, EventBridge y Scheduler, y cómo se conectan.
- **Sigue cada mensaje** por identificador de correlación, sin consumirlo de las colas, y lee los logs
  de las Lambdas.
- **Lanza acciones** desde el detalle de un recurso: publicar, enviar, invocar o subir un objeto.
- **Enseña tus servicios** junto a los recursos y dice si responden. Un asistente los busca en la
  carpeta del proyecto.
- **Funciona sin LocalStack** en modo simulación, con escenarios de ejemplo.

![Vista por servicio, con las cajas plegadas](docs/images/services.png)

## Instalar

Descarga la última versión desde [la web](https://yoelruso.github.io/pulse/#download) o desde
[Releases](https://github.com/YoelRuso/pulse/releases/latest):

- **Windows:** el instalador `.exe`. Todavía no está firmado, así que Windows avisará de que el editor
  es desconocido.
- **Debian, Ubuntu y Linux Mint:** el paquete `.deb`.

  ```bash
  sudo apt install ./Pulse-*-amd64.deb
  ```

Desde la 0.10.0, las versiones nuevas se instalan desde la propia app, en «Acerca de Pulse».

Para el modo En vivo necesitas [LocalStack](https://docs.localstack.cloud/) en marcha. Pulse lo busca
en `http://localhost:4566`; si está en otro puerto, se cambia en el panel Conexión.

## Qué toca de tu equipo

- **Solo local.** Habla con LocalStack y con servicios de tu equipo; rechaza cualquier otra dirección.
  Nunca se conecta a AWS real.
- **Una sola conexión a internet.** Al abrir pregunta a GitHub cuál es la última versión, sin enviar
  nada tuyo. Se apaga en «Acerca de Pulse», y nada se descarga ni se instala sin que lo pidas.
- **No cambia tu proyecto.** Lee la carpeta que tú elijas y solo escribe un `pulse.config.json` si lo
  exportas. Los valores de los `.env` se ocultan.
- **Las colas espía son opcionales.** Es lo único que crea en LocalStack sin que lances una acción, y
  las borra al apagarlas y al salir.

## Configurar un proyecto

Pulse funciona sin configurar nada. Para añadir tus servicios, fijar dominios o filtrar recursos, abre
el proyecto y pulsa «Configurar…», o escribe un `pulse.config.json` en su raíz. Los campos están en
[docs/design.md](docs/design.md#5-configuración-por-proyecto-opcional).

## Desarrollo

Hace falta Node 24, pnpm y Docker.

```bash
pnpm install
cp .env.example .env   # y pon en él tu LOCALSTACK_AUTH_TOKEN
pnpm infra:up          # LocalStack con una arquitectura de ejemplo
pnpm dev               # http://localhost:5173
pnpm demo:order        # publica un pedido y míralo pasar
```

El token sale de tu cuenta en [app.localstack.cloud](https://app.localstack.cloud); el `.env` no se sube.

- [CONTRIBUTING.md](CONTRIBUTING.md): cómo proponer cambios.
- [docs/design.md](docs/design.md): el diseño. [docs/decisions/](docs/decisions/): las decisiones.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- [SECURITY.md](SECURITY.md): cómo avisar de un fallo de seguridad.

## Licencia

[MIT](LICENSE). Pulse es un proyecto independiente, sin relación con LocalStack ni con Amazon Web
Services; sus nombres son marcas de sus dueños.
