# 0012. Una sola rama `main`, con PR que se fusionan solos al pasar la CI

- Estado: aceptada
- Fecha: 2026-12-08
- Sustituye: el modelo de ramas Gitflow de `CLAUDE.md` (sin ADR propio)

## Contexto

Pulse se desarrolló con Gitflow: `main` para las versiones, `develop` para integrar, `feature/*`,
`release/*` y `hotfix/*`. Cada tarea abría un PR contra `develop`, esperaba a la CI y a que el
usuario lo fusionara, y cada versión pedía otra rama y dos fusiones más (a `main` y de vuelta a
`develop`).

Pulse tiene un solo desarrollador. Gitflow resuelve problemas de equipos grandes (varias versiones
en paralelo, integrar el trabajo de mucha gente), y aquí solo añadía esperas: la CI tarda 2 o 3
minutos, pero cada tarea acababa parada hasta que el usuario volvía a fusionar.

## Decisión

1. **Una sola rama larga: `main`.** `develop` se fusiona en `main` y se borra. `main` es la rama
   por defecto del repositorio.
2. **Cada tarea, en una rama corta con su PR contra `main`.** El PR se abre con la fusión
   automática activada: se fusiona solo en cuanto pasa la CI. Las ramas se nombran por tipo
   (`feat/`, `fix/`, `chore/`, `docs/`…) en inglés y en kebab-case.
3. **`main` está protegida:** solo entra lo que pasa el check `check` de la CI. Eso es lo que hace
   seguro que el PR se fusione sin esperar a nadie.
4. **Commits directos a `main` solo para lo mínimo:** una errata o un cambio de documentación que
   no toca código.
5. **Las versiones salen de una etiqueta.** Un PR `chore(release): X.Y.Z` sube la versión de los
   `package.json` y pone fecha a la sección del CHANGELOG. Después se etiqueta ese commit de `main`
   con `vX.Y.Z` y se sube la etiqueta. El workflow `release.yml`:
   - Comprueba que la etiqueta apunta a un commit de `main` y que coincide con la versión de
     `package.json`.
   - Saca las notas de la sección `[X.Y.Z]` del CHANGELOG (falla si no existe).
   - Compila el instalador de Windows en un runner de Windows y crea la Release de GitHub con él.
6. **Un arreglo urgente** es una tarea más: rama corta, PR a `main` y una versión de parche.
7. **La CI corre en los PR, no al entrar en `main`** (cambio del 2026-12-10). Lo que se fusiona ya
   pasó la CI en su PR; repetirla en `main` doblaba la espera de cada cambio (unos 3 minutos más)
   para cubrir un caso raro con un solo desarrollador: dos PR que pasan por separado y se rompen
   juntos. Se puede lanzar a mano desde Actions (`workflow_dispatch`). Si ese caso empieza a
   pasar, la protección de `main` puede exigir que la rama esté al día antes de fusionar.

## Alternativas descartadas

- **Seguir con Gitflow.** Ordenado, pero con un solo desarrollador las esperas no compensan.
- **Todo en commits directos a `main`, sin PR.** Lo más rápido, pero la CI llega tarde: el fallo
  ya está en `main`. El PR con fusión automática cuesta lo mismo y la CI va antes.
- **Fusionar el PR a mano tras la CI.** Es la espera que se quería quitar.
- **Publicar con `release-please` o `changesets`.** Automatizan el CHANGELOG a partir de los
  commits, pero el CHANGELOG de Pulse se escribe a mano y en español. Una etiqueta basta.

## Consecuencias

- Una tarea entra en `main` en cuanto pasa la CI, sin esperar al usuario. El usuario sigue
  pudiendo revisar cualquier PR antes (quitando la fusión automática) o después, en el historial.
- Cada commit de `main` viene de un PR que pasó la CI. Lo que hay en `main` aún sin etiqueta es
  lo «Sin publicar» del CHANGELOG.
- El instalador ya no se compila a mano: sale de la etiqueta, siempre desde una máquina limpia.
- La protección de `main` y la fusión automática son ajustes del repositorio en GitHub, fuera del
  código: si se cambian allí, este flujo deja de ser seguro.
