# 0018. La web, en GitHub Pages y con descarga directa

- Estado: aceptada
- Fecha: 2026-12-25

## Contexto

Pulse es público (ADR 0016) y necesita una página que explique qué hace y de la que se pueda descargar.
El README lo cuenta, pero la descarga pasa por la lista de ficheros de una Release, donde hay que saber
cuál es el tuyo.

## Decisión

1. **`packages/site`, publicada en GitHub Pages** (`/` en español y `/en/` en inglés). El
   HTML sale completo al compilar: se lee y se descarga sin JavaScript.
2. **Los botones enlazan al fichero del instalador.** El nombre lleva la versión, así que la dirección se
   resuelve al compilar, con la última Release según la API de GitHub. Si le falta un instalador, la
   compilación falla y se queda la web anterior.
3. **La publica `site.yml`** cuando cambia en `main` y cuando «Publicación» termina bien. Va enganchado a
   ese workflow (`workflow_run`) porque una Release creada con el token de otro workflow no lanza el evento
   `release`.
4. **La imagen para compartir se sube al repositorio**, una por idioma. Sale de la propia portada con
   `pnpm --filter @pulse/site og`, a mano cuando esta cambia.

## Alternativas descartadas

- **Preguntar a la API de GitHub desde el navegador.** Siempre al día, pero sin JavaScript no funciona,
  tiene límite de peticiones y añade una conexión a quien solo mira la página.
- **Instaladores sin versión en el nombre**, para usar `releases/latest/download/…`. No haría falta
  republicar, pero cambia los nombres que ya buscan las apps instaladas (ADR 0017).
- **Sacar la versión del `package.json`.** Sube en el PR de la versión, minutos antes de que existan los
  instaladores: los botones estarían rotos ese rato.

## Consecuencias

- Entre que sale una versión y se republica la web pasan un par de minutos en los que los botones
  descargan la anterior, que sigue existiendo.
- Si se borra o se cambia una Release a mano, hay que lanzar `site.yml` desde Actions.
- GitHub Pages, con «GitHub Actions» como origen, es un ajuste del repositorio, fuera del código. También
  el dominio, `pulse.joelmorera.dev`: `site.yml` lo lee al compilar y, si se cambia, hay que lanzarlo a mano.
