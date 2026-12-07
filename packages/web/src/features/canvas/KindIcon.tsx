// Icono de cada tipo de recurso: trazos propios y sencillos (no los iconos oficiales de AWS), para
// reconocer el tipo sin leer. Decorativo: el tipo lo anuncia el nodo o la lista.
import type { NodeKind } from '@pulse/shared';
import type { ReactNode } from 'react';

const PATHS: Record<NodeKind, ReactNode> = {
  // Pantalla.
  app: (
    <>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
      <path d="M7 16.5h6M10 13.5v3" />
    </>
  ),
  // Cubo: un servicio desplegado.
  container: (
    <>
      <path d="M10 2.5l6.5 3.75v7.5L10 17.5l-6.5-3.75v-7.5z" />
      <path d="M3.5 6.25L10 10l6.5-3.75M10 10v7.5" />
    </>
  ),
  // Puerta de entrada con flechas que entran.
  apigateway: (
    <>
      <path d="M12 3.5h3.5v13H12" />
      <path d="M3 7h6M6.5 4.5L9 7l-2.5 2.5M3 13h6M6.5 10.5L9 13l-2.5 2.5" />
    </>
  ),
  // Difusión: un punto que emite a todos.
  topic: (
    <>
      <circle cx="10" cy="10" r="1.6" fill="currentColor" />
      <path d="M6.5 6.5a5 5 0 000 7M13.5 6.5a5 5 0 010 7M4 4a8.5 8.5 0 000 12M16 4a8.5 8.5 0 010 12" />
    </>
  ),
  // Bus: una línea troncal con ramales.
  eventbus: (
    <>
      <path d="M2.5 10h15" />
      <path d="M6 10V5.5M10 10v4.5M14 10V5.5" />
      <circle cx="6" cy="4.5" r="1.3" />
      <circle cx="10" cy="15.5" r="1.3" />
      <circle cx="14" cy="4.5" r="1.3" />
    </>
  ),
  // Reloj.
  schedule: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.8 1.8" />
    </>
  ),
  // Mensajes en fila.
  queue: (
    <>
      <rect x="2.5" y="6.5" width="3.5" height="7" rx="0.8" />
      <rect x="8.25" y="6.5" width="3.5" height="7" rx="0.8" />
      <rect x="14" y="6.5" width="3.5" height="7" rx="0.8" />
    </>
  ),
  // Flujo continuo.
  stream: <path d="M2.5 7c2.5-2 5-2 7.5 0s5 2 7.5 0M2.5 13c2.5-2 5-2 7.5 0s5 2 7.5 0" />,
  // Lambda.
  lambda: <path d="M5 3.5h2.5l7 13M10.5 9L6 16.5" />,
  // Estados enlazados.
  statemachine: (
    <>
      <rect x="2.5" y="3" width="5" height="4" rx="1" />
      <rect x="12.5" y="3" width="5" height="4" rx="1" />
      <rect x="7.5" y="13" width="5" height="4" rx="1" />
      <path d="M7.5 5h5M15 7v3.5h-5V13M5 7v3.5h5" />
    </>
  ),
  // Cubo de almacenamiento.
  bucket: (
    <>
      <ellipse cx="10" cy="5" rx="6.5" ry="2" />
      <path d="M3.5 5l1.6 10.2c.2 1.3 2.4 2.3 4.9 2.3s4.7-1 4.9-2.3L16.5 5" />
    </>
  ),
  // Tabla.
  table: (
    <>
      <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
      <path d="M2.5 8h15M2.5 12.25h15M8 8v8.5" />
    </>
  ),
  // Nube: algo de AWS que aún no se distingue.
  other: <path d="M6 15.5h8.5a3.5 3.5 0 00.4-7A5 5 0 005.3 7.8 3.9 3.9 0 006 15.5z" />,
};

export function KindIcon({ kind, size = 18 }: { kind: NodeKind; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[kind]}
    </svg>
  );
}
