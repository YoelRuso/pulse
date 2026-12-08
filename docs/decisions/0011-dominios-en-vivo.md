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
2. **Sin etiqueta, se deduce del tema del flujo** (desde 0.3.1). En cada grupo de recursos
   conectados, el tema es la palabra presente en más nombres, si está en más de la mitad y al menos
   en dos. No cuentan el prefijo común ni las palabras genéricas (`queue`, `dlq`, `events`…). En
   UrbanMove salen `reservas`, `viajes` y `adquisiciones` en vez de `urbanmove` y `prueba`.
3. **Sin un tema claro, se deduce del nombre.** `src/discovery/domains.ts` (puro) toma la primera
   palabra del nombre, en minúsculas. Separan las palabras `-`, `_`, `.` y los espacios.
   - Si todos los nombres compuestos comparten la primera palabra, es el nombre del proyecto (por
     ejemplo `demo-`) y se salta. Los de una sola palabra, como el bus `default`, no cuentan.
   - En UrbanMove, `disponibilidad-reservas-queue` da `disponibilidad`. En cambio
     `urbanmove-reservas-events` da `urbanmove`, porque no todos los nombres empiezan por
     `urbanmove`.
   - Una cola pertenece a quien la consume, y ese suele ir primero en el nombre.
4. **Lo que ya trae `group` se respeta** (los escenarios). Las apps HTTP y los destinos
   desconocidos no tienen dominio.
5. **`GraphNode.groupSource`** (`'tag'`, `'flow'` o `'name'`) dice de dónde sale el dominio. El detalle lo
   muestra como «por su etiqueta», «deducido de sus conexiones» o «deducido del nombre», porque lo deducido puede equivocarse.

## Alternativas descartadas

- **Usar cada componente conexo como dominio, sin mirar los nombres.** Agrupa por flujo, y eso ya lo
  hace «Por recorrido». Por eso hace falta además una palabra compartida.
- **Quitar los prefijos que no comparten todos los recursos.** Con UrbanMove, `disponibilidad` y
  `urbanmove` se comportan igual. No hay forma fiable de distinguir el proyecto de un dominio.
- **Configurarlo en `pulse.config.json`.** Queda para cuando exista ese fichero, que también tendrá
  prioridad sobre el nombre.

## Consecuencias

- Con etiquetas, el agrupado es exacto.
- Sin etiquetas, es una aproximación, y el detalle lo explica.
- Cada descubrimiento lee las etiquetas de cada recurso: una lectura por recurso, cada 15 s
  mientras alguien escucha. En local no tiene un coste apreciable.
