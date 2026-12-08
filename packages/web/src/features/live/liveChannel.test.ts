import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOST_AFTER_MS,
  RETRY_MS,
  SILENT_AFTER_MS,
  watchChannel,
  type ChannelHandlers,
  type ChannelStatus,
  type OpenChannel,
} from './liveChannel.js';

/** Un canal falso: guarda cada apertura para que la prueba decida qué le pasa. */
function fakeChannel() {
  const opened: { handlers: ChannelHandlers; closed: boolean }[] = [];
  const open: OpenChannel = (handlers) => {
    const entry = { handlers, closed: false };
    opened.push(entry);
    return { close: () => (entry.closed = true) };
  };
  const last = () => opened.at(-1)!;
  return { open, opened, last };
}

function setup() {
  const channel = fakeChannel();
  const statuses: ChannelStatus[] = [];
  const messages: string[] = [];
  const stop = watchChannel(
    channel.open,
    (data) => messages.push(data),
    (status) => statuses.push(status),
  );
  return { ...channel, statuses, messages, stop };
}

describe('watchChannel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('abre el canal, avisa de que está abierto y reparte los mensajes', () => {
    const { last, statuses, messages } = setup();
    last().handlers.onOpen();
    last().handlers.onMessage('hola');
    expect(statuses).toEqual(['open']);
    expect(messages).toEqual(['hola']);
  });

  it('un corte breve que el navegador recupera solo no se avisa', () => {
    const { last, opened, statuses } = setup();
    last().handlers.onOpen();
    last().handlers.onError(false);
    vi.advanceTimersByTime(LOST_AFTER_MS - 1);
    last().handlers.onOpen();
    vi.advanceTimersByTime(LOST_AFTER_MS);
    expect(statuses).toEqual(['open', 'open']);
    expect(opened).toHaveLength(1);
  });

  it('un corte que dura se avisa una vez', () => {
    const { last, statuses } = setup();
    last().handlers.onOpen();
    last().handlers.onError(false);
    last().handlers.onError(false);
    vi.advanceTimersByTime(LOST_AFTER_MS * 3);
    expect(statuses).toEqual(['open', 'lost']);
  });

  it('si el navegador se rinde, vuelve a abrirlo con espera creciente', () => {
    const { last, opened } = setup();
    last().handlers.onOpen();
    last().handlers.onError(true);
    expect(opened[0]!.closed).toBe(true);

    vi.advanceTimersByTime(RETRY_MS[0]! - 1);
    expect(opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(opened).toHaveLength(2);

    last().handlers.onError(true);
    vi.advanceTimersByTime(RETRY_MS[1]! - 1);
    expect(opened).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(opened).toHaveLength(3);
  });

  it('la espera no pasa del último escalón', () => {
    const { last, opened } = setup();
    for (let i = 0; i < RETRY_MS.length + 2; i += 1) {
      last().handlers.onError(true);
      vi.advanceTimersByTime(RETRY_MS.at(-1)!);
    }
    const before = opened.length;
    last().handlers.onError(true);
    vi.advanceTimersByTime(RETRY_MS.at(-1)! - 1);
    expect(opened).toHaveLength(before);
    vi.advanceTimersByTime(1);
    expect(opened).toHaveLength(before + 1);
  });

  it('al volver a abrirse avisa y la espera vuelve a empezar', () => {
    const { last, opened, statuses } = setup();
    last().handlers.onOpen();
    last().handlers.onError(true);
    vi.advanceTimersByTime(RETRY_MS[0]!);
    last().handlers.onError(true);
    vi.advanceTimersByTime(LOST_AFTER_MS);
    expect(statuses).toEqual(['open', 'lost']);

    last().handlers.onOpen();
    expect(statuses).toEqual(['open', 'lost', 'open']);
    last().handlers.onError(true);
    vi.advanceTimersByTime(RETRY_MS[0]!);
    expect(opened).toHaveLength(4);
  });

  it('el latido y los mensajes lo mantienen vivo', () => {
    const { last, opened, statuses } = setup();
    last().handlers.onOpen();
    for (let i = 0; i < 10; i += 1) {
      vi.advanceTimersByTime(SILENT_AFTER_MS - 1);
      if (i % 2 === 0) last().handlers.onHeartbeat();
      else last().handlers.onMessage('{}');
    }
    expect(statuses).toEqual(['open']);
    expect(opened).toHaveLength(1);
  });

  it('un canal abierto pero mudo se da por perdido, se cierra y se vuelve a abrir', () => {
    const { last, opened, statuses } = setup();
    last().handlers.onOpen();
    vi.advanceTimersByTime(SILENT_AFTER_MS);
    expect(statuses).toEqual(['open', 'lost']);
    expect(opened[0]!.closed).toBe(true);

    vi.advanceTimersByTime(RETRY_MS[0]!);
    expect(opened).toHaveLength(2);
    last().handlers.onOpen();
    expect(statuses).toEqual(['open', 'lost', 'open']);
  });

  it('un canal que nunca se abrió no se vigila por silencio', () => {
    const { opened, statuses } = setup();
    vi.advanceTimersByTime(SILENT_AFTER_MS * 3);
    expect(statuses).toEqual([]);
    expect(opened).toHaveLength(1);
  });

  it('si nunca se abrió no avisa de nada, pero lo sigue intentando', () => {
    const { last, opened, statuses } = setup();
    last().handlers.onError(true);
    vi.advanceTimersByTime(LOST_AFTER_MS + RETRY_MS[0]!);
    expect(statuses).toEqual([]);
    expect(opened.length).toBeGreaterThan(1);
  });

  it('al pararlo cierra el canal y no vuelve a intentarlo ni avisa', () => {
    const { last, opened, statuses, messages, stop } = setup();
    last().handlers.onOpen();
    last().handlers.onError(true);
    stop();
    vi.advanceTimersByTime(60_000);
    last().handlers.onMessage('tarde');
    expect(opened).toHaveLength(1);
    expect(statuses).toEqual(['open']);
    expect(messages).toEqual([]);
  });

  it('al pararlo con el canal abierto lo cierra', () => {
    const { last, stop } = setup();
    last().handlers.onOpen();
    stop();
    expect(last().closed).toBe(true);
  });
});
