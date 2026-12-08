# 0008. Los datos en vivo llegan al front por SSE

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

En el modo En vivo, Pulse pintaba la arquitectura descubierta, pero no se veía ninguna
actividad. Lo más barato que dice algo real de lo que pasa son los contadores de las colas SQS:
mensajes visibles, en proceso (recibidos y sin borrar) y con retraso. `GetQueueAttributes` los
devuelve sin recibir ni borrar nada, así que leerlos no cambia la cola (regla 4).

Hay que leerlos cada poco y llevarlos al front. El navegador no puede hablar con LocalStack
(regla 2): todo pasa por el backend.

## Decisión

- **Un vigilante en el backend** (`src/live/hub.ts`) lee los contadores cada 2 s y vuelve a
  descubrir la arquitectura cada 15 s. Solo pregunta a LocalStack mientras hay alguna ventana
  escuchando, y solo envía lo que cambia. Lo último de cada tipo se guarda para quien llega tarde.
- **Server-Sent Events** en `GET /api/events`. Cada mensaje es un `LiveEvent` de `shared`:
  - `stats`: contadores por cola, con el ARN como clave, igual que los ids de los nodos.
  - `topology`: la arquitectura, cuando cambia.
  - `health`: si LocalStack responde, cuando cambia.
- **Un cambio de conexión** (`PUT /api/connection`) reinicia el vigilante. Lo que responda el
  LocalStack anterior se descarta.
- **El front** abre un `EventSource` al entrar en vivo, valida cada mensaje con Zod y descarta lo
  que no entiende. Los contadores van al almacén (`setLiveStats`, con `statsSource: 'live'`). El
  lienzo y el detalle los leen igual que los de la simulación.
- **Defensas de la ruta:**
  - La misma comprobación de `Host` que el resto de la API.
  - Como mucho 8 conexiones a la vez.
  - Un latido cada 5 s. Es un evento SSE con nombre (`heartbeat`), no un comentario, para que el
    front lo oiga. Si el backend cae detrás del proxy de Vite, el proxy puede dejar la conexión
    abierta y muda; tras tres latidos sin señal, el front da el canal por perdido y lo reabre.
  - Las cabeceras CSP y `nosniff`.
  - Al cerrar el servidor se cierran las conexiones abiertas.
- **El canal en el front** (`liveChannel.ts`) se vuelve a abrir solo, con espera creciente, cuando
  el navegador se rinde (un error HTTP lo cierra para siempre) o cuando se queda mudo. Si un canal
  que estaba abierto no vuelve en 5 s, la cabecera dice «Sin conexión con el backend».
- **Un backend reiniciado** arranca con el LocalStack por defecto. Al reabrirse el canal, su evento
  `health` dice a qué LocalStack mira. Si no es el que eligió el usuario, el front se lo vuelve a
  pedir (`useConnection.confirm`).

## Alternativas descartadas

- **Sondeo desde el front** (pedir `/api/stats` cada 2 s): cada ventana haría sus propias
  lecturas a LocalStack, y habría que repetir en el front la lógica de «solo lo que cambia» y de
  LocalStack caído.
- **WebSocket:** el canal solo va del backend al front. SSE es HTTP normal: lo atraviesa el proxy
  de Vite sin configuración, `EventSource` vuelve a conectar solo y pasa por las mismas defensas
  que el resto de la API.
- **Recibir los mensajes con colas espía** para ver su contenido: crea recursos en el proyecto
  observado. Queda para un paso posterior, opcional y con limpieza al salir (regla 4).
- **Métricas de CloudWatch** para Lambda y SNS: LocalStack las da con retraso y por minutos. Se
  verá cuando haga falta; por ahora en vivo solo las colas tienen contadores.

## Consecuencias

- Los contadores son aproximados: SQS los llama `Approximate*`. Un mensaje que entra y sale entre
  dos lecturas no se ve.
- En vivo no hay saltos: el detalle de un recurso enseña sus contadores en vez de las pestañas
  Entrada y Salida.
- Con alguna ventana abierta, Pulse hace una lectura de atributos por cola cada 2 s contra el
  LocalStack local.
