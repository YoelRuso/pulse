# 0015. Vista «Por servicio»

- Estado: aceptada
- Fecha: 2026-12-09

## Contexto

«Por dominio» (ADR 0011) agrupa por el tema del flujo: una cola va con el tópico que la alimenta.
Con los servicios propios del asistente (ADR 0014), eso separa a cada servicio de lo suyo.
Disponibilidad quedaba en una caja de un solo recurso, lejos de sus tres colas, que estaban
repartidas entre Reservas, Viajes y Adquisiciones. El lienzo se llenaba de conexiones largas.

En SQS, una cola es de quien la lee: su nombre suele empezar por el del servicio
(`disponibilidad-reservas-queue`) y su DLQ va con ella.

## Decisión

1. **Una forma de repartir nueva, «Por servicio»**, junto a las otras tres. «Por dominio» no
   cambia.
2. **Cada recurso va a la caja de un dueño** (`serviceGroups.ts`, puro). Son dueños los servicios
   propios y las Lambdas que no nombran a ningún servicio. Las reglas, en orden:
   - una Lambda que lleva el nombre de un servicio es de ese servicio;
   - una cola es de quien la lee, o del servicio con cuyo nombre empieza;
   - una DLQ va con la cola de la que sale;
   - un tópico o un bus es de quien publica en él;
   - una programación o un bucket van con el dueño al que llaman;
   - lo demás va a una caja por su dominio, como en «Por dominio».

   Para emparejar nombres no cuentan las palabras genéricas (`service`, `api`) ni las de enlace
   (`de`). Si dos servicios empatan, no se elige ninguno: la Lambda tiene su propia caja.

3. **Dentro de cada caja, subcajas en columnas fijas:** Disparadores, Servicio, Publica, Colas,
   DLQ y Otros. Una subcaja vacía no se pinta. En una caja sin servicio, «Publica» se llama
   «Tópicos y buses».
4. **ELK solo coloca.** Las cajas se ordenan de izquierda a derecha según las conexiones entre
   ellas, así quien publica queda antes de quien lee. Cada subcaja es una columna de recursos. Las
   conexiones las traza el trazador propio, que rodea cajas y subcajas.
5. **La pertenencia a cajas pasa a ser una cadena** (caja y subcaja). Con ella las cajas siguen a
   sus recursos en los dos niveles, y el trazador sabe qué cajas no estorban a una conexión.

## Servicios deducidos del nombre

Sin servicios configurados, casi todo caía en cajas por dominio y las colas de un mismo servicio
quedaban repartidas. Por eso:

- Una cola que nadie conocido lee es del servicio de su primera palabra, salvo que esa palabra
  esté en el nombre del tópico que la alimenta (sería el proyecto o el tema, como `urbanmove-`).
  Esa caja no tiene nodo de servicio y su cabecera dice «deducido del nombre».
- Un dominio que se llama como un servicio deducido va con él (su tópico pasa a «Publica»), y una
  Lambda sola que lo nombra, también.
- Cuando el servicio se configura con el asistente, él es el dueño y la deducción no hace falta.

Además, después de ELK cada DLQ se pone a la altura de su cola y las subcajas se reajustan.

## Cajas plegables

Con muchos servicios, todo desplegado sigue siendo mucho. Cada caja de primer nivel (en «Por
servicio» y en «Por dominio») se puede plegar en una tarjeta (`collapse.ts`, puro):

- A ELK le llega como un nodo del tamaño de la tarjeta, sin subcajas ni recursos, así el plano
  queda compacto. En «Por dominio» conserva sus puertos y el cable entre cajas sigue llegando.
- Las conexiones que salen o entran de sus recursos salen o entran de la tarjeta. Las que van entre
  los mismos dos extremos se juntan en una con su número, y las de dentro no se ven. Cada conexión
  junta lleva las claves de las reales: así se anima y se atenúa con el recorrido como ellas.
- La tarjeta es un cuadrado con un icono por tipo de recurso (y cuántos, si son varios), como una
  carpeta del móvil, y su nombre debajo: se reconoce de lejos y no se corta como un texto. Caben
  cuatro; si hay más, los últimos se juntan en un «+2», nunca la DLQ. El resumen con palabras queda
  en el texto emergente y para los lectores de pantalla.
- El nombre queda fuera del nodo: ELK le reserva sitio y para el trazador es un obstáculo, también
  para las conexiones de su propia tarjeta, que así no salen por abajo tachándolo.
- La tarjeta suma lo de dentro: mensajes en cola, mensajes en las DLQ (aviso), actividad del
  recorrido.
- «Por servicio» empieza con todo plegado: primero el mapa de servicios, y se despliega lo que
  interesa. Lo plegado se guarda por lienzo y forma, como lo movido a mano.
- Elegir un recurso oculto (en la lista o en la ejecución) despliega su caja.

## Consecuencias

- Cada servicio se ve con lo que publica, lo que lee y lo que falla. Las conexiones entre cajas
  son las llamadas reales entre servicios.
- Sin servicios propios (sin configuración), las Lambdas son las dueñas y el resto va por dominio.
- Lo movido a mano se guarda aparte para esta forma, como en las otras.
- Las reglas son heurísticas sobre nombres y conexiones. Un proyecto con otra convención puede
  ver recursos en «por dominio» dentro de esta vista.
