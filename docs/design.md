# Diseño de Pulse

Cómo se pensó Pulse y por qué: principios, qué se puede descubrir de LocalStack y qué no, y el plan
por niveles. Es el documento de partida; las decisiones que se fueron tomando después están en
[decisions/](decisions/), y mandan ellas si algo no coincide. Para instalarlo y usarlo, el
[README](../README.md).

Tablero visual, al estilo de un editor de flujos como n8n, para **ver en tiempo real cómo
circulan los mensajes por cualquier arquitectura que corra en LocalStack**. Se conecta al
LocalStack local, descubre los recursos y cómo están conectados, dibuja el grafo y anima cada
mensaje que pasa: API → servicio → tópico → cola → Lambda → bucket.

La idea es tenerlo como herramienta de trabajo para cualquier proyecto en la nube: levantas
tu entorno con LocalStack, abres el tablero, lanzas una petición y ves por dónde va, dónde se
queda y dónde falla.

El nombre no incluye "LocalStack" porque es una marca; en la descripción sí se puede decir
"para LocalStack".

---

## 1. Principios

1. **Genérico primero.** Funciona sin configurar nada: todo lo que se pueda deducir de
   LocalStack se deduce. La configuración por proyecto solo añade lo que LocalStack no sabe
   (contenedores propios, nombres bonitos, agrupaciones, escenarios).
2. **Solo local.** Habla con LocalStack (`http://localhost:4566` por defecto) y con
   contenedores locales. Nunca contra AWS real.
3. **No invasivo por defecto.** Leer no cambia nada del proyecto observado. Cualquier cosa que
   cree recursos (colas espía, suscripciones) se activa a propósito y se limpia al salir.
4. **Sin credenciales en el código.** LocalStack acepta credenciales ficticias, pero se leen
   de variables de entorno y nunca se escriben en código, configuración versionada ni logs.
5. **El navegador no habla con LocalStack.** Un backend pequeño hace de intermediario y empuja
   los cambios al front.

---

## 2. Qué hace

### Lienzo

- Un nodo por recurso o componente, con etiqueta de tipo (`API`, `SNS`, `SQS`, `λ`, `S3`,
  `EB`, `DDB`, `SFN`, `APIGW`, contenedor…), nombre y subtítulo técnico.
- Conexiones curvas con puntos de entrada y salida; nodos arrastrables, zoom, minimapa.
- Distribución automática del grafo (por capas, de izquierda a derecha) y posiciones guardadas
  por proyecto cuando el usuario las mueve.
- Agrupación opcional (por dominio, por stack, por etiqueta).

### Ejecución en vivo

- Un punto animado recorre cada conexión por la que pasa un mensaje, con una etiqueta del tipo
  de evento o de la llamada.
- Estados de nodo: en espera, trabajando, completado ("✓ n" mensajes) y error ("✕ n").
- Colas con mensajes visibles y en vuelo; DLQ resaltadas cuando reciben algo.
- Agrupación de los mensajes de un mismo flujo por identificador de correlación (campo
  configurable).

### Panel de detalle

- **Entrada / Salida:** últimos mensajes recibidos y enviados, en JSON.
- **Recurso:** ARN o URL, configuración relevante (redrive policy, filtros de suscripción,
  disparadores) y métricas.
- **Logs:** líneas de CloudWatch Logs o del contenedor filtradas por el identificador de
  correlación.

### Acciones

Botones para lanzar mensajes sin salir del tablero:

- Petición HTTP a un servicio o a API Gateway.
- `sns publish`, `sqs send-message`, `lambda invoke`, `s3 put-object`,
  `events put-events`.
- **Escenarios guardados:** una secuencia de acciones con nombre ("reservar un vehículo",
  "subir un fichero"), reutilizable y con plantillas de payload.

### Modos

- **En vivo:** lo que pasa de verdad en LocalStack.
- **Repetición:** reproducir una ejecución grabada, paso a paso y a distintas velocidades.
- **Simulación:** escenarios definidos en ficheros, sin LocalStack; útil para demos y para
  desarrollar el propio tablero.

---

