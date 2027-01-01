# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Las versiones
siguen [SemVer](https://semver.org/lang/es/): mientras sea 0.x, cualquier versión menor puede
cambiar la API.

## [Sin publicar]

### Cambiado

- En «Por eventos», con el bus desplegado, las líneas que van a las colas de un mismo lector ya no se juntan: bajan
  separadas, sin cortarse, y hasta once tópicos tienen cada uno su color.

## [0.12.0] - 2027-01-01

Escenarios guardados: una prueba de varios pasos, con nombre, que se lanza con un clic. Y la app de escritorio
recuerda cómo la dejaste.

### Añadido

- Escenarios guardados: una secuencia de acciones con nombre en `pulse.config.json` (`scenarios`), que se
  lanza con un clic desde «Escenarios» en vivo. Se ve cómo va cada paso y se para en el primer fallo.
  `{{runId}}`, `{{uuid}}` y `{{now}}` se rellenan en cada ejecución (ADR 0020).
- En la app de escritorio, «Guardar en un escenario…» guarda la acción que acabas de escribir en un escenario
  tuyo, sin tocar el proyecto. Se pueden renombrar, reordenar, borrar y copiar como JSON.

### Corregido

- La app de escritorio recuerda las preferencias al cerrarla: el modo, la conexión, los paneles, la disposición del
  lienzo, los borradores y lo escrito en cada acción. Al actualizar se empieza de cero una última vez (ADR 0021).
- Abrir un archivo con el reproductor a la vista ya no puede dejar el lienzo en blanco con «Algo ha fallado en la
  interfaz».

## [0.11.0] - 2026-12-29

Una vista nueva, «Por eventos», para ver quién publica y quién escucha sin nudos de conexiones.

### Añadido

- Vista «Por eventos»: el bus de eventos en medio y, encima y debajo, una zona por responsabilidad. Cada
  servicio tiene una flecha recta hacia el bus si publica y otra desde él si escucha; las llamadas directas
  van con otro color. Los tópicos se eligen desde el bus (ADR 0019).
- En «Por eventos», el bus se despliega: una línea de color por tópico, un punto en cada conexión, y las
  colas con sus mensajes y su DLQ junto a quien las lee. Pulse recuerda cómo se dejó.
- En «Por eventos», al elegir un recurso o pasar el ratón por encima se ilumina su camino entero: de quién le
  llegan los eventos y a quién llegan los suyos. Cada flecha lleva el nombre de los eventos que se han visto pasar.
- La web de Pulse, en español y en inglés: <https://pulse.joelmorera.dev/>. Cuenta qué hace siguiendo un
  mensaje, descarga directamente el instalador de la última versión y explica los primeros pasos (ADR 0018).

### Cambiado

- Las cajas plegadas parecen una carpeta de iconos: uno por cada tipo de recurso que tienen dentro, con su
  nombre debajo. Los contadores van sobre el borde, y la DLQ se pone roja si le llega algo. Las conexiones
  rodean los nombres (ADR 0015).
- El icono de las colas es un sobre con otros esperando detrás.
- Al encuadrar, ni la barra de disposición ni el reproductor tapan recursos.

### Corregido

- En vivo, si un mismo flujo manda varios eventos distintos por la misma conexión, se ven todos. Antes solo
  salía el primero (ADR 0010).
- En vivo, el reproductor ya no tapa recursos ni el minimapa al aparecer: el lienzo se vuelve a encuadrar, salvo
  que lo hayas movido tú.

## [0.10.0] - 2026-12-24

Pulse pasa a código abierto y se actualiza desde la propia app. Esta versión hay que instalarla a mano;
las siguientes llegan por «Acerca de Pulse».

### Añadido

- Pulse es de código abierto, con licencia MIT (ADR 0016). El README explica cómo instalarlo y usarlo;
  el diseño pasa a `docs/design.md`.
- La app incluye las licencias de los componentes que usa.
- «Acerca de Pulse», en la barra de actividad de la app de escritorio: la versión, buscar
  actualizaciones, qué traen, descargarlas y reiniciar para instalarlas. Al abrir avisa si hay una
  nueva, y se puede apagar. Nada se descarga sin pedirlo (ADR 0017).

### Cambiado

- El instalador ya no lleva los mapas de código.
- El de Windows se llama `Pulse-Setup-X.Y.Z.exe`, sin espacios.

### Seguridad

- Los valores comentados de un `.env` (`# CLAVE=valor`) también se ocultan al verlo en Archivos.

## [0.9.0] - 2026-12-24

Pulse llega a Linux con su propio paquete, y el lienzo dice con palabras cómo está cada servicio
propio: si responde, si falla, si no contesta o si nadie lo comprueba.

### Añadido

- Paquete `.deb` de la app de escritorio para Debian, Ubuntu y Linux Mint. Cada Release lo publica
  junto al instalador de Windows (ADR 0004, #72).
- Icono propio de la app, en Windows y en Linux, en vez del genérico de Electron (#72).
- El lienzo dice con palabras si un servicio propio falla, no responde, se está comprobando o no tiene
  URL de salud, y el que no responde se ve apagado. Las cajas plegadas avisan de los suyos (ADR 0013,
  #73).
- El asistente de configuración busca en la documentación el puerto de los servicios Spring que no lo
  fijan en su configuración, y avisa si falta el puerto para comprobar la salud (ADR 0014, #74).

### Corregido

- El asistente propone la URL de salud correcta cuando el actuator de Spring va en su propio puerto
  (`management.server.port`) (#74).

## [0.8.0] - 2026-12-12

Modo borrador para bocetar nodos y conexiones a mano sobre el lienzo, controles de reproducción e
inspección de Entrada/Salida en modo En vivo, resaltado del vecindario de conexiones y un trazado
de cables más limpio y fluido.

### Añadido

- Barra flotante «Borrador» para diseñar nodos y conexiones a mano sobre cualquier lienzo sin tocar
  LocalStack, con edición de nombre, subtítulo y tipo en el inspector y guardado local en el
  navegador (#70).
- Controles de reproducción y salto por fila en modo En vivo, pestañas Entrada/Salida en el detalle
  de trazas en vivo y botón Copiar en los mensajes (#66).
- Resaltado del vecindario de conexiones al pasar el ratón o seleccionar un recurso (#68).
- Botón visible en el lienzo para pausar y reanudar el seguimiento en directo (#69).

### Cambiado

- El minimapa queda aislado y el enrutado A* se difiere durante el arrastre de nodos para que mover
  recursos sea más fluido.

### Corregido

- Las conexiones evitan atravesar nodos y separan sus carriles paralelos (#67).
- Arrastrar una caja plegada ya no la despliega por error (#69).
- Red de seguridad ante errores de renderizado en la interfaz y conservación del panel al
  redimensionar.
- Cierre ordenado del servidor en `SIGINT`/`SIGTERM`, endurecimiento de peticiones locales, fin de
  los rebotes de salud con colas espía apagadas y limpieza de servicios tras un reset.

## [0.7.0] - 2026-12-11

Las conexiones dejan de montarse en un nudo: cada una tiene su propio punto en cada lado.

### Cambiado

- Cuando varias conexiones salen o llegan por el mismo lado de un recurso o de una caja plegada,
  cada una tiene su propio punto en ese lado, ordenado hacia su otro extremo para que no se crucen
  al salir. Antes salían todas del centro y se montaban en un nudo. Cada conexión dibuja el punto
  de su salida y de su llegada. Las que traza ELK dentro de una caja siguen juntas desde el centro.

## [0.6.0] - 2026-12-10

Una forma nueva de ver la arquitectura, «Por servicio»: cada servicio en su caja con lo que
publica, las colas que lee y sus DLQ, plegable en una tarjeta para ver primero el mapa de
servicios. Las conexiones salen por el lado que más cerca les queda.

### Añadido

- Vista «Por servicio»: cada servicio en su caja, con subcajas para lo que lo dispara, lo que
  publica, las colas que lee y sus DLQ. Una cola va con quien la lee y su DLQ con ella; lo que no
  es de ningún servicio va a una caja por su dominio. Las cajas se ordenan de quien publica a quien
  lee, y caja y subcaja siguen a sus recursos al moverlos (ADR 0015).
- Sin servicios configurados, «Por servicio» los deduce del nombre de las colas: una cola que nadie
  conocido lee va con el servicio de su primera palabra (`disponibilidad-reservas-queue` es de
  «Disponibilidad»), y su caja lo indica con «deducido del nombre». Cada DLQ queda a la altura de
  su cola (ADR 0015).
- Cajas plegables en «Por servicio» y «Por dominio». Una caja plegada es una tarjeta con lo que
  tiene dentro («3 colas · 3 DLQ»), los mensajes en cola y un aviso si hay mensajes en sus DLQ. Sus
  conexiones se juntan en una línea con su número (×3). Un clic la despliega y «Plegar», en la
  cabecera de cada caja, la vuelve a plegar; también hay «Plegar todo» y «Desplegar todo».
  «Por servicio» empieza con todo plegado y lo plegado se recuerda por proyecto y forma. Un
  mensaje que pasa por una caja plegada la ilumina, y elegir un recurso que está dentro la
  despliega (ADR 0015).

### Cambiado

- Las conexiones salen y entran por el lado que más cerca les queda: si el destino está más abajo
  que a un lado, salen por abajo y entran por arriba; si está detrás, por la izquierda. Antes
  siempre salían por la derecha y entraban por la izquierda, y daban la vuelta. Lo ajustado a
  mano conserva sus lados.

## [0.5.0] - 2026-12-09

La app de escritorio empieza en una pantalla de proyectos recientes, y un proyecto nuevo se
configura con un asistente que lee su carpeta y propone sus servicios y conexiones, sin escribir a
mano el `pulse.config.json`.

### Añadido

- Pantalla de proyectos en la app de escritorio, como la de Visual Studio: al arrancar se ven los
  proyectos recientes (con la carpeta que los contiene, cuándo se abrieron y si tienen
  `pulse.config.json`), «Abrir carpeta…» y la simulación. Se vuelve a ella con el botón Proyectos
  de la barra. Un proyecto se puede quitar de la lista sin tocar su carpeta. El último proyecto
  recordado por versiones anteriores pasa a la lista.
- Asistente de configuración: al abrir un proyecto sin `pulse.config.json`, Pulse analiza su
  carpeta (Spring Boot, Node, docker compose, Terraform) y propone sus servicios con puerto y ruta
  de salud, las llamadas HTTP entre ellos, quién publica en qué tópico y quién consume qué cola, y
  el endpoint y la región de LocalStack. Cada propuesta dice de qué fichero y línea sale. Lo que
  se marca se guarda en Pulse, sin tocar el proyecto; «Exportar a pulse.config.json» lo escribe en
  la raíz y pregunta antes de sustituir uno que ya exista (ADR 0014).

## [0.4.0] - 2026-12-09

Cada proyecto se describe en su `pulse.config.json`, con sus propios servicios y su salud, y el
lienzo se puede ordenar a mano: cajas que siguen a sus recursos, conexiones que rodean lo que hay
en medio y tramos que se arrastran.

### Añadido

- Las cajas de «Por dominio» siguen a sus recursos: al arrastrar uno, la caja crece o encoge
  para envolverlos. Lo que se mueve a mano se recuerda en el navegador, por proyecto y por forma
  de repartir, y «Reordenar» vuelve a la disposición automática.
- Trazador de conexiones propio: al mover un recurso, sus conexiones se vuelven a trazar en
  ángulo recto rodeando los demás recursos, y en «Por dominio» las que van de un dominio a otro
  pasan por los pasillos entre cajas en lugar de atravesarlas.
- Conexiones que se ajustan a mano: con un clic en una conexión aparecen asas en sus tramos de
  en medio, que se arrastran (o se mueven con las flechas) y la conexión sigue en ángulo recto.
  Lo ajustado se recuerda con lo movido; doble clic o Supr en un asa la devuelve al trazado
  automático, y «Reordenar» olvida todo.
- Servicios propios en `pulse.config.json` (`extraNodes`), como los contenedores del proyecto, y
  conexiones que LocalStack no descubre (`extraEdges`), que se pintan discontinuas. Con una URL de
  salud local, el lienzo y el detalle dicen en vivo si el servicio responde, falla o no contesta
  (ADR 0013).
- Configuración por proyecto con `pulse.config.json` en la raíz del proyecto observado: nombre,
  conexión con LocalStack, filtro de recursos por nombre (`include`), dominios fijados a mano
  (`groups`) y dónde está el identificador de correlación en los mensajes (`correlationIdPath`).
  La app de escritorio lo lee al abrir el proyecto y con Recargar; `pnpm dev`, de la carpeta de
  `PULSE_PROJECT`. Un fichero con errores se ignora y se explica en los avisos. Hay un esquema
  JSON para que el editor lo complete (ADR 0013).

## [0.3.2] - 2026-12-08

El modo En vivo aguanta los cortes del backend, «Por dominio» agrupa por el tema de cada flujo y
las versiones se publican solas desde una etiqueta.

### Cambiado

- Se pasa de Gitflow a una sola rama `main`: cada tarea entra con un PR que se fusiona solo al
  pasar la CI. Las versiones salen de una etiqueta `vX.Y.Z`, que compila el instalador de Windows
  y crea la Release de GitHub con las notas de este registro (ADR 0012, #45).

### Corregido

- «Por dominio» agrupa de verdad por tema con UrbanMove: `viajes`, `reservas`, `adquisiciones`
  y `reservations`, en vez de por la primera palabra (`urbanmove`, `disponibilidad`, `ingesta`…).
  El tema sale ahora de cada tópico, bus o programación y lo heredan los recursos que hay detrás.
  Antes salía del grupo conectado entero, y una Lambda que consume de varios temas lo unía todo
  (ADR 0011, #44).
- El modo En vivo ya no se queda congelado en silencio si el backend se cae o se reinicia: el
  canal de eventos se vuelve a abrir solo, y si el corte dura, la cabecera dice «Sin conexión con
  el backend · reintentando» en vez de «Arquitectura descubierta». Para notarlo, el latido del
  canal pasa a ser un evento que el front oye, cada 5 s. Si el backend vuelve mirando otro
  LocalStack (el de por defecto), el front le pide otra vez el elegido (ADR 0008, #43).
- Un fallo de lectura que se repite (por ejemplo, un LocalStack sin CloudWatch Logs) se anota una
  vez en el log del backend, y no cada segundo mientras las demás lecturas van bien (#43).

## [0.3.1] - 2026-12-08

### Corregido

- «Por dominio» ya no se queda con la primera palabra del nombre. Sin etiqueta, los recursos
  conectados toman la palabra que comparten (con UrbanMove: `reservas`, `viajes`,
  `adquisiciones`). La primera palabra solo se usa si no hay un tema claro (ADR 0011).

## [0.3.0] - 2026-12-07

Mejoras de uso tras probar Pulse con una arquitectura real (UrbanMove): ver de nuevo toda la
arquitectura después de una ejecución, dominios en vivo, el contenido de cada recurso y un lienzo
más ordenado.

### Modo En vivo

- Después de ver una ejecución se vuelve a ver toda la arquitectura con «Mostrar todo», con Esc o
  con un clic en una zona vacía del lienzo (#35).
- La vista «Por dominio» ya agrupa los recursos descubiertos en LocalStack. El dominio sale de la
  etiqueta del recurso (`pulse:domain`, `domain` o `Domain`) y, si no la tiene, se deduce de la
  primera palabra del nombre. El detalle indica si es «por su etiqueta» o «deducido del nombre»
  (ADR 0011, #36).
- El detalle de una cola enseña los mensajes que tiene ahora, leídos sin consumirlos y
  refrescados cada dos segundos; el de un tópico, un bus o una Lambda, los últimos que se han
  visto llegar en las ejecuciones. Cada mensaje se despliega con su cuerpo formateado (#37).

### Lienzo

- Conexiones más ordenadas: las que salen de un mismo recurso comparten tronco y se abren al
  llegar, y «Por recorrido» y las cajas de «Por dominio» ya no se cortan en filas, así que ninguna
  conexión vuelve hacia atrás. Las conexiones entre dos dominios van por un solo cable. Con
  UrbanMove, «Por dominio» pasa de 72 a 56 quiebres y «Por recorrido» de 32 a 16 (#38).

## [0.2.0] - 2026-12-07

Cubre el nivel 4 del plan: el recorrido en vivo. Cada mensaje real que pasa por LocalStack se
reconstruye y se anima en el lienzo, sin tocar el proyecto observado.

### Recorrido en vivo

- El backend lee los mensajes de las colas sin consumirlos y reconstruye su recorrido desde los
  sobres de SNS, S3, EventBridge y los destinos de Lambda. Los envía como eventos `trace`,
  agrupados por identificador de correlación, y marca cada salto como visto o deducido (ADR 0010,
  #27).
- El backend lee los logs de las Lambdas en CloudWatch Logs de LocalStack y añade cada invocación
  al recorrido como un salto origen → Lambda, con duración y error. Así se ve lo que una Lambda
  consume al momento. Se lee cada segundo y solo mientras alguien escucha (ADR 0010, #30).
- El modo En vivo anima en el lienzo cada mensaje real al llegar («Seguir en directo») y lista las
  ejecuciones en una vista nueva del panel izquierdo; elegir una la repite. Los saltos deducidos se
  pintan huecos y la tabla los marca como «(deducido)». Los contadores de las colas conviven con la
  animación (#29).
- Colas espía opcionales, apagadas por defecto: un interruptor en «Ejecuciones» crea una cola
  espía por cada tópico SNS y bus de EventBridge para ver lo que no se queda en ninguna cola. Se
  etiquetan y se borran al apagar, al cambiar de conexión y al cerrar (ADR 0010, #31).

### Desarrollo

- Subagentes de Claude Code con Sonnet para el trabajo acotado: explorar, implementar, escribir
  pruebas, comprobar y documentar (#28).

## [0.1.0] - 2026-12-07

Primera versión. Cubre los niveles 1 a 3 del plan: simulación, descubrimiento de la arquitectura
con contadores en vivo, y acciones contra LocalStack.

### Simulación

- Lienzo con React Flow: nodos por tipo de recurso con icono y color, conexiones ortogonales con
  saltos en los cruces, y disposición con ELK por tipo, por recorrido o por dominio (#3, #8, #9,
  #16).
- Escenarios desde ficheros JSON: reproductor con línea de tiempo, paso a paso y tres velocidades.
  El recorrido se destaca y lo demás se atenúa (#3, #15, #16).
- Panel de detalle con la entrada, la salida y los datos de cada recurso, tabla de ejecución y
  resumen del recorrido (#4, #17).
- Es la demo pública: funciona sin backend ni LocalStack (#10).

### Mesa de trabajo

- Barra de actividad, panel izquierdo (escenarios, recursos con buscador, conexión) y panel del
  proyecto (Detalle, Archivos, Logs). Los paneles se pliegan y se redimensionan, con los atajos
  Ctrl+B y Ctrl+Alt+B (#6, #15).
- Revisión de diseño y accesibilidad: contraste, nombres accesibles y relleno del encuadre (#18).

### Modo En vivo

- Descubre la arquitectura en LocalStack sin configurar nada: SNS, SQS (con DLQ), Lambda (con
  orígenes de eventos y destinos), S3 (con notificaciones), EventBridge y Scheduler (#11, #12,
  #14).
- El LocalStack observado se elige en marcha, con prueba de conexión y búsqueda en los puertos
  4566 a 4570 (#13).
- Contadores de las colas en vivo por SSE: mensajes visibles, en proceso y con retraso. La DLQ se
  pone en rojo si tiene mensajes. La arquitectura y el estado de LocalStack se actualizan solos
  (#19).
- Acciones desde el detalle del recurso: publicar en SNS, enviar a SQS, invocar una Lambda (con
  su respuesta y su log), poner un evento en EventBridge y subir un objeto a S3. Solo sobre
  recursos que existen (#20, #21).

### Escritorio

- App para Windows con Electron, cerrada por defecto: sin Node en la ventana, IPC validado con Zod
  y sin navegar fuera de la app. El backend va dentro, en `127.0.0.1` y con un puerto aleatorio
  (#5).
- Pestaña Archivos: el proyecto observado en solo lectura, con resaltado de sintaxis y los valores
  de `.env` ocultos (#7).
- La app sale aunque el backend tarde en cerrarse (#22).

### Seguridad

- Solo habla con LocalStack local: cualquier otro endpoint se rechaza, al arrancar y en marcha.
- La API comprueba `Host` (contra DNS rebinding) y `Origin` (contra CSRF), y solo acepta JSON.
- Sin credenciales en el código: solo el par ficticio `test`/`test`, y solo con un endpoint local.

### Desarrollo

- Monorepo con pnpm: `shared` (modelo en Zod), `server` (Fastify), `web` (React y Vite) y
  `desktop` (Electron) (#1).
- LocalStack en Docker con una arquitectura de ejemplo y `pnpm demo:order` (#2).
- `pnpm check` hace lo mismo que la CI: formato, lint, tipos, pruebas, build y E2E.
- Decisiones documentadas en los ADR 0001 a 0009.

[0.12.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.12.0
[0.11.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.11.0
[0.10.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.10.0
[0.9.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.9.0
[0.8.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.8.0
[0.7.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.7.0
[0.6.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.6.0
[0.5.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.5.0
[0.4.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.4.0
[0.3.2]: https://github.com/YoelRuso/pulse/releases/tag/v0.3.2
[0.3.1]: https://github.com/YoelRuso/pulse/releases/tag/v0.3.1
[0.3.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.3.0
[0.2.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.2.0
[0.1.0]: https://github.com/YoelRuso/pulse/releases/tag/v0.1.0
