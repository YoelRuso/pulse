# 0021. La app de escritorio recuerda su puerto

- Estado: aceptada
- Fecha: 2027-01-01

## Contexto

El front guarda sus preferencias en `localStorage`: el modo, la conexión elegida, los paneles, la disposición
del lienzo, los borradores y lo último escrito en cada acción. El navegador las separa por origen, es decir,
por dirección y puerto. La app de escritorio escuchaba en un puerto aleatorio (ADR 0004), así que cada arranque
era un origen nuevo y las preferencias se perdían al cerrar.

## Decisión

1. **El puerto se elige una vez y se recuerda** en `userData/port.json` (`port.ts`). Con el mismo origen,
   `localStorage` funciona sin cambiar el front. Corrige el puerto aleatorio del ADR 0004; lo demás sigue igual.
2. **Se elige al azar entre 20000 y 32000**, fuera de lo que Linux y Windows reparten solos. No es uno fijo para
   todos: así no choca siempre con el mismo programa.
3. **Si está ocupado o reservado, o el fichero no se puede leer, se usa otro solo esa vez.** El guardado no se toca: ese día faltan las
   preferencias, pero vuelven cuando el puerto queda libre. Cambiarlo las perdería para siempre.
4. **La seguridad no cambia.** Se escucha solo en `127.0.0.1`, con `Host` y `Origin` locales. La ventana carga la
   dirección cuando el backend ya tiene el puerto, así que nunca abre lo que sirva otro programa en él.
5. **Las E2E usan su propia carpeta de datos** (`PULSE_E2E_DATA`, solo sin empaquetar), para que una ejecución no
   cambie la siguiente.

## Alternativas descartadas

- **Guardar las preferencias en un fichero por IPC:** no depende del puerto, pero obliga a cambiar cada almacén y
  a cargarlos antes de pintar, para evitar un caso raro.
- **Un protocolo propio (`app://`):** da un origen fijo, pero hay que rehacer cómo llega la ventana a `/api`, el
  canal de eventos y las defensas de origen.

## Consecuencias

- Lo guardado con los puertos anteriores no se recupera: al actualizar se empieza de cero una última vez.
- Si otro programa ocupa el puerto siempre, las preferencias no se recuerdan. Borrar `port.json` elige otro.
- La disposición del lienzo va por nombre de proyecto: dos carpetas que se llaman igual la comparten, y ahora
  también entre arranques. Se distinguen con `name` en `pulse.config.json`.
- Lo último escrito en cada acción queda en el disco entre arranques, sin cifrar, en la carpeta de datos del
  usuario. Ya pasaba en el navegador.
