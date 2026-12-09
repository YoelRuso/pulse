// Caja de un dominio en la disposición «Por dominio». Es solo fondo: no se selecciona, no se
// arrastra y deja pasar los clics al lienzo; los recursos van encima, como nodos normales. La
// cabecera dice el dominio y cuántos recursos tiene, para leer la arquitectura de un vistazo.
import type { Node, NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { Margin } from './groupBoxes.js';
import { GROUP_LABEL_SPACE } from './layout.js';

export type DomainNodeType = Node<
  {
    label: string;
    count: number;
    /** Hueco entre los recursos y el borde: con él se reajusta al moverlos (`groupBoxes.ts`). */
    margin: Margin;
  },
  'domain'
>;

function DomainNodeComponent({ data }: NodeProps<DomainNodeType>) {
  return (
    <div className="h-full w-full rounded-xl border border-[#525c69] bg-soft/[0.035]">
      <div
        className="flex items-center gap-2 rounded-t-xl border-b border-[#525c69]/70 bg-soft/[0.06] px-4"
        style={{ height: GROUP_LABEL_SPACE - 12 }}
      >
        <p className="truncate text-xs font-semibold tracking-wide text-soft uppercase">
          {data.label}
        </p>
        <span className="shrink-0 rounded-full bg-canvas/70 px-2 py-px font-mono text-[10px] text-muted">
          {data.count} {data.count === 1 ? 'recurso' : 'recursos'}
        </span>
      </div>
    </div>
  );
}

export const DomainNode = memo(DomainNodeComponent);
