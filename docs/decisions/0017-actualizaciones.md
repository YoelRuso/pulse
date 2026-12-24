# 0017. Actualizaciones desde la app, a petición

- Estado: aceptada
- Fecha: 2026-12-24

## Contexto

Hasta ahora, actualizar Pulse era volver a GitHub, descargar el instalador y ejecutarlo. Nadie se
enteraba de que había una versión nueva. Con el repositorio público (ADR 0016), la app puede mirar las
Releases sin token ni servidor propio.

## Decisión

1. **`electron-updater` con las Releases de GitHub.** `electron-builder` escribe en el paquete dónde se
   buscan (`app-update.yml`) y genera `latest.yml` y `latest-linux.yml`, con la última versión y el
   sha512 de su instalador. `release.yml` los sube, y publica la Release cuando está completa.
2. **Cada paso se pide.** «Acerca de Pulse» busca, descarga y reinicia para instalar, siempre con un
   botón. Nada se descarga solo ni se instala al salir.
3. **Lo único automático es preguntar cuál es la última versión al abrir**, y se puede apagar. Si la
   hay, se ve un punto en la barra de actividad y una línea en la pantalla de proyectos. Sin conexión no
   se dice nada.
4. **Lo hace el proceso principal.** La ventana pide pasos por canales IPC sin argumentos (salvo el
   interruptor) y recibe un estado: no elige de dónde se descarga ni qué se instala. Las notas de la
   versión le llegan como texto, no como HTML.
5. **No se identifica la instalación.** `electron-updater` manda por defecto un identificador fijo para
   los despliegues graduales; Pulse lo sustituye por un valor igual para todos.

6. **En Linux el `.deb` lo instala Pulse** con `pkexec apt-get install`, y no `electron-updater`: este,
   si se cancela la contraseña, pide otra para `apt-get install -f` y da por buena una instalación que
   no ha ocurrido. En Windows sí lo hace él, con el backend ya cerrado para que se borren las colas
   espía.
7. **Se apunta cada intento.** En Windows el instalador corre con Pulse cerrado. Si no termina (por
   ejemplo, si se rechaza el permiso), Pulse lo dice la próxima vez que se abre.

## Alternativas descartadas

- **Descargar en segundo plano e instalar al salir**, como viene de fábrica. Pulse promete no hacer nada
  sin que se pida, y en Linux saldría un diálogo de contraseña sin contexto.
- **Un repositorio APT propio.** Integra con el gestor de actualizaciones de Linux, pero hay que
  mantener un servidor y una clave de firma, y no sirve para Windows.
- **Solo avisar y abrir la página de descargas.** Más simple, pero deja el trabajo a medias.

## Consecuencias

- Es la única conexión de Pulse a internet. La regla «solo local» sigue valiendo para el backend, que
  solo habla con LocalStack.
- El sha512 protege de una descarga dañada, no de una cuenta de GitHub comprometida: para eso hace falta
  firmar los instaladores, que siguen sin firma (ADR 0004).
- En Linux, instalar pide la contraseña del sistema.
- Las versiones hasta la 0.9.0 no saben actualizarse: hay que instalar a mano la primera que lo trae.
- El nombre del instalador de Windows ya no lleva espacios (`Pulse-Setup-X.Y.Z.exe`): GitHub los cambia y
  la app no lo encontraría.
