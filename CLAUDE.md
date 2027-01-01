# Pulse

Tablero visual para ver en tiempo real cómo circulan los mensajes por una arquitectura que
corre en LocalStack. El diseño completo está en [docs/design.md](docs/design.md); las
decisiones técnicas, en [docs/decisions/](docs/decisions/). El repositorio es de código abierto
(ADR 0016): todo lo que se sube, PR incluidos, es público.

## Estructura

Monorepo con pnpm workspaces:

- `packages/shared`: modelo de datos (`GraphNode`, `GraphEdge`, `Hop`, `Execution`) como
  esquemas Zod. Es la fuente de verdad de los tipos: el backend y el front los importan de aquí.
  Se consume como código fuente TypeScript, sin paso de build.
- `packages/server`: backend Node + Fastify. Único componente que habla con LocalStack.
  Escucha solo en `127.0.0.1:4700`.
  - `src/discovery/`: descubrimiento de la topología (ADR 0006). Hay un descubridor por servicio
    (`sns.ts`, `sqs.ts`, `lambda.ts`, `s3.ts`, `eventbridge.ts`, `scheduler.ts`), con un recolector que llama al SDK y un traductor puro.
    `discover.ts` los ejecuta, une los fragmentos y anota los fallos. `tags.ts` lee las etiquetas
    de los recursos y `domains.ts` (regla del dominio, pura) pone `group` y `groupSource` (ADR 0011).
    `clients.ts` es el único
    sitio que crea clientes del AWS SDK. Se sirve en `GET /api/topology`.
  - Conexión con LocalStack elegible en marcha (ADR 0007): `GET/PUT /api/connection`, y
    `POST /api/connection/test` y `GET /api/connection/detect`, que usan `src/localstack/health.ts`.
    `parseLocalEndpoint` (en `config.ts`) es la única puerta para un endpoint. Las peticiones que
    cambian algo exigen un `Origin` local (contra CSRF).
  - `src/live/`: datos en vivo (ADR 0008). `queueStats.ts` lee los contadores de las colas y
    `hub.ts` es el vigilante: solo pregunta a LocalStack mientras alguien escucha y reparte lo
    que cambia. Se sirve como SSE en `GET /api/events` (eventos `LiveEvent` de `shared`).
  - `src/trace/`: recorrido en vivo (ADR 0010). `peek.ts` lee los mensajes de las colas sin
    consumirlos (endpoint `/_aws/sqs/messages` de LocalStack), `envelope.ts` desenvuelve los sobres
    de SNS, S3, EventBridge y destinos de Lambda, y `tracer.ts` (puro) los convierte en saltos
    agrupados por correlación. `lambdaLogs.ts` lee los logs de las Lambdas en CloudWatch Logs
    (`LogCursor`, `LambdaLogReader`) y `Tracer.ingestInvocations` los une al recorrido;
    `flowHops.ts` (puro) decide qué saltos son el mismo. El
    vigilante los envía como eventos `trace`. `queueMessages.ts` prepara lo que hay en una cola
    para su detalle, que se sirve en `GET /api/queues/messages?id=` (solo colas descubiertas).
  - `src/spies/`: colas espía opcionales (ADR 0010). `naming.ts` define los nombres, la etiqueta
    y la política. `manager.ts` es `SpyManager`, con puertos `SpyPorts`: crea, lee y barre las
    espías. Se sirve en `GET/PUT /api/spies`.
  - `src/project/`: `pulse.config.json` (ADR 0013). `state.ts` tiene `ProjectState`, que quien
    arranca el backend cambia con `set` (nunca por HTTP), y `loadProject`; `apply.ts` (puro)
    aplica `include` y `groups` a lo descubierto; `health.ts` pregunta por la salud de los servicios propios (`extraNodes`), que el vigilante
    envía como eventos `services`; `folder.ts` lo lee de `PULSE_PROJECT` para
    `pnpm dev`. Se sirve en `GET /api/project`. El esquema está en `shared` (`projectConfig.ts`) y
    `pnpm --filter @pulse/shared schema` regenera `docs/pulse.config.schema.json`.
  - `src/actions/`: acciones a petición del usuario (ADR 0009). `run.ts` busca el destino en
    LocalStack y, solo si existe, publica en SNS, envía a SQS, invoca una Lambda, pone un evento
    en EventBridge o sube un objeto a S3. Se sirve en `POST /api/actions/run`.
