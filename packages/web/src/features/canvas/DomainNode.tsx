// Caja de un dominio en la disposición «Por dominio». Es solo fondo: no se selecciona, no se
// arrastra y deja pasar los clics al lienzo; los recursos van encima, como nodos normales. La
// cabecera dice el dominio y cuántos recursos tiene, para leer la arquitectura de un vistazo.
import type { Node, NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { Margin } from './groupBoxes.js';
import { GROUP_LABEL_SPACE, SECTION_LABEL_SPACE } from './layout.js';

export type DomainNodeType = Node<
  {
    label: string;
    count: number;
    /** Aclaración junto al nombre: un servicio deducido del nombre de sus colas. */
    note?: string | undefined;
    /** Subcaja de «Por servicio» (Publica, Colas, DLQ…): dentro de la caja de su servicio. */
    section: boolean;
    /** Zona de «Por eventos»: el nombre va sobre el borde, para no quitar sitio a las flechas. */
    zone?: boolean | undefined;
    /** Dónde empieza ese nombre. */
    labelLeft?: number | undefined;
    /** Pliega la caja en una tarjeta (`collapse.ts`); solo en las cajas de primer nivel. */
    onFold?: (() => void) | undefined;
    /** Hueco entre los recursos y el borde: con él se reajusta al moverlos (`groupBoxes.ts`). */
    margin: Margin;
  },
  'domain'
>;

function DomainNodeComponent({ data }: NodeProps<DomainNodeType>) {
  if (data.zone) {
    return (
      <div className="relative h-full w-full rounded-2xl border border-[#525c69] bg-soft/[0.035]">
        <p
          className="absolute -top-[11px] flex items-center gap-2 rounded-md bg-canvas px-2 text-[13px] leading-[22px] font-semibold whitespace-nowrap text-ink"
          style={{ left: data.labelLeft }}
        >
          {data.label}
          <span className="font-mono text-[10px] font-normal text-muted">{data.count}</span>
        </p>
      </div>
    );
  }
  if (data.section) {
    // Más discreta que la caja: solo marca qué es cada columna.
    return (
      <div className="h-full w-full rounded-lg border border-dashed border-[#525c69]/80">
        <p
          className="flex items-center px-3 text-[10px] font-semibold tracking-wide text-muted uppercase"
          style={{ height: SECTION_LABEL_SPACE - 4 }}
        >
          {data.label}
        </p>
      </div>
    );
  }
  return (
    <div className="h-full w-full rounded-xl border border-[#525c69] bg-soft/[0.035]">
      <div
        className="flex items-center gap-2 rounded-t-xl border-b border-[#525c69]/70 bg-soft/[0.06] px-4"
        style={{ height: GROUP_LABEL_SPACE - 12 }}
      >
        <p className="min-w-0 shrink truncate text-xs font-semibold tracking-wide text-soft uppercase">
          {data.label}
        </p>
        <span className="shrink-0 rounded-full bg-canvas/70 px-2 py-px font-mono text-[10px] text-muted">
          {data.count} {data.count === 1 ? 'recurso' : 'recursos'}
        </span>
        {data.note && (
          <span
            // Es lo primero que se corta: el nombre importa más.
            className="min-w-0 shrink-[2] truncate text-[10px] text-muted italic"
            title="No está configurado: se deduce del nombre de sus colas"
          >
            {data.note}
          </span>
        )}
        {data.onFold && (
          <button
            type="button"
            // La caja deja pasar los clics al lienzo; el botón no.
            className="nodrag nopan pointer-events-auto ml-auto shrink-0 rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-soft/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={`Plegar ${data.label}`}
            title="Plegar en una tarjeta"
            onClick={(e) => {
              e.stopPropagation();
              data.onFold?.();
            }}
          >
            − Plegar
          </button>
        )}
      </div>
    </div>
  );
}

export const DomainNode = memo(DomainNodeComponent);
