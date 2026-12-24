# 0014. Asistente de configuración: guardado en Pulse y exportación al proyecto

- Estado: aceptada
- Fecha: 2026-12-09

## Contexto

`pulse.config.json` (ADR 0013) hace que el lienzo enseñe los servicios propios, su salud y las
conexiones que LocalStack no ve. Pero escribirlo a mano exige conocer el esquema y repasar el
código del proyecto para saber puertos, rutas de salud y quién llama a quién. Casi todo eso ya está
en la carpeta: en el `pom.xml`, en `application.properties`, en el `docker-compose.yml`.

Además, no todos los proyectos quieren un fichero de Pulse en su repositorio, y la regla 4 dice que
leer no cambia nada del proyecto observado.

## Decisión

1. **Un analizador de solo lectura en el proceso principal** (`analyze/`). Recorre la carpeta con
   `ProjectAccess`, con las mismas guardas que la pestaña Archivos:
   - no sale de la carpeta elegida;
   - los `.env` se descartan y las claves no se leen;
   - solo lee ficheros de configuración y, si hay servicios Spring, la documentación (punto 6);
   - se salta dependencias y compilados;
   - tiene límites de tamaño.

   Propone servicios, puertos, salud, conexiones, endpoint y región. Cada propuesta lleva el
   fichero y la línea de donde sale. Lo que no se puede saber se deja vacío: nunca se inventa.

2. **Un asistente que enseña la propuesta antes de usarla.** El usuario marca, corrige y guarda. Al
   abrir un proyecto sin ninguna configuración se ofrece solo; se vuelve a él con «Configurar…» en
   la pantalla de proyectos.
3. **Lo guardado vive en Pulse**, en `userData/project-configs/<id>.json`. El id es el mismo hash de
   la ruta que usan los recientes. Pasa por el mismo esquema y la misma regla del endpoint local
   que un fichero del proyecto. **El `pulse.config.json` del proyecto siempre manda**, aunque tenga
   errores: no hay dos fuentes a la vez. Con él, el asistente no guarda nada y lo explica.
4. **Exportar es la única escritura en el proyecto observado.** Es una excepción explícita a la
   regla 4, con estos límites:
   - Solo ocurre cuando el usuario pulsa «Exportar a pulse.config.json».
   - Solo escribe ese fichero y solo en la raíz. La ventana no elige ni el nombre ni la ruta, y el
     contenido es lo que ya está guardado en Pulse, validado otra vez.
   - Si ya existe, no se toca. El canal responde `exists` y la ventana pregunta antes de
     sustituirlo. Al crearlo se usa `wx`, así que no se pisa uno que aparezca entre medias.
   - No escribe a través de un enlace simbólico ni sobre algo que no sea un fichero normal.
5. **Tres canales nuevos**, con la comprobación de remitente de siempre:
   - `project:config` devuelve el estado.
   - `project:save-config` recibe un `ProjectConfig` validado con Zod.
   - `project:export-config` solo recibe un booleano, que indica si se sustituye el fichero.

   El resultado del análisis también se valida con el esquema antes de salir del proceso
   principal.

6. **El puerto, también de la documentación** (añadido el 2026-12-24). Muchos servicios no fijan
   `server.port`: lo reciben al arrancar, y solo está escrito en el comando de un README. Sin puerto
   no hay URL de salud, y el servicio queda sin comprobar.
   - Solo cuentan los comandos de los bloques de consola de los `.md` que arrancan un servicio Spring
     (Maven, Gradle o su `.jar`) en su propia carpeta, con `--server.port`, `-Dserver.port` o
     `SERVER_PORT`. Lo que no se entiende entero (contenedores, subconsolas, otros módulos) no cuenta:
     un puerto equivocado es peor que ninguno.
   - Es el último recurso: el código, la configuración y el compose mandan, porque un documento
     puede estar viejo.
   - Si dos documentos dan puertos distintos, se deja vacío.
   - La prueba enseña solo el trozo del puerto, no la línea entera: ahí puede haber una clave.
   - Los `.md` tienen su propio límite de lectura, para no dejar sin leer la configuración.

   Si aun así falta el puerto, el asistente lo avisa junto al servicio.

## Consecuencias

- Un proyecto se configura en segundos sin tocar su repositorio. Quien quiera versionar la
  configuración la exporta.
- El análisis es heurístico: Spring Boot, Node, docker compose y Terraform. Otros stacks salen
  vacíos y se pueden completar a mano o con un fichero.
- Hay una escritura en el disco del proyecto. Por eso está acotada a un fichero, en un canal que
  no acepta rutas, y siempre a petición del usuario.
- Lo guardado no se borra al quitar el proyecto de recientes. Si se vuelve a abrir, sigue ahí.
