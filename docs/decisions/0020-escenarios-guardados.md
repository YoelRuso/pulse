# 0020. Escenarios guardados

- Estado: aceptada
- Fecha: 2027-01-01

## Contexto

Las acciones (ADR 0009) se lanzan de una en una desde el detalle de un recurso. Para repetir una prueba
(«un pedido que falla») hay que volver a buscar el recurso y el mensaje, y cambiar a mano el identificador
de correlación para no mezclarla con la anterior. El diseño ya preveía secuencias con nombre y el ADR 0013
les reservó el campo `scenarios`.

## Decisión

1. **Un escenario es una lista de acciones del ADR 0009**, con las mismas reglas. No hay pasos de otro tipo.
   En el código se llama `SavedScenario`: `Scenario` es el recorrido de ejemplo de la simulación.
2. **Se definen en `pulse.config.json`** (`scenarios`), con su proyecto y versionados con él. Como mucho 50,
   de 20 pasos. El mensaje se puede escribir como JSON, sin escapar comillas.
3. **El destino se escribe por nombre o por ARN** y se busca en la arquitectura descubierta, solo entre los
   recursos del tipo de la acción. Si falta, o el nombre lo llevan dos, el escenario lo dice y no se puede
   lanzar: no se adivina.
4. **Plantillas mínimas:** `{{runId}}` (el mismo en toda la ejecución, para la correlación), `{{uuid}}` (nuevo
   cada vez) y `{{now}}`. Cualquier otra cosa entre llaves se envía tal cual.
5. **Las reglas se comprueban al leer el fichero**, con valores de muestra. Así un mensaje que no vale se ve al
   abrir el proyecto y no a mitad de una ejecución. Como con el resto de campos, un error invalida el fichero.
6. **Lanza el front, paso a paso, por `POST /api/actions/run`.** No hay una ruta nueva: cada paso pasa por las
   defensas que ya existen, incluida la de buscar el destino en LocalStack antes de actuar. El backend no
   guarda ninguna ejecución.
7. **Se para en el primer fallo.** Una Lambda que devuelve un error cuenta como fallo.
8. **Solo cuando el usuario pulsa Lanzar**, y de uno en uno. Se puede detener: la acción en curso termina,
   porque LocalStack ya la ha recibido, y no se lanza la siguiente. Cambiar de conexión o de proyecto también lo
   detiene. Como el front puede enterarse tarde de un cambio (Recargar, otro proyecto), cada paso lleva la
   conexión con la que se lanzó y el backend responde 409 si ya mira otra: un paso no acaba en otro LocalStack.

9. **El usuario también guarda los suyos desde la app**, con «Guardar en un escenario…» debajo del formulario
   de cada acción.
   - Viven en `userData/project-scenarios/<id>.json`, aparte de la configuración, y se listan en «Tuyos». Así se
     pueden guardar aunque el proyecto tenga su propio fichero, que no se toca (regla 4). No hay dos verdades,
     como evita el ADR 0014: son listas que se suman, no valores que compiten.
   - Dos canales IPC, `project:scenarios` y `project:save-scenarios`. El segundo recibe la lista entera, validada
     con Zod, y el id opaco del proyecto: si ya se ha abierto otro, no guarda nada.
   - Un fichero guardado que no se entiende no se sustituye: se avisa y no se guarda encima.
   - «Copiar JSON» los lleva a `pulse.config.json`. En el navegador (`pnpm dev`), que no tiene carpeta de datos,
     el formulario ofrece copiar el paso.

## Alternativas descartadas

- **Guardarlos en `localStorage`:** va por origen, y si el puerto de la app está ocupado la ventana sale de otro
  (ADR 0021): ese día no los encontraría.
- **Añadirlos a `pulse.config.json` desde la app:** sería una segunda escritura en el proyecto observado, y
  reescribir un fichero hecho a mano cambia su formato.

- **Ejecutarlos en el backend:** sobreviviría a cerrar la ventana, pero Pulse seguiría mandando mensajes sin
  nadie mirando, y habría que guardar y contar su estado.
- **Un lenguaje de plantillas completo** (variables, resultados de pasos anteriores): es una herramienta de
  pruebas entera. Con un identificador por ejecución basta para reconocer lo que se ha lanzado.
- **Seguir aunque un paso falle:** los siguientes suelen depender de él, y el fallo quedaría escondido.

## Consecuencias

- «Lanzado» no es «procesado»: un paso está hecho cuando LocalStack acepta el mensaje. Lo que pasa después se ve
  en el lienzo. Para dejar tiempo entre pasos está `waitMs`.
- Cerrar la ventana a mitad deja el escenario a medias.
- La vista «Escenarios» solo sale en vivo si hay alguno, del proyecto o del usuario.
- Los del usuario no se comparten solos: para versionarlos hay que llevarlos a `pulse.config.json`.
- Un escenario se guarda con las esperas que tenga, pero `waitMs` y los mensajes solo se cambian en el
  fichero o volviendo a guardar el paso.
