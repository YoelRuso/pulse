# 0009. Lanzar acciones desde Pulse

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

Con los contadores en vivo (ADR 0008) se ve lo que pasa en las colas. Para comprobar si la
arquitectura funciona, falta poder provocarlo: enviar un mensaje y ver adónde llega. Hasta ahora
había que salir a una terminal (`pnpm demo:order` o `awslocal`).

Es la primera vez que Pulse **cambia algo** en el LocalStack observado. Choca con la regla «No
invasivo», que dice que leer no cambia nada.

## Decisión

- **Solo se actúa cuando el usuario pulsa el botón.** Pulse no lanza nada por su cuenta, no crea
  recursos y no borra mensajes. Leer sigue sin cambiar nada; una acción es explícita, igual que
  lanzar `awslocal` a mano. La regla «No invasivo» se amplía en este sentido.
- **Un formulario en el detalle del recurso, en vivo.** Se elige el recurso en el lienzo y se le
  lanza la acción ahí mismo. La simulación y la demo publicada no lo tienen. Se recuerda lo último
  escrito en cada recurso.
- **`POST /api/actions/run`**, validado con `ActionRequest` de `shared`, una unión por `action`:
  - `sns-publish` y `sqs-send`: un mensaje (`body`, y `groupId` en FIFO).
  - `lambda-invoke`: una entrada JSON. La invocación es síncrona y devuelve la respuesta y el final
    del log (`LogType: Tail`). Usa su propio cliente: 30 s de espera, porque una Lambda en frío
    tarda en LocalStack, y sin reintentos, para no ejecutarla dos veces.
  - `events-put`: `source`, `detail-type` y un `detail` que tiene que ser un objeto JSON. Los
    orígenes `aws.` son de AWS y se rechazan.
  - `s3-put`: una clave sin caracteres de control y un contenido de texto, como JSON o texto plano.
- **Solo sobre lo que existe.** Antes de actuar, el backend busca el destino en LocalStack: el
  tópico en `ListTopics`, la cola por su `QueueArn`, la función en `ListFunctions`, el bus en
  `ListEventBuses` y el bucket en `ListBuckets`. Si no está, responde 404 y no hace nada. El
  destino tiene que ser un ARN que LocalStack conoce, nunca una URL que llegue de fuera.
- **Defensas:**
  - Las de toda la API: `Host` y `Origin` locales, sin CORS y solo cuerpos JSON.
  - Mensaje, entrada, detalle o contenido de 256 KiB como mucho, contado en bytes.
  - Una acción cada vez (409 si hay otra en curso).
  - En FIFO, el grupo es obligatorio y la deduplicación es nueva en cada envío.
  - El log anota la acción, el destino, el tamaño y el id, nunca el contenido ni la respuesta.
  - La respuesta de una Lambda se recorta a 64 KiB antes de llegar a la ventana.
  - Un rechazo de LocalStack se explica con el nombre del error, sin sus detalles.

## Alternativas descartadas

- **Terminal embebida:** daría a la ventana una shell en el equipo. Va contra «Escritorio cerrado
  por defecto» (ADR 0004): cualquier fallo en el front sería una ejecución de comandos.
- **Que el front envíe directamente a LocalStack:** rompe «El navegador no habla con LocalStack».
- **Una vista aparte «Acciones»** con selector de destino: encaja con las acciones guardadas, pero
  añade un paso. Se podrá revisar cuando lleguen.
- **Invocar Lambdas de forma asíncrona (`Event`):** no hay respuesta que enseñar, y para eso ya
  está enviar a la cola que la dispara.
- **Enviar a cualquier ARN sin buscarlo:** más rápido, pero abre la ruta a destinos que no se
  han visto en la arquitectura.

## Consecuencias

- Lo enviado se procesa de verdad: dispara Lambdas, reintentos y DLQ, como en la arquitectura
  real. El formulario lo avisa.
- Cada acción hace antes una lectura para buscar el destino. Con arquitecturas pequeñas no se nota.
- La ventana enseña lo que la Lambda escribe en su log. Es código del propio proyecto en
  LocalStack, pero si imprime secretos, se verán ahí.
- Subir un objeto deja ese objeto en el bucket: Pulse no lo borra después.
