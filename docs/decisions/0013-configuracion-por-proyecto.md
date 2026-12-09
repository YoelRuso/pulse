# 0013. Configuración por proyecto con `pulse.config.json`

- Estado: aceptada
- Fecha: 2026-12-09

## Contexto

Lo descubierto en LocalStack no siempre basta. Con UrbanMove, el identificador de correlación no
tiene uno de los nombres que Pulse busca (`correlationId`, `traceId`…). Algunos recursos ya no
interesan, y el dominio deducido a veces no coincide con el que tiene el equipo en la cabeza. El
README ya proponía un fichero en la raíz del proyecto observado (sección 5).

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

## Consecuencias

- `pnpm dev` puede observar UrbanMove sin tocar su código: `PULSE_PROJECT` en `.env` y un
  `pulse.config.json` en su raíz.
- Cambiar el fichero no se nota solo: hay que pulsar Recargar, o reiniciar `pnpm dev`. No se vigila
  el disco (ADR 0005).
- Los campos del README que aún no existen (`extraNodes`, `extraEdges` con la salud de los
  contenedores, y `scenarios`) llegarán en PRs siguientes. Hasta entonces, un fichero que los
  lleve se rechaza con un aviso claro.