- `packages/web`: front React + Vite + Tailwind + React Flow. Llama al backend por `/api`
  (proxy de Vite). Organizado por funcionalidad (ver ADR 0003):
  - `src/store/`: almacén Zustand con la traza de saltos (`flow.ts`) y los cálculos puros sobre
    ella (`trace.ts`). El lienzo solo lee de aquí.
  - `src/features/canvas/`: lienzo, nodo de recurso, conexión animada y disposición con ELK.
    `serviceGroups.ts` (puro) reparte la vista «Por servicio» en cajas y subcajas, y
    `collapse.ts` (puro) pliega cajas en tarjetas y junta sus conexiones (`FoldedNode.tsx`, ADR 0015).
    La vista «Por eventos» no usa ELK: `eventMap.ts` (puro) reparte entre el bus y las zonas,
    `eventLayout.ts` (puro) da las posiciones y las flechas, y `BusNode.tsx` pinta el bus
    (ADR 0019). Desplegado, `busLayout.ts` (puro) coloca sus líneas, colas y flechas, y `BusFrame.tsx` lo pinta.
    `focusPath.ts` (puro) es el camino que se ilumina al elegir un recurso y `eventLabels.ts` (puro), los nombres
    de los eventos en las flechas (`seenEvents` en `store/flow.ts`).
  - `src/features/playback/`: el reproductor puro (`player.ts`) y sus tiempos (`timing.ts`), que
    comparten la simulación y el recorrido en vivo.
  - `src/features/simulation/`: fuente de datos «simulación». Contiene los escenarios
    (`fixtures/*.json`), el hook del reproductor con temporizadores
    (`usePlayer.ts`) y `SimulationView.tsx`, que monta la mesa de trabajo con un fixture. Una
    regla de ESLint impide importarla desde el resto del front: el lienzo y la mesa de trabajo no
    saben de dónde viene el grafo.
  - `src/features/live/`: fuente de datos «en vivo». `topologyClient.ts` pide `/api/topology`
    y valida la respuesta; `topologyState.ts` es el reducer puro y `useTopology.ts` el hook.
    `LiveView.tsx` monta la mesa de trabajo sin escenarios y con el panel Conexión
    (`ConnectionPanel.tsx`). `useConnection.ts` sincroniza la conexión guardada con el backend
    antes de descubrir. El modo activo (`dataSource`) y la conexión elegida (`savedConnection`) se
    guardan en `store/workbench.ts`, y `App.tsx` elige la vista. Cada fuente pone sus vistas del
    panel izquierdo con `sourceViews`. `useLiveEvents.ts` abre el canal de `/api/events` con
    `liveChannel.ts` (lo reabre si se corta o se queda mudo, con el latido de `shared`) y
    `liveEvents.ts` valida cada mensaje; los contadores entran con `setLiveStats`. La cabecera sale
    de `headerStatus.ts`.
    `useLivePlayback.ts` guarda las ejecuciones que llegan (`trace`, ADR 0010) y las anima con
    `setLiveTrace`; `ExecutionList.tsx` es la vista «Ejecuciones» del panel izquierdo (lógica pura
    en `executions.ts`) y lleva el interruptor «Colas espía», que usa `useSpies.ts` y
    `spiesClient.ts`. `ResourceActions.tsx` es el formulario de acciones de cada recurso (lógica pura en
    `actionForm.ts`), que `LiveView` pone al pie del detalle con `nodeActions`, junto a
    `NodeMessages.tsx`: los mensajes de una cola (`useQueueMessages.ts`) o los últimos que han
    llegado a un tópico, bus o Lambda (`recentMessages.ts`, puro).
    `SavedScenarioList.tsx` es la vista «Escenarios» en vivo (ADR 0020): `scenarioRun.ts` (puro) lanza
    los pasos uno a uno por `/api/actions/run` y `useScenarioRun.ts` lleva la ejecución en curso. El esquema,
    los destinos y las plantillas están en `shared` (`savedScenario.ts`). Los del usuario los lee y guarda
    `useOwnScenarios.ts` (solo escritorio) con los cambios de `ownScenarios.ts` (puro); se crean en
    `SaveToScenario.tsx` y se editan en `ScenarioEditor.tsx`.
  - `src/features/workbench/`: mesa de trabajo. Contiene la barra de actividad, el panel
    izquierdo y el panel del proyecto (Detalle, Archivos, Logs). Los paneles se pliegan y se
    redimensionan con `react-resizable-panels` v4. Los atajos son Ctrl+B y Ctrl+Alt+B.
  - `src/features/resources/`: lista de recursos con buscador.
  - `src/features/files/`: pestaña Archivos. Contiene el árbol ARIA (`treeKeys.ts` es la lógica
    pura del teclado), el visor de solo lectura y el resaltado con Shiki (`highlight.ts`, cargado
    bajo demanda).
  - `src/features/projects/`: pantalla de inicio de la app de escritorio (`ProjectsHome.tsx`):
    proyectos recientes, «Abrir carpeta…» y la simulación. Se vuelve a ella con el botón Proyectos
    de la barra de actividad (`homeOpen` en `store/workbench.ts`). `ConfigWizard.tsx` es el
    asistente de configuración (lógica pura en `wizardModel.ts`, `wizardOpen` en el almacén).
  - `src/features/about/`: «Acerca de Pulse» y las actualizaciones, solo en escritorio (ADR 0017).
    `updatesStore.ts` copia el estado que cuenta el proceso principal, `aboutText.ts` (puro) lo dice
    con palabras y `AboutDialog.tsx` lo pinta (`aboutOpen` en el almacén).
  - `src/store/project.ts`: el proyecto abierto y las pestañas centrales, que se gestionan en
    `CenterTabs.tsx`.
  - `src/store/workbench.ts`: estado de la interfaz, guardado en localStorage. Es independiente de
    la traza.
  - `src/platform.ts`: `isDesktop()` mira si existe `window.pulse`, que expone el preload.
  - `src/app/`: piezas de la página (cabecera).
  - `e2e/`: pruebas de extremo a extremo con Playwright (`*.e2e.ts`).
