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
- **El lector de logs de Lambda** (`src/trace/lambdaLogs.ts`) es el segundo paso. Solo lee de
  CloudWatch Logs de LocalStack (`DescribeLogGroups` con prefijo `/aws/lambda/` y
  `FilterLogEvents`, con el cliente `logs` de `clients.ts`):
  - `LogCursor` recuerda por grupo hasta dónde se leyó. Vuelve a pedir con un margen de 30 s,
    porque LocalStack vuelca cada invocación al terminar y un evento de otro stream puede llegar
    tarde. Descarta lo repetido por `eventId`. La primera vez lee los últimos 5 minutos.
  - `LambdaLogReader` junta las líneas de cada `RequestId`: START, líneas de la app,
    `[ERROR]`/`Traceback`/`Task timed out`, END y REPORT con la duración. Entiende los formatos de
    Python y de Node. Emite cada invocación al ver su REPORT, con la función, la hora de inicio, la
    duración, si falló, la primera línea del error y el `correlationId`/`event` que la función
    escribió en JSON. Las que no completan en 60 s se descartan.
- **`Tracer.ingestInvocations`** convierte cada invocación en un salto origen → Lambda:
  - Con el `correlationId` del log se une a la ejecución del mensaje. Sin él, la ejecución es
    `lambda:<requestId>`.
  - El origen es visto (`observed`) si la ejecución ya pasa por uno de los orígenes de la función.
    Si no, se deduce cuando la función tiene un único origen en el grafo. Con varios, no se adivina
    y no hay salto.
  - Si el mensaje llega después a ese origen, el salto pasa a visto.
  - Un reintento que falla igual no vuelve a enviar la ejecución.
  - El paso a la DLQ se ordena después del último intento del consumidor.
- **El vigilante** lee los logs cada segundo, solo mientras alguien escucha, como fuente opcional
  `invocations`.
- **Las ejecuciones** se agrupan por identificador de correlación. Si no hay, se agrupan por el
  `MessageId` de SNS o el id del evento, que unen las copias que un tópico reparte a varias colas.
- **Dos saltos son el mismo** si coinciden origen, destino, resultado y evento. Así un flujo que publica
  «Creado» y después «Pagado» en el mismo tópico enseña los dos, y un reintento no se repite.
  - De cada ejecución se guarda aparte lo que dicen los mensajes y lo que dicen los logs, y los saltos se
    calculan con las dos cosas (`src/trace/flowHops.ts`, puro). El resultado no depende de qué llegó antes.
  - Lo que una función escribe en `event` puede ser el evento del mensaje o el nombre de su línea de log.
    Si el paso ya se dedujo de un solo evento, la invocación lleva el nombre del mensaje. Si puede ser de
    varios, no se le atribuye a ninguno: los saltos siguen deducidos y el error del log no se enseña.
  - Si nada más explica el paso (una cola que lee una Lambda, cuando va bien), se enseña lo que dice el log:
    una función que siempre escribe lo mismo sale una vez, aunque haya leído varios eventos.
  - Dos mensajes del mismo flujo con el mismo evento siguen siendo un solo salto.
    Se recuerdan las 200 más recientes y se recorta cada mensaje a 16 KiB.
- **Un evento SSE nuevo, `trace`,** lleva la ejecución entera cada vez que cambia. Quien llega tarde
  recibe las 50 más recientes al suscribirse. Al cambiar de conexión se olvida todo.

## Colas espía

Leer sin consumir solo ve lo que se queda en una cola. Lo que entra a un tópico SNS o a un bus de
EventBridge y va directo a una Lambda, o lo que se consume enseguida, no se ve. Una cola espía
recibe una copia.

- **Opcional y apagado por defecto.** El usuario lo enciende con el interruptor «Colas espía» de la
  vista Ejecuciones (`PUT /api/spies` con `{enabled}`; `GET /api/spies` da el estado). Es lo único
  de Pulse que crea recursos en LocalStack (regla 4 de `CLAUDE.md`).
