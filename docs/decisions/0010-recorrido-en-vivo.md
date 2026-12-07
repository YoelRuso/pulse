# 0010. El recorrido en vivo se reconstruye leyendo las colas sin consumirlas

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

El modo En vivo ya enseña la arquitectura y los contadores de las colas (ADR 0008), pero no qué
camino sigue cada mensaje. El Nivel 4 quiere ver cada mensaje real recorrer el lienzo, agrupado
por identificador de correlación, sin tocar el código del proyecto observado (regla 4).

Lo comprobado contra LocalStack 2026.10.3:

- El endpoint de desarrollo `GET /_aws/sqs/messages?QueueUrl=…` devuelve los mensajes de una cola
  sin recibirlos: no cambia su visibilidad ni su `ApproximateReceiveCount`. Con `ShowInvisible` y
  `ShowDelayed` también enseña los que un consumidor tiene entre manos y los que van con retraso.
- Cada mensaje de una DLQ lleva el atributo `DeadLetterQueueSourceArn`, que nombra la cola de la
  que viene.
- Los servicios entregan con un sobre que dice de dónde viene el mensaje. SNS nombra su tópico y su
  `MessageId`, S3 su bucket y EventBridge su evento. Un destino de Lambda nombra su función y si
  ha fallado.

Límite: mirar una cola solo enseña lo que sigue en ella. Una Lambda se lleva los mensajes de su
cola en milisegundos, y en cambio una DLQ los guarda.

## Decisión

- **El observador de colas** (`src/trace/peek.ts`) lista las colas con el SDK y pide sus mensajes
  al endpoint de desarrollo, siempre en el endpoint de la conexión, que ya está validado como
  local. Lo hace cada segundo, y solo mientras alguien escucha `/api/events`.
- **El lector de sobres** (`src/trace/envelope.ts`, puro) desenvuelve capa a capa hasta llegar a
  lo que escribió la app:
  - Encuentra el identificador de correlación en `correlationId`, `correlation_id`,
    `correlationID`, `traceId` o `trace_id`, arriba o un nivel por debajo, y en los atributos del
    mensaje SNS. Más adelante el nombre se podrá configurar en `pulse.config.json`.
  - Como mucho lee 4 capas.
- **El correlador** (`src/trace/tracer.ts`, puro) convierte cada mensaje nuevo en saltos del grafo:
  - Cada sobre es un paso: tópico → cola, bucket → cola, función → destino.
  - Un evento de EventBridge no dice en qué bus se puso. Si solo un bus entrega al siguiente paso,
    se deduce ese.
  - En una DLQ se añaden la cola de origen, su único consumidor Lambda (con error y el número de
    intentos) y el salto a la DLQ.
  - Si el cuerpo no trae sobre, el salto solo se deduce cuando la cola tiene un único origen en el
    grafo. Si tiene varios, Pulse no adivina.
- **`Hop.evidence`** dice cómo se sabe cada salto. `observed` significa que el mensaje nombra los
  dos extremos. `inferred` significa que alguno se deduce del grafo. El lienzo los pinta distinto.
- **Las ejecuciones** se agrupan por identificador de correlación. Si no hay, se agrupan por el
  `MessageId` de SNS o el id del evento, que unen las copias que un tópico reparte a varias colas.
  Se recuerdan las 200 más recientes y se recorta cada mensaje a 16 KiB.
- **Un evento SSE nuevo, `trace`,** lleva la ejecución entera cada vez que cambia. Quien llega tarde
  recibe las 50 más recientes al suscribirse. Al cambiar de conexión se olvida todo.

## Alternativas descartadas

- **Recibir los mensajes** (`ReceiveMessage`): cambia su visibilidad y su contador de recepciones,
  y puede mandarlos a la DLQ antes de tiempo. Rompe la regla 4.
- **El registro de peticiones de LocalStack** (sus logs con nivel de traza): lo ve todo, pero hay
  que leer los logs del contenedor con Docker. Los contenedores quedan para `pulse.config.json`.
- **Instrumentar el proyecto con OpenTelemetry**: es lo más preciso, pero obliga a tocar el código
  observado. Queda para el Nivel 5.

## Consecuencias

- Por ahora solo se ve lo que queda en alguna cola: lo que llega a colas sin consumidor y lo que
  acaba en una DLQ. Lo que una Lambda consume al momento no se ve. Lo cubren los dos pasos
  siguientes:
  - **Logs de las Lambdas**: invocaciones, errores y duración.
  - **Colas espía**, opcionales: todo lo que se publica en SNS y EventBridge.
- La hora de un salto deducido solo sirve para ordenarlo: el mensaje no dice cuándo ocurrió.
- El endpoint `/_aws/sqs/messages` es de LocalStack. Si no existe, el vigilante lo anota una vez en
  el log y lo demás sigue funcionando.
- Con alguna ventana abierta, Pulse hace cada segundo una petición por cola al LocalStack local.
- En el front, el reproductor puro pasa de `features/simulation/` a `features/playback/` para que
  lo usen las dos fuentes de datos sin romper la regla que aísla la simulación (ADR 0003). El modo
  En vivo anima cada ejecución nueva al llegar y lista las anteriores en la vista «Ejecuciones».