- `packages/desktop`: app de escritorio con Electron (ADR 0004). El proceso principal
  (`src/main/`) arranca el backend dentro, en `127.0.0.1` y en un puerto que se recuerda entre arranques
  (`port.ts`, ADR 0021: las preferencias de la ventana van por origen), y abre la ventana. El preload (`src/preload/`) solo expone `window.pulse`. La política de navegación está
  en `security.ts`. Los E2E (`e2e/`) lanzan la app compilada.
  - `src/main/project/`: lectura del proyecto observado por IPC (ADR 0005). Contiene `access.ts`
    (todo queda dentro de la carpeta elegida), `secrets.ts` (oculta los valores de `.env`),
    `recent.ts` (los proyectos recientes, en la carpeta de datos de la app; la ventana solo ve un
    id opaco, el nombre y la carpeta que lo contiene) e `ipc.ts` (los canales). `config.ts` lee el `pulse.config.json` con `ProjectAccess` y se lo pasa al
    backend al abrir el proyecto y con `project:reload` (ADR 0013).
    `analyze/` propone un `pulse.config.json` (canal `project:analyze`): `collect.ts` recorre la
    carpeta con `ProjectAccess` (solo configuración y documentación, sin dependencias ni secretos),
    `detect.ts` (puro) saca servicios, puertos, salud, conexiones y endpoint, cada uno con su
    fichero y línea, y `docPorts.ts` (puro) busca en los `.md` el puerto que falte. `stored.ts` guarda en la carpeta de datos la configuración del asistente (el
    `pulse.config.json` del proyecto siempre manda) y la exporta a la raíz (ADR 0014). `scenarios.ts` guarda
    los escenarios del usuario, también en la carpeta de datos (ADR 0020).
  - `src/main/ipcGuard.ts`: `guardedHandle` registra todos los canales IPC y comprueba el remitente.
  - `src/main/updates/`: actualizaciones desde las Releases de GitHub (ADR 0017). `service.ts` es
    `UpdateService`, los pasos sin Electron; `updater.ts` lo une a `electron-updater`
    e `installDeb.ts` instala el `.deb`; `notes.ts` (puro)
    pasa las notas de HTML a texto; `prefs.ts` guarda si se busca al abrir y el último
    intento, e `ipc.ts`, los canales.
- `packages/site`: la web, para GitHub Pages en `pulse.joelmorera.dev` (español) y `/en/` (inglés). Vite, sin
  framework. `src/content/` son los textos (los dos idiomas cumplen el mismo tipo) y `src/page.ts`, la
  plantilla: el HTML sale completo al compilar, sin JavaScript. `src/scene/script.ts` es el guion (puro:
  qué se ve en cada punto del scroll), `world.ts` la arquitectura, `stage.ts` lo pinta en SVG y
  `src/scroll.ts` (puro) pasa del scroll al guion. Con menos movimiento, cada parada es una imagen fija.
  `src/release.ts` (puro) saca de la última Release la descarga de cada botón y `site.yml` la publica
  (ADR 0018). Si cambia la portada, `pnpm --filter @pulse/site og` regenera la imagen para compartir.
