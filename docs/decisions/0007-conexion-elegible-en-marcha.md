# 0007. La conexión con LocalStack se elige en marcha

- Estado: aceptada
- Fecha: 2026-12-07

## Contexto

Hasta ahora el LocalStack observado se fijaba al arrancar con `PULSE_ENDPOINT` y `AWS_REGION`.
Para usar Pulse con cualquier proyecto hay que poder cambiar de LocalStack sin reiniciar: otro
puerto, otra región o una segunda instancia. La app de escritorio no tiene `.env`, así que sin
esto solo vería `localhost:4566`.

Cambiar la conexión es la primera petición de la API que **cambia estado** en el backend. El
backend escucha en `127.0.0.1`, pero cualquier web abierta en el navegador del usuario puede
mandarle peticiones (CSRF).

## Decisión

- **El backend guarda la conexión activa en memoria.** Empieza con la configuración del entorno y
  se cambia con `PUT /api/connection`. El descubrimiento rehace sus clientes del SDK solo cuando
  la conexión cambia.
- **La misma regla que al arrancar.** `parseLocalEndpoint` (en `config.ts`) solo acepta http o
  https, sin usuario, hacia `localhost`, `127.0.0.1`, `[::1]` o `localstack`, y guarda solo el
  origen. La región se valida con el esquema `Connection` de `shared`.
- **Probar y buscar antes de conectar:**
  - `POST /api/connection/test` consulta `/_localstack/health` de un endpoint local y devuelve
    su versión y sus servicios activos.
  - `GET /api/connection/detect` hace lo mismo con los puertos 4566 a 4570 de `localhost`.
- **El front recuerda la elección** (`savedConnection` en `localStorage`). Al entrar en vivo se la
  vuelve a pedir al backend antes de descubrir. Así la app de escritorio, que arranca con la
  conexión por defecto, sigue mirando el LocalStack elegido.
- **Contra CSRF**, el backend rechaza con 403 toda petición que cambie algo (no GET, HEAD ni
  OPTIONS) cuyo `Origin` no sea local. A eso se suman tres defensas que ya existían:
  - La comprobación de `Host`, contra DNS rebinding.
  - La falta de cabeceras CORS: el navegador hace una comprobación previa para un `PUT` con JSON
    y, sin CORS, no la supera.
  - El parser JSON de Fastify, que no acepta los tipos de contenido de un formulario.

## Alternativas descartadas

- **Reiniciar el backend con otras variables:** obliga a salir de la app para algo que se hace a
  menudo.
- **Guardar la conexión en el backend (fichero):** sería el único estado en disco del backend, y
  el front ya guarda sus preferencias en `localStorage`.
- **Detectar LocalStack por la API de Docker:** más preciso, pero leer el socket de Docker es
  delicado. Queda para cuando lleguen los contenedores propios.
- **Guardar una conexión por proyecto:** el escritorio todavía no abre proyectos. Se guarda la
  última y se revisará con `pulse.config.json`.

## Consecuencias

- Quien pueda llamar al backend (procesos locales y el front de Pulse) puede apuntarlo a otro
  puerto de este equipo. El backend solo le mandaría peticiones de AWS firmadas con las
  credenciales ficticias, igual que antes.
- La detección no ve un LocalStack publicado fuera de los puertos 4566 a 4570. En ese caso se
  escribe el endpoint a mano.
- Si dos ventanas de Pulse usan el mismo backend, comparten la conexión activa.
