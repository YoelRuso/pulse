import { describe, expect, it } from 'vitest';
import { installersOf, REPO } from './release.js';

const asset = (name: string) => ({
  name,
  browser_download_url: `${REPO}/releases/download/v1.2.3/${name}`,
});
const EXE = asset('Pulse-Setup-1.2.3.exe');
const DEB = asset('Pulse-1.2.3-amd64.deb');

describe('installersOf', () => {
  it('elige el instalador de cada sistema entre los demás ficheros', () => {
    const assets = [asset('latest.yml'), asset('Pulse-Setup-1.2.3.exe.blockmap'), DEB, EXE];
    expect(installersOf({ tag_name: 'v1.2.3', assets })).toEqual({
      windows: EXE.browser_download_url,
      linux: DEB.browser_download_url,
    });
  });

  it('falla si falta un instalador', () => {
    expect(() => installersOf({ tag_name: 'v1.2.3', assets: [EXE] })).toThrow('v1.2.3');
  });

  it('falla si hay dos para el mismo sistema', () => {
    const assets = [EXE, DEB, asset('Pulse-1.2.3-arm64.deb')];
    expect(() => installersOf({ tag_name: 'v1.2.3', assets })).toThrow('.deb');
  });

  it('no acepta descargas de fuera del repositorio', () => {
    const other = { name: EXE.name, browser_download_url: 'https://example.com/Pulse.exe' };
    expect(() => installersOf({ tag_name: 'v1.2.3', assets: [other, DEB] })).toThrow();
  });
});
