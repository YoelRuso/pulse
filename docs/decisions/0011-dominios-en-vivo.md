# 0011. El dominio de cada recurso sale de su etiqueta o, si no, de su nombre

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

La vista «Por dominio» agrupa los nodos por `GraphNode.group`. Los escenarios de la simulación lo
traen escrito, pero el descubrimiento en LocalStack no lo rellenaba. En el modo En vivo todo salía
en «Sin dominio».

## Decisión

1. **La etiqueta del recurso manda.** Se busca la primera clave que exista, por este orden:
   `pulse:domain`, `domain`, `Domain`. `src/discovery/tags.ts` las lee en cada descubrimiento:
   - SNS, Lambda, buses de EventBridge y programaciones, con su ARN.
   - SQS, con la URL de la cola.
   - S3, con `GetBucketTagging`.
   - Se hacen 8 peticiones a la vez.
   - Si una lectura falla, ese recurso se queda sin etiquetas y el descubrimiento sigue.
2. **Sin etiqueta, se hereda el tema de su origen.**
   - Un origen es un recurso al que no le escribe nadie: normalmente un tópico, un bus o una
     programación, pero puede ser cualquiera (una cola sin publicador conocido, por ejemplo).
   - Si un origen no tiene tema (el bus `default`), sus destinos pasan a ser orígenes, y así hacia
     abajo hasta dar con un tema. Si no, un bus genérico por encima de los tópicos dejaría todo
     sin tema.
   - Un ciclo al que no entra nada desde fuera toma como origen su primer recurso.
   - Su tema es la palabra de su nombre que más se repite entre él y todo lo que hay detrás de él.
     Tiene que estar en más de la mitad de esos nombres y al menos en dos.
   - No cuentan el prefijo del proyecto ni las palabras genéricas (`queue`, `dlq`, `events`,
     `schedule`…).
   - En un empate gana la palabra que ya es tema de otro origen. Por eso la programación
     `expiracion-reservas` va a `reservas`. Si no hay ninguna así, gana la que va antes en el
     nombre.
   - Cada recurso toma el tema de los orígenes que le llegan, si es uno solo. Una cola va con su
     tópico: `reservas-viajes-queue` está suscrita a `urbanmove-viajes-events`, así que va a
     `viajes`.
   - El tema no sale del grupo conectado entero (como en 0.3.1). En UrbanMove, la Lambda
     `ingesta-analitica` consume de tres temas y unía los tres flujos en uno. En ese bloque ninguna
     palabra llegaba a la mitad de los nombres, y todo caía a la primera palabra.
   - Con UrbanMove salen `viajes`, `reservas`, `adquisiciones` y `reservations`.
3. **Si no le llega ningún tema, o le llegan varios, se deduce del nombre.**
   `src/discovery/domains.ts` (puro) toma la primera palabra del nombre, en minúsculas. Separan
   las palabras `-`, `_`, `.` y los espacios.
   - Si todos los nombres compuestos comparten la primera palabra, es el nombre del proyecto (por
     ejemplo `demo-`) y se salta. Los de una sola palabra, como el bus `default`, no cuentan.
   - También es el proyecto la primera palabra de dos o más orígenes cuyo tema es otro. En
     UrbanMove, `urbanmove-` (de `urbanmove-viajes-events`, `urbanmove-reservas-events`…). Así el
     bucket `urbanmove-datalake` va a `datalake`.
   - En UrbanMove, `ingesta-analitica` recibe de los tres temas y va a `ingesta`.
   - `reservations` y `reservas` quedan como dominios distintos: deduciendo no se puede saber que
     son el mismo. Para eso está la etiqueta.
4. **Lo que ya trae `group` se respeta** (los escenarios). Las apps HTTP y los destinos
   desconocidos no tienen dominio.
5. **`GraphNode.groupSource`** (`'tag'`, `'flow'` o `'name'`) dice de dónde sale el dominio. El detalle lo
   muestra como «por su etiqueta», «deducido de sus conexiones» o «deducido del nombre», porque lo deducido puede equivocarse.

## Alternativas descartadas

- **Usar cada componente conexo como dominio, sin mirar los nombres.** Agrupa por flujo, y eso ya lo
  hace «Por recorrido». Por eso hace falta además una palabra compartida.
- **El tema de cada componente conexo (0.3.1).** Un consumidor común a varios temas los une en un
  solo componente, sin una palabra mayoritaria.
- **Agrupar por consumidor** (la primera palabra de cada cola: `disponibilidad`, `ingesta`…). El
  usuario prefiere ver el tema de cada flujo.
- **Quitar los prefijos que no comparten todos los recursos.** Con UrbanMove, `disponibilidad` y
  `urbanmove` se comportan igual. No hay forma fiable de distinguir el proyecto de un dominio.
- **Configurarlo en `pulse.config.json`.** Queda para cuando exista ese fichero, que también tendrá
  prioridad sobre el nombre.

## Consecuencias

- Con etiquetas, el agrupado es exacto.
- Sin etiquetas, es una aproximación, y el detalle lo explica.
- Cada descubrimiento lee las etiquetas de cada recurso: una lectura por recurso, cada 15 s
  mientras alguien escucha. En local no tiene un coste apreciable.