## 3. Descubrimiento automático de la topología

Lo que se puede deducir de las APIs de LocalStack sin configuración:

| Conexión                                     | De dónde sale                                   |
| -------------------------------------------- | ----------------------------------------------- |
| Tópico SNS → cola SQS, Lambda, HTTP          | `sns:ListSubscriptions`                         |
| Cola SQS → DLQ                               | `RedrivePolicy` en `sqs:GetQueueAttributes`     |
| Cola SQS, Kinesis, DynamoDB Streams → Lambda | `lambda:ListEventSourceMappings`                |
| Bucket S3 → Lambda, SQS, SNS                 | `s3:GetBucketNotificationConfiguration`         |
| Regla de EventBridge → destinos              | `events:ListRules` + `events:ListTargetsByRule` |
| Schedule de EventBridge Scheduler → destino  | `scheduler:ListSchedules`                       |
| API Gateway → Lambda, HTTP                   | integraciones de cada ruta o método             |
| Step Functions → estados y servicios         | definición de la máquina de estados             |
| Lambda → destinos                            | `lambda:ListFunctionEventInvokeConfigs`         |

Lo que **no** se puede deducir y hay que añadir con configuración o con trazas:

- Contenedores propios (microservicios) y a qué recursos publican o de cuáles leen. Se pueden
  descubrir los contenedores por la API de Docker o las etiquetas de Docker Compose, pero no su
  relación con SNS o SQS.
- Llamadas HTTP entre servicios.
- Lo que una Lambda hace dentro de su código (a qué tópico publica, en qué bucket escribe).

Estas conexiones también se pueden **aprender en vivo**: cuando se observa que un mensaje con
el mismo identificador de correlación pasa de A a B, se añade la conexión al grafo (marcada
como "observada").

---

## 4. Cómo se observan los mensajes

Es la parte difícil del proyecto. Opciones, combinables:

| Fuente                                                                                                                     | Qué da                             | Pros                             | Contras                                                                            |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| **Sondeo de las APIs de LocalStack** (atributos de colas, objetos en S3, métricas)                                         | Contadores y cambios de estado     | Nada que instalar en el proyecto | No sigue un mensaje concreto                                                       |
| **Colas espía** suscritas a cada tópico y bus (opcional, se crean y se borran)                                             | Cada mensaje publicado, completo   | No toca el código del proyecto   | Crea recursos; solo ve SNS y EventBridge                                           |
| **Registro de peticiones de LocalStack** (logs del contenedor con el nivel de traza adecuado, o un mecanismo de extensión) | Todas las llamadas a la API de AWS | Lo ve todo sin tocar el proyecto | Por comprobar qué expone la versión de LocalStack que se use y con qué rendimiento |
| **CloudWatch Logs** de las Lambdas y logs de contenedores                                                                  | Consumos, errores, reintentos      | Reconstruye el recorrido         | Depende de que el proyecto registre el identificador de correlación                |
| **OpenTelemetry** (el proyecto envía trazas a un recolector que lee el tablero)                                            | Trazas completas con tiempos       | Estándar y muy preciso           | Hay que instrumentar el proyecto y propagar el contexto por los mensajes           |

> Decidido para el Nivel 2 (ADR 0006): sondeo de las APIs de LocalStack. Las colas espía y el
> registro de peticiones de LocalStack quedan para el Nivel 4, que sigue cada mensaje.
>
> Decidido para el Nivel 4 (ADR 0010): leer los mensajes de las colas sin consumirlos con el
> endpoint de desarrollo de LocalStack y reconstruir el recorrido desde sus sobres, más los logs
> de las Lambdas. Las colas espía, una por tópico SNS y por bus de EventBridge, se encienden desde
> la vista Ejecuciones y se borran al apagarlas, al cambiar de conexión y al salir. El registro de
> peticiones queda descartado por ahora porque necesita acceso a Docker.

---

## 5. Configuración por proyecto (opcional)

Un fichero `pulse.config.json` en la raíz del proyecto observado (ADR 0013). Todos los campos son
opcionales:

