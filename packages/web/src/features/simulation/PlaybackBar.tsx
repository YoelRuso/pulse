import type { Scenario } from '@pulse/shared';
import type { Dispatch } from 'react';
import { PlaybackBar as SharedPlaybackBar } from '../playback/PlaybackBar.js';
import type { PlayerAction, PlayerState } from '../playback/player.js';

export function PlaybackBar({
  scenario,
  state,
  dispatch,
  labelOf,
}: {
  scenario: Scenario;
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
  labelOf: (id: string) => string;
}) {
  return (
    <SharedPlaybackBar
      title={scenario.name}
      correlationId={scenario.correlationId}
      steps={scenario.steps}
      state={state}
      dispatch={dispatch}
      labelOf={labelOf}
    />
  );
}
