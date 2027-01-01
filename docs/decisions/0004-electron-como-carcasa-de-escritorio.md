# 0004. Electron como carcasa de escritorio

- Estado: aceptada
- Fecha: 2026-12-05

## Contexto

Pulse se va a usar sobre todo en local, junto al proyecto observado. Hace falta una app de escritorio:
barra de herramientas a la izquierda, lienzo en el centro y, a la derecha, el proyecto (detalle,
archivos de solo lectura y logs). Para leer archivos y logs hace falta acceso al sistema, y eso un
navegador no lo da. La versión web, solo con la simulación, se mantiene como demo del portfolio.

## Decisión

- **Electron** (`packages/desktop`). Es la opción madura para reutilizar tal cual el front de React
  y el backend de Node.
- **El backend corre dentro del proceso principal.** Se importa `buildApp` de `@pulse/server` y
  escucha en `127.0.0.1` con un **puerto aleatorio**, así no choca con un `pnpm dev`
  abierto (desde el ADR 0021 se recuerda entre arranques). Empaquetada, Fastify sirve también el front compilado y la ventana carga
  `http://127.0.0.1:<puerto>/`: `/api` es del mismo origen y no hacen falta CORS ni `file://`.
  En desarrollo, el backend escucha en el 4700 y la ventana carga el Vite del front
  (`pnpm dev:desktop`), con recarga en caliente.
- **Herramientas mínimas:** tsup empaqueta el proceso principal y el preload en CommonJS, con
  todas las dependencias dentro (el instalador no necesita `node_modules`). electron-builder genera
  el instalador NSIS de Windows, por ahora sin firmar.
- **Seguridad**, según la guía oficial de Electron:
  - `contextIsolation`, `sandbox` y sin `nodeIntegration`. El preload expone por `contextBridge`
    solo `window.pulse = { isDesktop, platform }`. Cada capacidad nueva se añade de forma explícita.
  - No se puede navegar fuera del origen de la app, `window.open` se deniega, los enlaces `https`
    se abren en el navegador del sistema y no se pueden incrustar `<webview>`.
  - Los permisos se deniegan todos, salvo escribir en el portapapeles.
  - El backend envía Content Security Policy y `nosniff`, y **rechaza cualquier `Host`** que no
    sea `localhost`, `127.0.0.1` o `[::1]`. Esto protege contra el DNS rebinding desde páginas web,
    también en modo web.
  - Solo puede haber una instancia. Los fusibles que la app no usa están apagados (`RunAsNode`,
    `NODE_OPTIONS`, `--inspect`), y se exige cargar la app desde un asar íntegro.
  - En desarrollo se carga `.env` si existe. La app empaquetada solo usa el entorno del sistema.
    `loadConfig` sigue rechazando endpoints que no sean locales.
- La política de navegación vive en funciones puras (`src/main/security.ts`) con pruebas. Un E2E
  con Playwright (`_electron`) arranca la app compilada, ejecuta el fallo controlado y comprueba que
  la ventana no sale del origen.

## Consecuencias

- El instalador pesa unos 120 MB, porque Electron incluye Chromium.
- Como los fusibles cierran `--inspect`, el E2E prueba la app sin empaquetar (`electron .`), no el
  instalador.
- Abrir proyectos, leer archivos y logs llegarán por IPC con canales explícitos, limitados a la
  carpeta que elija el usuario.
- **Linux** (añadido el 2026-12-24): electron-builder genera también un paquete `.deb` para Debian,
  Ubuntu y Mint. No necesita cambios en la app y usa la barra de título del sistema. El AppImage
  queda fuera por ahora.
- macOS, la firma del código y las actualizaciones automáticas quedan fuera por ahora.
