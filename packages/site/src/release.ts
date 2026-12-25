// De dónde se descarga cada instalador. Se resuelve al compilar, con la última Release de GitHub: así
// los botones son enlaces normales, que descargan sin JavaScript y sin que el navegador pregunte nada.
import { z } from 'zod';

export const REPO = 'https://github.com/YoelRuso/pulse';

export interface Installers {
  windows: string;
  linux: string;
}

/** Sin una Release que consultar (en desarrollo y en las pruebas), los botones llevan a su página. */
export const RELEASE_PAGE: Installers = {
  windows: `${REPO}/releases/latest`,
  linux: `${REPO}/releases/latest`,
};

/** Lo que se usa de la respuesta de `GET /repos/{owner}/{repo}/releases/latest`. */
const releaseSchema = z.object({
  tag_name: z.string(),
  assets: z.array(
    z.object({
      name: z.string(),
      browser_download_url: z.string().startsWith(`${REPO}/releases/download/`),
    }),
  ),
});

/** Los instaladores de una Release. Si falta uno, falla: mejor no publicar que un botón roto. */
export function installersOf(release: unknown): Installers {
  const { tag_name: tag, assets } = releaseSchema.parse(release);
  const find = (extension: string) => {
    const found = assets.filter((asset) => asset.name.endsWith(extension));
    if (found.length !== 1)
      throw new Error(`La Release ${tag} tiene ${found.length} ficheros ${extension}, no uno.`);
    return found[0]!.browser_download_url;
  };
  return { windows: find('.exe'), linux: find('.deb') };
}