- `infra/localstack`: arquitectura de ejemplo (EventBridge → SNS → SQS con DLQ → Lambda, más un
  bucket S3 y una programación de Scheduler) que se crea al arrancar LocalStack. Es lo que Pulse observa durante el desarrollo.

## Entorno de desarrollo

LocalStack corre en Docker (`docker-compose.yml`, versión fijada); Pulse corre en local con
`pnpm dev` para tener recarga en caliente (ver ADR 0002). LocalStack necesita
`LOCALSTACK_AUTH_TOKEN` en `.env`: nunca se lee, se escribe ni se muestra ese valor.

## Comandos

| Comando                                          | Qué hace                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| `pnpm infra:up`                                  | Levanta LocalStack y crea la arquitectura de ejemplo                   |
| `pnpm infra:down` / `infra:reset` / `infra:logs` | Parar, recrear desde cero, ver logs                                    |
| `pnpm demo:order`                                | Publica un pedido de prueba (`pnpm demo:order fail` → acaba en la DLQ) |
| `pnpm dev`                                       | Arranca backend (4700) y front (5173) en paralelo                      |
| `pnpm check`                                     | Formato, lint, tipos, pruebas, build y E2E: lo mismo que la CI         |
| `pnpm test`                                      | Pruebas de todos los paquetes (Vitest)                                 |
| `pnpm dev:desktop`                               | App de escritorio contra el Vite del front (recarga en caliente)       |
| `pnpm dev:site`                                  | La web, en `http://localhost:5174/`                                    |
| `pnpm desktop:dist`                              | Instalador del sistema actual en `packages/desktop/release/`           |
| `pnpm test:e2e`                                  | E2E del front (Chromium) y del escritorio (Electron), con Playwright   |
| `pnpm typecheck`                                 | Comprobación de tipos de todos los paquetes                            |
| `pnpm format`                                    | Formatea todo con Prettier                                             |

Antes de dar una tarea por terminada, `pnpm check` tiene que pasar.

## Reglas del proyecto (no negociables)

1. **Solo local.** El backend solo habla con LocalStack local; `loadConfig` rechaza cualquier
   endpoint que no sea local. Nunca código que apunte a AWS real. La única conexión a internet es la
   de las actualizaciones, en el proceso principal de Electron (ADR 0017).
2. **El navegador no habla con LocalStack.** Todo pasa por el backend.
3. **Sin credenciales en el código**, en configuración versionada ni en logs. Se leen del
   entorno (`.env`, que no se sube; plantilla en `.env.example`). La única excepción es el par
   ficticio `test`/`test` que LocalStack acepta, y solo cuando el endpoint es local (ADR 0006).
4. **No invasivo.** Leer no cambia nada del proyecto observado. Lo que cree recursos en
   LocalStack (colas espía, ADR 0010) es opcional, va etiquetado y se borra al apagarlo, al
   cambiar de conexión y al salir. Las acciones (enviar, invocar, subir)
   solo ocurren cuando el usuario las pide, y solo sobre recursos que existen (ADR 0009). La
   única escritura en el disco del proyecto es exportar su `pulse.config.json`: a petición, solo ese
   fichero en la raíz y preguntando antes de sustituirlo (ADR 0014).
5. **Escritorio cerrado por defecto.** La ventana no tiene Node (`contextIsolation`, `sandbox`).
   Cada capacidad nueva entra como un canal IPC explícito (`ipcMain.handle`). El canal comprueba
   que el remitente es del origen de la app y valida los datos con Zod. No se navega fuera del
   origen de la app (ADR 0004). El disco del proyecto observado solo se lee y solo dentro de la
   carpeta elegida, y los valores de `.env` nunca llegan a la ventana (ADR 0005).
6. **Idioma:** código e identificadores en inglés; comentarios, documentación, mensajes de
   commit y PRs en español.

## Convenciones

