# Seguridad

## Avisar de un fallo

No abras una issue pública. Usa el
[aviso privado de GitHub](https://github.com/YoelRuso/pulse/security/advisories/new) y cuenta cómo se
reproduce y qué consecuencias tiene. Pulse lo mantiene una persona: intentaré responder en una
semana.

Solo se corrige la última versión publicada.

## Qué protege Pulse

- El backend escucha solo en `127.0.0.1`, rechaza cualquier `Host` que no sea local y solo acepta
  direcciones locales de LocalStack. Lo que cambia algo exige además un `Origin` local.
- La ventana no tiene acceso a Node. Lee la carpeta que eliges a través de canales validados, sin
  salir de ella, y los valores de los `.env` llegan ocultos.

Interesa sobre todo cualquier forma de saltarse esto: que una web lance acciones, que se lea fuera de
la carpeta elegida, que se filtre una clave o que Pulse se conecte a algo que no es local
ni la búsqueda de versiones en GitHub.

## Descargas

Los instaladores oficiales están solo en
[Releases](https://github.com/YoelRuso/pulse/releases). Los compila GitHub Actions a partir de este
código, y todavía no están firmados. Al actualizarse, la app comprueba que lo descargado coincide con
el sha512 publicado en la Release.
