import { describe, expect, it } from 'vitest';
import { docPorts } from './docPorts.js';

const DIRS = new Set(['src/services/inventario', 'src/services/viajes']);
const block = (...lines: string[]) => ['```bash', ...lines, '```'].join('\n');
const RUN = './mvnw spring-boot:test-run -Dspring-boot.run.arguments="--server.port=';

/** Los puertos que salen de unos documentos, por carpeta. */
const ports = (docs: Record<string, string>, dirs: ReadonlySet<string> = DIRS) =>
  Object.fromEntries(
    [...docPorts(new Map(Object.entries(docs)), dirs)].map(([dir, { port }]) => [dir, port]),
  );

describe('docPorts', () => {
  it('lee el puerto del comando que sigue al `cd` del servicio, con su línea', () => {
    const doc = `# Arrancar\n\n${block(
      'cd src/services/inventario',
      'AWS_SECRET_ACCESS_KEY=secreto \\',
      `  ${RUN}8085 --otra=true"`,
    )}`;
    expect(docPorts(new Map([['docs/arrancar.md', doc]]), DIRS)).toEqual(
      new Map([
        [
          'src/services/inventario',
          {
            port: 8085,
            evidence: { file: 'docs/arrancar.md', line: 6, text: '--server.port=8085' },
          },
        ],
      ]),
    );
  });

  it('no enseña el resto de la línea, que puede llevar una clave', () => {
    const doc = block('cd src/services/viajes && DB_PASSWORD=secreto SERVER_PORT=8083 ./mvnw');
    const found = docPorts(new Map([['a.md', doc]]), DIRS);
    expect(JSON.stringify([...found])).not.toContain('secreto');
    expect(found.get('src/services/viajes')?.port).toBe(8083);
  });

  it('cada bloque es otra terminal: un `cd` no pasa al siguiente', () => {
    const doc = [block('cd src/services/viajes'), block(`${RUN}8083"`)].join('\n\n');
    expect(ports({ 'a.md': doc })).toEqual({});
  });

  it('dentro de un bloque, sigue los `cd` relativos', () => {
    const doc = block('cd src/services/viajes', `${RUN}8083"`, 'cd ../inventario', `${RUN}8085"`);
    expect(ports({ 'a.md': doc })).toEqual({
      'src/services/viajes': 8083,
      'src/services/inventario': 8085,
    });
  });

  it('un `cd` cuenta aunque su línea arranque también un contenedor', () => {
    const doc = block('cd src/services/viajes && docker compose up -d', `${RUN}8083"`);
    expect(ports({ 'a.md': doc })).toEqual({ 'src/services/viajes': 8083 });
  });

  it('el README de la carpeta del servicio no necesita `cd`', () => {
    expect(ports({ 'src/services/viajes/README.md': block(`${RUN}8083"`) })).toEqual({
      'src/services/viajes': 8083,
    });
  });

  it('el mismo puerto en dos documentos vale; dos distintos, ninguno', () => {
    const doc = (port: number) => block('cd src/services/viajes', `${RUN}${port}"`);
    expect(ports({ 'a.md': doc(8083), 'b.md': doc(8083) })).toEqual({
      'src/services/viajes': 8083,
    });
    expect(ports({ 'a.md': doc(8083), 'b.md': doc(9000), 'c.md': doc(8083) })).toEqual({});
  });

  it.each([
    ['el texto fuera de un bloque', 'cd src/services/viajes\n`--server.port=8083`'],
    ['un comentario', block('cd src/services/viajes', '# --server.port=8083')],
    ['una carpeta que no es un servicio', block('cd src/otra', `${RUN}8083"`)],
    ['una ruta que no se conoce', block('cd $DIR', `${RUN}8083"`)],
    ['una ruta fuera del proyecto', block('cd ../../src/services/viajes', `${RUN}8083"`)],
    ['el puerto de administración', block('cd src/services/viajes', 'MANAGEMENT_SERVER_PORT=9090')],
    ['un puerto imposible', block('cd src/services/viajes', `${RUN}99999"`)],
    [
      'un contenedor, que publica otro puerto',
      block('cd src/services/viajes', 'docker run -e SERVER_PORT=8083 -p 9000:8083 viajes'),
    ],
    [
      'otro módulo de Maven',
      block('cd src/services/viajes', './mvnw -pl ../otro spring-boot:run -Dserver.port=8083'),
    ],
  ])('no cuenta %s', (_name, doc) => {
    expect(ports({ 'a.md': doc })).toEqual({});
  });
});
