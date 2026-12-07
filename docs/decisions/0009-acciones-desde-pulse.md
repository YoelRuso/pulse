# 0009. Enviar mensajes desde Pulse

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

Con los contadores en vivo (ADR 0008) se ve lo que pasa en las colas. Para comprobar si la
arquitectura funciona, falta poder provocarlo: enviar un mensaje y ver adónde llega. Hasta ahora
había que salir a una terminal (`pnpm demo:order` o `awslocal`).

Es la primera vez que Pulse **cambia algo** en el LocalStack observado. Choca con la regla «No
invasivo», que dice que leer no cambia nada.

## Decisión

- **Solo se envía cuando el usuario pulsa el botón.** Pulse no envía nada por su cuenta, no crea
  recursos y no borra mensajes. Leer sigue sin cambiar nada; enviar es una acción explícita,
  igual que lanzar `awslocal` a mano. La regla «No invasivo» se amplía en este sentido.
- **Un formulario en el detalle del recurso, en vivo.** Se elige el tópico o la cola en el lienzo
  y se le envía ahí mismo. La simulación y la demo publicada no lo tienen. Se recuerda el último
  mensaje de cada recurso.
- **`POST /api/actions/send`** con `{ action, target, body, groupId? }`, validado con
  `SendRequest` de `shared`. En este nivel, `action` es `sns-publish` o `sqs-send`.
- **Solo a lo que existe.** Antes de enviar, el backend busca el destino en LocalStack: el tópico
  en `ListTopics` y la cola por su `QueueArn`. Si no está, responde 404 y no envía nada. El
  destino tiene que ser un ARN que LocalStack conoce, nunca una URL que llegue de fuera.
- **Defensas:**
  - Las de toda la API: `Host` y `Origin` locales, sin CORS y solo cuerpos JSON.
  - Mensaje de 256 KiB como mucho, contado en bytes, como SNS y SQS.
  - Un envío cada vez (409 si hay otro en curso).
  - En FIFO, el grupo es obligatorio y la deduplicación es nueva en cada envío.
  - El log anota el destino, el tamaño y el `MessageId`, nunca el contenido.
  - Un rechazo de LocalStack se explica con el nombre del error, sin sus detalles.

## Alternativas descartadas

- **Terminal embebida:** daría a la ventana una shell en el equipo. Va contra «Escritorio cerrado
  por defecto» (ADR 0004): cualquier fallo en el front sería una ejecución de comandos.
- **Que el front envíe directamente a LocalStack:** rompe «El navegador no habla con LocalStack».
- **Una vista aparte «Acciones»** con selector de destino: encaja con las acciones guardadas, pero
  añade un paso. Se podrá revisar cuando lleguen.
- **Enviar a cualquier ARN sin buscarlo:** más rápido, pero abre la ruta a destinos que no se
  han visto en la arquitectura.

## Consecuencias

- Lo enviado se procesa de verdad: dispara Lambdas, reintentos y DLQ, como en la arquitectura
  real. El formulario lo avisa.
- Cada envío hace antes una lectura (`ListTopics` o los atributos de las colas). Con arquitecturas
  pequeñas no se nota.
- Lambda, EventBridge y S3 llegan en el siguiente PR con el mismo patrón: buscar antes de actuar.
