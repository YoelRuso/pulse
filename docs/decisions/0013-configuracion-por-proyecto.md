# 0013. Configuración por proyecto con `pulse.config.json`

- Estado: aceptada
- Fecha: 2026-12-09

## Contexto

Lo descubierto en LocalStack no siempre basta. Con UrbanMove, el identificador de correlación no
tiene uno de los nombres que Pulse busca (`correlationId`, `traceId`…). Algunos recursos ya no
interesan, y el dominio deducido a veces no coincide con el que tiene el equipo en la cabeza. El
diseño (`docs/design.md`) ya proponía un fichero en la raíz del proyecto observado (sección 5).

Ese fichero viene del proyecto, no de Pulse. Hay que tratarlo como una entrada no fiable: no puede
servir para que Pulse mire AWS real, ni para que la ventana llegue al disco por un camino nuevo.

## Decisión

1. **Un fichero JSON en la raíz: `pulse.config.json`.** En esta primera versión tiene estos campos,
   todos opcionales:
   - `name`: el nombre que sale en la cabecera.
   - `endpoint` y `region`: la conexión del proyecto.
   - `include`: patrones con el comodín `*`. Solo se enseñan los recursos cuyo nombre o ARN encaja,
     y las conexiones que quedan entre ellos.
   - `groups`: el dominio fijado a mano, con `groupSource: 'config'`. Gana a la etiqueta y a lo
     deducido (ADR 0011). Si un recurso encaja con varios dominios, se queda con el primero.
   - `correlationIdPath`: dónde está el identificador, como `$.metadata.traceId`. Se aplica al
     contenido ya desenvuelto (sin los sobres de SNS o EventBridge) y en los logs de las Lambdas.
     Se busca antes que los nombres habituales. Si no está, se usan los habituales.
2. **Esquema estricto en `shared`** (`ProjectConfig`, con Zod).
   - Un campo que no conoce es un error. Así no se ignora en silencio un `extraNodes` que aún no
     existe ni una errata.
   - De él sale `docs/pulse.config.schema.json` (`pnpm --filter @pulse/shared schema`). Si el
     fichero lo enlaza en `$schema`, el editor lo completa y avisa de los errores. Una prueba
     comprueba que el esquema versionado está al día.
   - El fichero no puede pasar de 64 KiB.
3. **El backend no busca el fichero: se lo dan.**
   - En la app de escritorio lo lee el proceso principal con `ProjectAccess`. Tiene las mismas
     guardas que la pestaña Archivos: dentro de la carpeta elegida, solo lectura, y un enlace que
     sale de la carpeta se rechaza (ADR 0005). Se lee al abrir el proyecto, al reabrirlo al
     arrancar y con el botón Recargar (canal `project:reload`). Lo leído se pasa al backend en el
     mismo proceso (`ProjectState.set`). Antes de abrir la ventana se espera a la primera lectura.
   - Con `pnpm dev`, el backend lo lee de la carpeta de `PULSE_PROJECT` al arrancar.
   - **No hay ninguna ruta HTTP que cambie la configuración.** Cualquier proceso del equipo puede
     llamar al puerto local del backend: si pudiera mandarle una configuración, podría cambiar a
     qué LocalStack mira Pulse sin pasar por el usuario.
   - `GET /api/project` solo cuenta lo que el front necesita: el nombre, si hay configuración, la
     conexión que pide y el error del fichero. Nunca rutas del disco.
4. **Un fichero que no vale se ignora entero.** Pulse sigue como sin fichero y el motivo sale como
   un aviso más del descubrimiento (`service: 'pulse.config.json'`), con el campo que falla.
   Aplicar solo una parte enseñaría una arquitectura que nadie ha pedido.
5. **El endpoint pasa por `parseLocalEndpoint`**, la misma puerta que el resto (principio 1). Uno
   que no sea local invalida el fichero.
6. **Manda la conexión del fichero al abrir el proyecto.**
   - Al arrancar con un proyecto, el backend empieza con ella, y el front no la pisa con la
     guardada en localStorage.
   - El usuario puede cambiarla después en el panel Conexión, que dice cuándo es la del proyecto.
   - Recargar solo la vuelve a poner si el fichero ha cambiado de conexión. Si no, desharía la
     que el usuario eligió después.
   - Si el backend cambia de conexión por un proyecto, el front la adopta en vez de devolverlo a
     la anterior (`confirm` en `useConnection.ts`).
7. **Servicios propios y su salud** (`extraNodes`, `extraEdges`, añadidos en el segundo PR).
   - Un nodo propio es un contenedor o una app que LocalStack no conoce. Su id en el grafo es
     `pulse:node/<id>`, que no puede coincidir con un ARN ni con una URL de cola. `include` no lo
     filtra: es para lo descubierto.
   - Cada extremo de una conexión propia es el id de un nodo propio, el ARN de un recurso o su
     nombre, si es único. Una que no se resuelve se omite y sale como aviso. Se pinta discontinua
     (`origin: 'configured'`).
   - La salud es un GET a la URL `health` del nodo cada 5 s, mientras alguien mira En vivo:
     - La URL pasa por `parseLocalUrl`, la misma regla que el endpoint, con su ruta. Una que no
       sea de este equipo invalida el fichero.
     - Sin seguir redirecciones, con 2 s como máximo y sin leer el cuerpo. Al front solo llega
       `up` (2xx), `down` (otro código) o `unreachable`, con el código HTTP.
     - No se usa Docker: el estado del contenedor necesitaría su socket, y la URL de salud dice más
       (un contenedor puede estar en marcha con la app caída).
     - Va aparte de la salud de LocalStack: un servicio caído no hace que Pulse diga que LocalStack
       no responde, ni al revés.

## Consecuencias

- `pnpm dev` puede observar UrbanMove sin tocar su código: `PULSE_PROJECT` en `.env` y un
  `pulse.config.json` en su raíz.
- Cambiar el fichero no se nota solo: hay que pulsar Recargar, o reiniciar `pnpm dev`. No se vigila
  el disco (ADR 0005).
- Un fichero puede hacer que el backend pida URLs de este equipo cada 5 s. Es lo que se le pide,
  pero conviene saberlo: un GET a un servicio local mal hecho podría cambiar algo en él.
- Sin LocalStack no hay descubrimiento, y con él tampoco se ven los nodos propios.
- `scenarios` (acciones guardadas) llegará en otro PR. Hasta entonces, un fichero que lo lleve se
  rechaza con un aviso claro.
