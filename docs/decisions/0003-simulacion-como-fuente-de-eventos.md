# 0003. La simulación es una fuente de eventos más

- Estado: aceptada
- Fecha: 2026-12-05

## Contexto

El primer nivel del MVP es el modo simulación: recorridos de ejemplo (los escenarios de
UrbanMove) que se reproducen en el lienzo sin LocalStack. Es también la demo pública del
portfolio. Más adelante llegará el modo en vivo, que recibirá los saltos reales del backend.

Si el lienzo supiera de escenarios, pasos y temporizadores, el modo en vivo obligaría a
rehacerlo.

## Decisión

- **El lienzo solo lee una traza de saltos** (`Hop` de `@pulse/shared`) desde un almacén
  Zustand (`store/flow.ts`): los saltos completados y el que está en curso. A partir de ella se
  calculan, con funciones puras (`store/trace.ts`), los contadores de cada nodo, qué nodo está
  trabajando y el estado de cada conexión.
- **El reproductor de escenarios es una fuente más.** Su lógica (ejecutar, pausar, paso a
  paso, limpiar, velocidad) es un reducer puro (`features/simulation/player.ts`), probado sin
  React ni temporizadores. Un hook (`usePlayer`) pone los temporizadores y escribe la traza en
  el almacén. El modo en vivo escribirá en el mismo almacén.
- **Selectores por nodo y por conexión:** cada componente se suscribe solo a su trozo del
  almacén, y los contadores que no cambian conservan su objeto, así un salto no re-renderiza
  todo el grafo.
- **La animación del mensaje es SVG `<animateMotion>`** sobre la curva de la conexión: la mueve
  el navegador, sin un render de React por fotograma. Con `prefers-reduced-motion` no se pinta
  el punto, solo la conexión resaltada.
- **Disposición con ELK** en un Web Worker, en capas de izquierda a derecha y con una columna
  fija por tipo de recurso (aplicaciones, servicios, tópicos, colas, Lambdas, almacenamiento),
  para que cualquier proyecto se lea igual. Todavía no se guardan posiciones.

## Consecuencias

- El modo en vivo solo tiene que traducir lo que llegue del backend a `Hop` y escribirlo en el
  almacén; el lienzo no cambia.
- Los escenarios son datos (`fixtures/urbanmove.json`, validado con Zod), no código: añadir uno
  no toca componentes.
- Hoy el reproductor vuelve a escribir la traza completa en cada paso. Con pocas decenas de
  saltos es despreciable; si el modo en vivo trae miles, el almacén tendrá que aceptar saltos
  sueltos.
