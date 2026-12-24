# 0006. Descubrimiento de la topología por sondeo de LocalStack

- Estado: aceptada
- Fecha: 2026-12-06

## Contexto

El Nivel 2 tiene que pintar la arquitectura real de un proyecto sin configurar nada. Pulse debe
servir con cualquier proyecto que use LocalStack, se haya creado la arquitectura como se haya
creado: scripts de arranque, Terraform con `tflocal`, CDK, SAM, Serverless o a mano.

El documento de diseño (`docs/design.md`, sección 4) dejaba pendiente qué fuentes de observación entran primero.

## Decisión

- **Se descubre preguntando a las APIs de LocalStack** con el AWS SDK v3. Los recursos se leen
  de lo que existe en LocalStack, no de cómo se crearon. Ninguna llamada crea ni cambia nada.
- **Un descubridor por servicio** (`packages/server/src/discovery/`), con dos partes:
  - Un recolector, que llama al SDK y recorre todas las páginas de resultados.
  - Un traductor puro, que convierte la respuesta en nodos y conexiones. Se prueba con respuestas
    de ejemplo, sin LocalStack.
- **Añadir un servicio es añadir su descubridor** a la lista de `createDiscoverers`. Este nivel
  empezó con SNS, SQS y Lambda. Después se añadieron S3 (notificaciones de cada bucket),
  EventBridge, EventBridge Scheduler y los destinos de las Lambdas, con estos criterios:
  - Una regla de EventBridge que filtra eventos se pinta como conexión del bus a cada destino.
    Una regla programada (`ScheduleExpression`) no tiene bus de origen: se pinta como nodo
    `schedule`.
  - El bus `default` existe siempre. Solo se pinta si alguna regla activa lo usa.
  - Las reglas, programaciones y asignaciones desactivadas no se pintan como conexión.
  - Los destinos universales de Scheduler (`aws-sdk:servicio:acción`) llaman a una API, no a un
    recurso. No se pintan.
  - La notificación de S3 a EventBridge no se pinta como conexión: adónde llega el evento lo
    deciden las reglas del bus.
- **No se supone nada del entorno.** No se construyen ARN a mano: se usan los que devuelve
  LocalStack, así que la cuenta y la región pueden ser cualesquiera.
- **Lo que no se conoce también se pinta.** Si una conexión apunta a un recurso que ningún
  descubridor conoce (otro servicio, otra región), se crea un nodo con lo que dice su ARN. Si el
  servicio tampoco se conoce, el nodo es de tipo `other`.
- **Un fallo parcial no tumba el grafo.** `GET /api/topology` devuelve
  `{ graph, issues, discoveredAt }`: lo descubierto y un aviso por cada servicio que falló. Si
  fallan todos por la red, LocalStack no está y la respuesta es un 503 con el endpoint.
- **El cliente de SQS no usa la URL de la cola como destino** (`useQueueUrlAsEndpoint: false`).
  Por defecto lo haría, y esas URL apuntan a `localhost.localstack.cloud`, que se resuelve por
  DNS público. Así todas las peticiones van al endpoint validado por `loadConfig`.
- **Credenciales ficticias por defecto.** El SDK se niega a firmar sin credenciales, y la app de
  escritorio no tiene `.env`. Si el entorno no trae credenciales, se usa el par `test`/`test`
  que LocalStack acepta y documenta. Esto no contradice la regla 3 (sin credenciales en el
  código): no es una credencial de nada, y solo se usa con un endpoint que ya se ha validado como
  local. Si el entorno trae otras, mandan las del entorno.
- **Este nivel usa sondeo de las APIs.** Las colas espía y el registro de peticiones de
  LocalStack quedan para el Nivel 4, que es el que sigue cada mensaje.

## Alternativas descartadas

- **Leer el código de infraestructura** (Terraform, CDK…): exigiría un intérprete por
  herramienta y no vería lo que se creó a mano.
- **Exigir credenciales en el entorno:** la app de escritorio no arrancaría el descubrimiento
  sin una configuración que no aporta nada, porque LocalStack acepta cualquier valor.
- **Devolver un error si falla cualquier servicio:** un servicio desactivado en LocalStack (por
  ejemplo, Lambda sin Docker) dejaría al usuario sin ver nada del resto.

## Consecuencias

- El grafo solo tiene las conexiones que LocalStack conoce. Las que viven en el código (una
  Lambda que publica en un tópico) llegarán con la configuración por proyecto o con lo observado
  en vivo.
- Cada petición a `/api/topology` vuelve a preguntar a LocalStack. Con pocas decenas de recursos
  tarda milisegundos. El sondeo periódico y su caché llegan con los contadores en vivo.
- Un error inesperado se registra en el log y la respuesta solo dice «Error interno de Pulse»,
  porque el mensaje puede llevar detalles que la ventana no necesita.
