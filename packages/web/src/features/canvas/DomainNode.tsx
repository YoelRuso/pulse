// Caja de un dominio en la disposición «Por dominio». Es solo fondo: no se selecciona, no se
// arrastra y deja pasar los clics al lienzo; los recursos van encima, como nodos normales.
import type { Node, NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { GROUP_LABEL_SPACE } from './layout.js';

export type DomainNodeType = Node<{ label: string }, 'domain'>;

function DomainNodeComponent({ data }: NodeProps<DomainNodeType>) {
  return (
    <div className="h-full w-full rounded-xl border border-dashed border-soft/40 bg-soft/[0.04]">
      <p
        className="truncate px-4 text-xs font-semibold tracking-wide text-muted uppercase"
        style={{ lineHeight: `${GROUP_LABEL_SPACE}px` }}
      >
        {data.label}
      </p>
    </div>
  );
}

export const DomainNode = memo(DomainNodeComponent);