- **Qué crea** (`src/spies/naming.ts` y `src/spies/manager.ts`):
  - Por cada tópico estándar, una cola `pulse-spy-sns-<nombre>-<hash>` y una suscripción sin
    entrega en bruto. La política de la cola solo deja enviar a `sns.amazonaws.com` desde ese
    tópico. Los tópicos FIFO no tienen espía: solo entregan a colas FIFO.
  - Por cada bus, una cola `pulse-spy-events-…` y una regla del mismo nombre con el patrón
    `{"source":[{"prefix":""}]}`, que coincide con todo (comprobado en LocalStack).
  - El hash es FNV-1a del ARN y el nombre no pasa de 64 caracteres.
  - Todo lleva la etiqueta `pulse:spy=true`. Las colas tienen retención de 300 s por si Pulse se
    cae.
- **Limpieza.** Solo se borra lo que lleva el nombre y la etiqueta de Pulse:
  - Al encender, se barre antes lo que quedara. Las suscripciones no tienen etiquetas: se
    reconocen por el nombre de la cola destino.
  - Al apagar.
  - Al cambiar de conexión, en el LocalStack anterior.
  - Al cerrar el backend (`preClose`), como mucho en 2,5 s, dentro de los 3 s que da el escritorio.
- **No se pintan.** El descubrimiento, los contadores y la lectura sin consumir ignoran las colas,
  suscripciones y reglas espía.
- **Lectura.** El vigilante lee con el mismo ritmo que el recorrido (1 s) y solo mientras alguien
  escucha. Recibe y borra los mensajes de las espías: son de Pulse y nadie más las lee. En cada
  lectura ajusta las espías al grafo: tópico nuevo, espía nueva; recurso que desaparece, se
  desmonta. Las operaciones se serializan.
- **A quién entrega** (`Tracer.ingestSpied`):
  - Un tópico, a sus suscripciones sin `FilterPolicy`. Con filtro, Pulse no adivina y no pinta el
    salto.
  - Un bus, a los destinos de las reglas activas cuyo patrón coincide según el propio EventBridge
    (`TestEventPattern`).
  - Esos saltos de reparto son deducidos (`inferred`). Si después la cola destino lo muestra o la
    Lambda lo registra en sus logs, pasan a vistos en la misma ejecución.
- **Correlación.** Misma clave que el resto: `correlationId` y, si no, el id del mensaje en su
  origen. Así lo que ve la espía y lo que se ve en las colas se une en una sola ejecución.
- **Límite conocido.** El salto bus → tópico sale como deducido aunque ambos espías lo vean.

## Alternativas descartadas

- **Recibir los mensajes** (`ReceiveMessage`): cambia su visibilidad y su contador de recepciones,
  y puede mandarlos a la DLQ antes de tiempo. Rompe la regla 4.
- **El registro de peticiones de LocalStack** (sus logs con nivel de traza): lo ve todo, pero hay
  que leer los logs del contenedor con Docker. Los contenedores quedan para `pulse.config.json`.
- **Instrumentar el proyecto con OpenTelemetry**: es lo más preciso, pero obliga a tocar el código
  observado. Queda para el Nivel 5.

## Consecuencias

- Se ve lo que queda en alguna cola (colas sin consumidor, DLQ) y lo que una Lambda consume al
  momento, si la Lambda tiene logs: invocaciones, errores y duración.
- Lo que se publica en SNS o EventBridge hacia destinos que lo consumen sin dejar rastro solo se
  ve con las **colas espía** encendidas. Apagadas, sigue sin verse.
- Una Lambda que no escribe el identificador de correlación da una ejecución propia por
  invocación.
- Comprobado contra LocalStack 2026.10.3. Con `pnpm demo:order`, el salto de la cola de pedidos a
  la Lambda sale correcto y visto. Con `pnpm demo:order fail`, sale el error visto con su línea de
  error, y después la DLQ.
- Dependencia nueva: `@aws-sdk/client-cloudwatch-logs`.
- La hora de un salto deducido solo sirve para ordenarlo: el mensaje no dice cuándo ocurrió.
- El endpoint `/_aws/sqs/messages` es de LocalStack. Si no existe, el vigilante lo anota una vez en
  el log y lo demás sigue funcionando.
- Con alguna ventana abierta, Pulse hace cada segundo una petición por cola al LocalStack local.
- En el front, el reproductor puro pasa de `features/simulation/` a `features/playback/` para que
  lo usen las dos fuentes de datos sin romper la regla que aísla la simulación (ADR 0003). El modo
  En vivo anima cada ejecución nueva al llegar y lista las anteriores en la vista «Ejecuciones».