```json
{
  "$schema": "https://raw.githubusercontent.com/YoelRuso/pulse/main/docs/pulse.config.schema.json",
  "name": "UrbanMove",
  "endpoint": "http://localhost:4566",
  "region": "us-east-1",
  "include": ["urbanmove-*", "reservas-*"],
  "groups": { "Reservas": ["reservas-*"], "Viajes": ["viajes-*", "trip-*"] },
  "correlationIdPath": "$.metadata.traceId",
  "extraNodes": [
    {
      "id": "svc-reservas",
      "label": "Reservas",
      "health": "http://localhost:8081/actuator/health",
      "group": "Reservas"
    }
  ],
  "extraEdges": [{ "source": "svc-reservas", "target": "reservas-events" }],
  "scenarios": [
    {
      "name": "Reservar un vehículo",
      "steps": [
        {
          "action": "sns-publish",
          "target": "reservas-events",
          "body": { "metadata": { "traceId": "{{runId}}" }, "vehicleId": "v-1" }
        }
      ]
    }
  ]
}
```

| Campo               | Qué hace                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | Nombre en la cabecera. Sin él, el de la carpeta.                                                                                    |
| `endpoint`/`region` | LocalStack del proyecto. Manda al abrirlo; se puede cambiar en el panel.                                                            |
| `include`           | Solo los recursos cuyo nombre o ARN encaja con algún patrón (comodín `*`).                                                          |
| `groups`            | Dominio fijado a mano. Gana a la etiqueta y a lo deducido.                                                                          |
| `correlationIdPath` | Dónde está el identificador de correlación en el mensaje, antes que `correlationId`.                                                |
| `extraNodes`        | Servicios propios (`container` o `app`). Con `health`, Pulse pregunta a esa URL local cada 5 s y dice en el lienzo lo que contesta. |
| `extraEdges`        | Conexiones que no se descubren. Cada extremo es un id de `extraNodes` o el nombre o ARN de un recurso. Se pintan discontinuas.      |
| `scenarios`         | Secuencias de acciones con nombre, para lanzarlas con un clic en vivo.                                                              |

- En la app de escritorio se lee al abrir el proyecto y con el botón Recargar de Archivos.
- Con `pnpm dev`, se pone la carpeta del proyecto en `PULSE_PROJECT` (`.env`) y se reinicia.
- Un campo desconocido o mal escrito invalida el fichero entero: Pulse sigue como sin él y lo
  explica en los avisos del descubrimiento.
- Cada paso de `scenarios` es una acción de las del detalle de un recurso (ADR 0009 y 0020):
  `sns-publish` y `sqs-send` (`body`, y `groupId` en FIFO), `lambda-invoke` (`payload`), `events-put`
  (`source`, `detailType`, `detail`) y `s3-put` (`key`, `body`). Todos llevan `target`, el nombre o el
  ARN del recurso, y pueden llevar `waitMs`, la espera antes del paso.
- En los textos de un paso, `{{runId}}` es el mismo en toda la ejecución, `{{uuid}}` es nuevo cada vez y
  `{{now}}` es la hora en ISO.
- En la app de escritorio también se guardan desde el detalle de un recurso. Esos son del usuario: viven en
  la carpeta de datos de Pulse, no en el proyecto.
- Hay un ejemplo en `infra/localstack/pulse.config.json`, para la arquitectura de `pnpm infra:up`.

Sin el fichero, el tablero funciona igual con lo descubierto.

---

## 6. Modelo de datos

```ts
type NodeKind =
  | 'container'
  | 'app'
  | 'apigateway'
  | 'topic'
  | 'queue'
  | 'lambda'
  | 'bucket'
  | 'eventbus'
  | 'schedule'
  | 'table'
  | 'stream'
  | 'statemachine';

interface GraphNode {
  id: string; // ARN o id propio
  kind: NodeKind;
  label: string;
  subtitle?: string;
  resource?: string; // ARN, URL de cola, URL de salud…
  group?: string;
  position?: { x: number; y: number };
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  origin: 'discovered' | 'configured' | 'observed';
}

interface Hop {
  from: string;
  to: string;
  transport: string; // 'SNS Publish', 'SQS Receive', 'HTTP POST /orders'…
  event?: string; // tipo de mensaje
  status: 'ok' | 'error' | 'dlq';
  at: string; // ISO 8601
  correlationId?: string;
  message?: unknown;
}

interface Execution {
  id: string;
  correlationId?: string;
  hops: Hop[];
}
```