- TypeScript estricto (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- Imports relativos con extensión `.js` (ESM).
- Validar con Zod todo lo que entra por la red o desde ficheros.
- Las pruebas van junto al código (`*.test.ts`) y se escriben en la misma tarea, no después.
- Commits en formato Conventional Commits, en español: `feat(web): lienzo con React Flow`.
- Una rama y un PR por tarea pequeña.

## Ramas (ADR 0012)

- **Una sola rama larga: `main`**, protegida: solo entra lo que pasa el check `check` de la CI.
- Cada tarea va en una **rama corta desde `main`**, nombrada por tipo, en inglés y en kebab-case:
  `feat/react-flow-canvas`, `fix/live-channel`, `chore/…`, `docs/…`.
- Su **PR va contra `main` con la fusión automática activada** (`gh pr merge --auto --squash`): se
  fusiona solo cuando pasa la CI. Claude puede abrirlo así sin preguntar en cada tarea.
- **Commits directos a `main` solo para lo mínimo:** una errata o documentación que no toca código.
- **La CI corre en los PR**, no al entrar en `main` (se puede lanzar a mano desde Actions). Para
  no repetirla, el PR de una versión se abre cuando lo anterior ya está en `main`, sin apilarlo.
- Un arreglo urgente es una tarea más: rama corta, PR y versión de parche.

## Versiones

1. PR `chore(release): X.Y.Z`: sube la versión de los `package.json` y pone fecha a la sección del
   CHANGELOG (lo de «Sin publicar» pasa a `[X.Y.Z]`).
2. Cuando está en `main`: `git tag vX.Y.Z` sobre ese commit y `git push origin vX.Y.Z`.
3. El workflow `release.yml` comprueba la etiqueta, compila el instalador de Windows y el
   `.deb` de Linux y, si salen los dos, crea la Release de GitHub con las notas del CHANGELOG y los
   `latest*.yml` que leen las apps instaladas para actualizarse (ADR 0017). Al terminar, `site.yml`
   republica la web con las descargas nuevas.

## Flujo de trabajo

1. Tarea con diseño → plan primero, y no se toca código hasta que el usuario lo aprueba.
2. Rama corta desde `main` → implementación con pruebas → `pnpm check`.
3. Cambios visuales → comprobarlos en el navegador con `pnpm dev`.
4. Revisión con `/code-review` (y `/security-review` si toca el backend o LocalStack).
5. PR con fusión automática → la CI lo fusiona. El usuario puede revisarlo antes o después.
6. Si sale una decisión importante, se documenta como ADR en `docs/decisions/`.

## Subagentes

En `.claude/agents/` hay subagentes con Sonnet 5.5 para el trabajo acotado, que así no gasta el
contexto principal:

- `explorer`: busca y resume. Solo lee.
- `implementer`: escribe una pieza con una especificación cerrada.
- `test-writer`: solo escribe `*.test.ts`.
- `checker`: ejecuta `pnpm check` y resume lo que falla.
- `docs`: escribe el ADR, el CHANGELOG y las notas de `CLAUDE.md`.

El diseño, las piezas delicadas, la revisión de cada diff, los commits y los PR se quedan en la
sesión principal. Dos subagentes nunca tocan los mismos ficheros.

## Skills útiles

- `react-flow`: siempre que se toque el lienzo (nodos, conexiones, rendimiento).
- `frontend-design`, `design:design-critique`, `design:accessibility-review`: interfaz.
- `dataviz`: contadores, sparklines y métricas.
- `archify`: diagramas de arquitectura para la documentación.
- **Context7** (plugin): consultar la documentación de la versión instalada antes de usar la API
  de una librería. Si no responde, leer las declaraciones de tipos en `node_modules`.
- **Modern Web Guidance** (plugin): prácticas actuales de la plataforma web (CSS, accesibilidad,
  rendimiento) al escribir front.

## Notas técnicas

- TypeScript fijado en 6.0: typescript-eslint aún no soporta TypeScript 7.
- `@xyflow/react` 13: el tema se fuerza con `forceColorMode` (ya no existe `colorMode`) y
  `onNodesChange` recibe un conjunto de cambios con `applyTo(nodes)`.
- La primera vez, `pnpm --filter @pulse/web exec playwright install chromium` para las E2E.
- Electron 45: el binario se descarga en el script de instalación (`allowBuilds` en
  `pnpm-workspace.yaml`). Si falta `electron.exe`, ejecutar `node install.js` en el paquete
  `electron` de `node_modules/.pnpm`. Las E2E del escritorio necesitan antes `pnpm build`.
- El hook `.claude/hooks/format.mjs` formatea con Prettier cada fichero que Claude escribe.
