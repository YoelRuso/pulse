# 0001. Stack y estructura del proyecto

- Estado: aceptada
- Fecha: 2026-12-05

## Contexto

Pulse necesita un lienzo interactivo de nodos y conexiones con animaciones en tiempo real, un
backend que hable con LocalStack (el navegador no debe hacerlo) y un modelo de datos que
compartan ambos. Es un proyecto personal que también servirá de portfolio, así que importan
la claridad del código y poder explicar cada decisión.

## Decisión

- **Monorepo con pnpm workspaces** en tres paquetes: `shared`, `server` y `web`.
- **TypeScript en todo**, para compartir tipos entre el backend y el front.
- **Zod** como fuente de verdad del modelo de datos: valida lo que llega por la red y de él se
  derivan los tipos.
- **Backend:** Node 24 + Fastify + AWS SDK v3. Fastify es rápido, tiene buen soporte de
  TypeScript y permite probar rutas sin abrir puertos (`app.inject`).
- **Front:** React 19 + Vite + Tailwind CSS v4. El lienzo será React Flow (`@xyflow/react`),
  la referencia para editores de nodos.
- **Tiempo real:** SSE. Los eventos solo van del servidor al navegador; las acciones del
  usuario van por REST.
- **Calidad:** ESLint + Prettier + Vitest, y una CI que ejecuta `pnpm check`.

## Alternativas descartadas

- **Vue + Vue Flow o Svelte + Svelte Flow:** válidas, pero React Flow tiene más ecosistema y
  más ejemplos.
- **WebSocket:** más complejo que SSE sin aportar nada mientras el flujo sea de un solo
  sentido.
- **Repositorios separados para el front y el backend:** complican compartir tipos y hacer
  cambios que tocan ambos lados.
- **TypeScript 7:** aún no lo soporta typescript-eslint. Se fija la 6.0 hasta que lo haga.

## Consecuencias

- Un solo `pnpm install` y un solo `pnpm check` para todo el proyecto.
- `shared` se consume como código fuente, sin build: Vite lo compila en el front y tsup lo
  empaqueta en el backend.
- Cambiar el modelo de datos rompe los tipos en ambos lados a la vez, que es lo que se busca.
