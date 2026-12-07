// Datos del modo simulación. Se validan con Zod como cualquier dato que entra desde un fichero.
import { SimulationFixture } from '@pulse/shared';
import raw from './fixtures/urbanmove.json';

export const urbanMove: SimulationFixture = SimulationFixture.parse(raw);