---

## 7. Arquitectura y stack

```
navegador (React + React Flow)  ⇄       SSE       ⇄  backend  ⇄  LocalStack :4566
                                                         ⇅
                                               Docker API, logs, OTel
```

| Parte        | Propuesta                                                       | Motivo                                            |
| ------------ | --------------------------------------------------------------- | ------------------------------------------------- |
| Front        | React + Vite + TypeScript                                       | Ecosistema conocido                               |
| Lienzo       | React Flow (`@xyflow/react`) + ELK o Dagre para la distribución | Nodos y conexiones personalizados, zoom, minimapa |
| Estado       | Zustand                                                         | Encaja con React Flow                             |
| Backend      | Node + AWS SDK v3 (Fastify)                                     | Mismo lenguaje que el front, SDK completo         |
| Tiempo real  | SSE (ADR 0008)                                                  | Empujar los `Hop` según llegan                    |
| Distribución | App de escritorio con Electron (ADR 0004)                       | Leer los ficheros del proyecto sin Docker         |

---

## 8. Plan por niveles

Estado en la versión 0.11.0 (ver [CHANGELOG.md](../CHANGELOG.md)):

1. **Simulación** (hecho): lienzo, escenarios desde ficheros, animación, panel de detalle y
   registro. Reproduce la maqueta.
2. **Descubrimiento** (hecho): grafo automático a partir de LocalStack (tabla de la sección 3),
   contadores en vivo de las colas y, con `pulse.config.json`, servicios propios con su salud.
3. **Acciones** (hecho): publicar, enviar, invocar, poner eventos
   y subir objetos desde el detalle de cada recurso (ADR 0009), y escenarios guardados en
   `pulse.config.json` (ADR 0020).
4. **Recorrido en vivo** (hecho, ADR 0010): mensajes leídos de las colas sin consumirlos,
   logs de las Lambdas y colas espía opcionales; animación de cada mensaje real agrupado por
   identificador de correlación.
5. **Extras** (pendiente): grabar y repetir ejecuciones, OpenTelemetry, exportar un flujo como
   imagen o vídeo para documentación.

---

## 9. Qué existe ya (para no reinventarlo)

Pueden cubrir parte de esto:

- La **interfaz web de LocalStack** (navegador de recursos) y las herramientas de inspección
  de flujos que ofrezca según el plan.
- **AWS Infrastructure Composer:** diagrama de diseño, no de ejecución.
- **Jaeger o Grafana Tempo:** trazas, pero sin vista de arquitectura.

El hueco que cubre este proyecto es juntar **la vista de arquitectura con los mensajes en
movimiento**, en local y sin configuración.

---

## 10. Primer proyecto de prueba: UrbanMove

UrbanMove (proyecto de Computación en la Nube, ULPGC) sirve para validar el tablero:
microservicios Spring Boot en contenedores, tópicos SNS y colas SQS con DLQ, EventBridge
Scheduler, Lambdas en Python y un Data Lake en S3, todo sobre LocalStack. Sus eventos llevan
un identificador de correlación en un sobre común.

Los cinco escenarios de la maqueta (reservar un vehículo, reserva que expira, batería baja,
fallo con DLQ y actualización de data marts) sirven como datos del modo simulación.

Nada de este proyecto se añade al repositorio de UrbanMove. La topología de UrbanMove aún no
está cerrada, así que sus nombres de tópicos y colas en la maqueta son provisionales.

---

## 11. Límites

- Solo LocalStack y contenedores locales. Nada contra AWS real.
- Sin credenciales ni tokens en código, configuración versionada ni logs. El `.env` no se sube.
- Lo que crea recursos en LocalStack (colas espía) es opcional y se limpia al salir.
- Código e identificadores en inglés; comentarios y documentación en español.
