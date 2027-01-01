# 0019. Vista «Por eventos»

- Estado: aceptada
- Fecha: 2026-12-29

## Contexto

En «Por servicio» (ADR 0015) cada tópico vive en la caja de quien publica en él y cada cola, en la de
quien la lee. Se ve bien qué es de cada servicio, pero cada evento cruza el lienzo con su propio cable
y, con varias cajas desplegadas, los cables se enredan. La pregunta «¿quién publica y quién escucha?» no
se contesta de un vistazo.

En los diagramas de arquitecturas de eventos esto se dibuja con el bus en medio y las responsabilidades
alrededor. Un servicio no habla con otro: publica en el bus o escucha de él.

## Decisión

1. **Una forma de repartir nueva, «Por eventos»**, junto a las otras cuatro, que no cambian.
2. **La mensajería va a un bus común** (`eventMap.ts`, puro): tópicos, buses de EventBridge, flujos,
   colas y DLQ. En el lienzo es una sola barra, así que cada recurso tiene como mucho dos flechas con
   ella: la de publicar y la de escuchar.
3. **Lo demás va a una zona por responsabilidad:** su dominio, el mismo de «Por dominio» (ADR 0011).
   - Las zonas que se llaman directamente van en el mismo lado del bus siempre que compense, para que
     esas llamadas no tengan que rodearlo. Con eso se busca que los dos lados midan parecido.
   - Una aplicación sin dominio que solo llama a servicios (la de los usuarios) va suelta, por fuera de
     las zonas a las que llama, y su lado va arriba: es la entrada al sistema.
4. **Dentro de una zona, quien toca el bus va en la primera fila y tiene su columna.** Su flecha sale
   recta. Los demás se ponen detrás, junto a quien llaman, hasta tres filas: el mapa crece a lo ancho lo
   menos posible.
5. **Sin ELK.** El sitio de cada cosa sale de su papel, no de las capas del grafo, y se calcula aparte
   (`eventLayout.ts`, puro). Las flechas del bus van ya trazadas (`FixedRoutes`); las llamadas directas
   las traza el trazador propio, que rodea recursos, zonas y bus.
6. **El bus es una caja plegada** (`collapse.ts`): así las conexiones de lo que tiene dentro salen y
   entran de él, se animan con el recorrido y suman su actividad sin código nuevo. Empieza plegado y se
   recuerda cómo se dejó en cada proyecto.
7. **No se arrastra nada en esta vista.** Al mover un servicio su flecha dejaría de ser recta, que es lo
   que la hace legible. En las demás se sigue pudiendo.
8. **Los eventos van en morado y discontinuos; las llamadas directas, en gris y continuas**, con punta
   de flecha y leyenda. En las otras vistas la línea discontinua es la de `pulse.config.json`; aquí esa
   diferencia no se pinta.
9. **Desplegado, el bus es un plano de metro** (`busLayout.ts`, puro): cada tópico es una línea
   horizontal de su color y cada conexión, un punto en ella.
   - Las colas van en el borde del bus, en la columna de quien las lee, con su DLQ pegada. Las que no lee
     nadie conocido van en columnas libres, con el borde discontinuo.
   - Lo de fuera no cambia de columna al desplegarlo: solo se aparta lo de debajo. Los nombres de los
     tópicos ocupan un hueco que el marco abre a la izquierda.
   - Quien lee muchas colas tiene una columna más ancha, también con el bus plegado, para que sus líneas
     bajen separadas. La de la cola más lejana va por fuera: así ninguna corta a las demás. Si además publica,
     su flecha las rodea por fuera.
   - Cada flecha lleva el color de su tópico; de la cola a quien la lee, ámbar; hacia una DLQ, rojo.
   - Casi todas las rutas salen de la colocación. Las raras (una Lambda que manda sus fallos a una DLQ,
     una segunda lectora) las hace el trazador, que cuenta esas rutas como carriles usados.
   - Elegir un recurso del bus no lo despliega: ya se marca en la barra.
10. **El foco llega hasta el siguiente servicio** (`focusPath.ts`, puro). En las demás vistas se iluminan los
    vecinos directos; aquí serían un tópico o una cola, así que se sigue por dentro del bus: hacia atrás
    hasta quien publica y hacia delante hasta quien recibe. Lo que otros leen del mismo tópico no entra, y
    la DLQ solo si se elige ella o su cola.
11. **Las flechas llevan el nombre de sus eventos** (`eventLabels.ts`, puro), sacado de los escenarios o de
    los mensajes vistos; antes de verlos no hay nombre. En vivo LocalStack no dice quién publica: lo que sale
    de un tópico se atribuye a su publicador solo si se conoce uno, y si hay varios la flecha va sin nombre.
    Con el bus desplegado también lo lleva lo que sale de una cola hacia quien la lee; lo de dentro, no.

## Consecuencias

- Plegado, las conexiones se leen de un vistazo, a cambio de no ver por qué tópico y qué cola pasa cada
  evento. Eso se ve al desplegarlo.
- Los colores de los tópicos son once: con más, se repiten.
- En vivo, LocalStack no dice quién publica en un tópico. Esas flechas salen de `pulse.config.json`: sin
  él solo se ve quién escucha.
- Con muchos servicios el mapa se ensancha: hay una columna por cada uno que toca el bus.
- Si dos zonas de lados distintos se llaman, esa llamada rodea el bus.
