# 0005. Lectura de archivos del proyecto por IPC

- Estado: aceptada
- Fecha: 2026-12-05

## Contexto

En la app de escritorio, el panel del proyecto tiene que enseñar los archivos del proyecto
observado, por ejemplo UrbanMove, para poder leer el código de una Lambda mientras se ve el flujo.
Es la primera vez que la ventana llega al disco. Si la ventana se viera comprometida (un XSS, una
dependencia maliciosa), ese acceso no podría servir para leer otra cosa que el proyecto elegido,
ni para escribir.

## Decisión

- **Canales IPC, no el backend HTTP.** Cualquier proceso del equipo puede llamar al puerto local
  del backend, pero los canales IPC solo los usa la ventana de la app. Hay cuatro, todos con
  `ipcMain.handle` en `desktop/src/main/project/ipc.ts`: `project:open`, `project:current`,
  `project:list` y `project:read`. El preload expone una función por canal y nunca `ipcRenderer`.
- **Guardas en cada canal:**
  1. el remitente tiene que ser del origen de la app (`event.senderFrame.url`);
  2. la ruta se valida con Zod (`RelativePath` en `@pulse/shared`): relativa, con `/`, sin `..`,
     sin `\`, sin `:` (unidades y flujos alternativos de Windows como `.env::$DATA`) y sin `\0`;
  3. se resuelve con `realpath` y tiene que seguir dentro de `realpath(raíz)`. Un enlace simbólico
     o una unión de Windows que apunte fuera queda bloqueado;
  4. solo se lee: no hay ningún canal de escritura.
- **La carpeta la elige el usuario** en el diálogo nativo. La ventana no puede proponer una ruta
  absoluta, y la ruta absoluta no se le envía nunca: solo recibe el nombre de la carpeta.
- **Límites:**
  - textos de hasta 1 MB;
  - un archivo con un byte nulo en sus primeros 8 KB se trata como binario y no se muestra;
  - como mucho 2000 entradas por carpeta;
  - `.git` no se muestra.
- **Secretos:**
  - los archivos `.env*` (excepto `.example`, `.sample` y `.template`) se leen y se les ocultan los
    valores en el proceso principal, antes de responder: los nombres y los comentarios se ven, y
    cualquier línea dudosa se oculta entera. Se mira el nombre pedido y el nombre real, así que un
    enlace `notas.txt → .env` también se oculta;
  - las claves y certificados privados (`*.pem`, `*.key`, `id_rsa*`…) no se leen.
- **La ventana también valida** con Zod lo que recibe por IPC.
- **Los proyectos recientes se recuerdan** en `userData/recent-projects.json` (antes solo el
  último, en `project.json`, que se migra). Al arrancar no se abre ninguno: la ventana enseña la
  pantalla de proyectos. Cada reciente le llega con un id opaco (un hash de la ruta), su nombre y
  el de la carpeta que lo contiene; para abrirlo devuelve el id, nunca una ruta.
- **Para las E2E**, `PULSE_E2E_PROJECT` fija un proyecto sin pasar por el diálogo. Solo se lee si
  la app no está empaquetada.
- **Resaltado con Shiki,** con el motor de expresiones regulares de JavaScript, sin WASM, así la CSP
  no necesita `wasm-unsafe-eval`. Se generan tokens que pinta React, sin `innerHTML`.

## Consecuencias

- Cada capacidad nueva que necesite el sistema (por ejemplo, los logs de Docker) seguirá el mismo
  patrón: un canal concreto, comprobación del remitente y datos validados con Zod.
- El ocultado de `.env` es una protección para compartir pantalla y para demos, no un control de
  acceso: el usuario puede abrir el archivo con cualquier editor.
- No se vigilan los cambios en disco: hay un botón Recargar.
