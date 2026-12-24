import { describe, expect, it } from 'vitest';
import { docPorts } from './docPorts.js';

const DIRS = ['src/services/inventario', 'src/services/viajes'];
const fenced = (lang: string, ...lines: string[]) => [`\`\`\`${lang}`, ...lines, '```'].join('\n');
const block = (...lines: string[]) => fenced('bash', ...lines);
const run = (port: number) =>
  `./mvnw spring-boot:test-run -Dspring-boot.run.arguments="--server.port=${port} --otra=true"`;

/** Los puertos que salen de unos documentos, por carpeta. */
const ports = (docs: Record<string, string>, dirs: string[] = DIRS) =>
  Object.fromEntries(
    [...docPorts(new Map(Object.entries(docs)), new Set(dirs))].map(([dir, { port }]) => [
      dir,
      port,
    ]),
  );

describe('docPorts', () => {
  it('lee el puerto del comando que sigue al `cd` del servicio, con su línea', () => {
    const doc = `# Arrancar\n\n${block(
      'cd src/services/inventario',
      'AWS_SECRET_ACCESS_KEY=secreto \\',
      `  ${run(8085)}`,
    )}`;
    expect(docPorts(new Map([['docs/arrancar.md', doc]]), new Set(DIRS))).toEqual(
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
    const doc = block(
      'cd src/services/viajes && DB_PASSWORD="secre to" SERVER_PORT=8083 ./mvnw spring-boot:run',
    );
    const found = docPorts(new Map([['a.md', doc]]), new Set(DIRS));
    expect(JSON.stringify([...found])).not.toContain('secre');
    expect(found.get('src/services/viajes')?.port).toBe(8083);
  });

  it.each([
    [
      'Maven en Windows',
      '.\\mvnw.cmd spring-boot:run -Dspring-boot.run.arguments=--server.port=8083',
    ],
    ['Gradle', "./gradlew bootRun --args='--server.port=8083'"],
    ['el jar de la carpeta', 'java -Xmx256m -jar target/viajes.jar --server.port=8083'],
    ['la opción de la máquina virtual', 'java -Dserver.port=8083 -jar target/viajes.jar'],
    [
      'la opción de la máquina virtual, con Maven',
      './mvnw spring-boot:run -Dspring-boot.run.jvmArguments="-Xmx256m -Dserver.port=8083"',
    ],
    ['con el símbolo de la consola', '$ SERVER_PORT=8083 mvn spring-boot:run'],
    ['en segundo plano', `${run(8083)} &`],
  ])('entiende %s', (_name, command) => {
    expect(ports({ 'src/services/viajes/README.md': block(command) })).toEqual({
      'src/services/viajes': 8083,
    });
  });

  it('levantar antes un contenedor no molesta', () => {
    const doc = block('docker compose up -d', 'docker run -d -p 5432:5432 postgres', run(8083));
    expect(ports({ 'src/services/viajes/README.md': doc })).toEqual({
      'src/services/viajes': 8083,
    });
  });

  it('cada bloque es otra terminal: un `cd` no pasa al siguiente', () => {
    const doc = [block('cd src/services/viajes'), block(run(8083))].join('\n\n');
    expect(ports({ 'a.md': doc })).toEqual({});
  });

  it('dentro de un bloque, sigue los `cd` relativos', () => {
    const doc = block('cd src/services/viajes', run(8083), 'cd ../inventario', run(8085));
    expect(ports({ 'a.md': doc })).toEqual({
      'src/services/viajes': 8083,
      'src/services/inventario': 8085,
    });
  });

  it('un `cd` en segundo plano no afecta a lo que sigue', () => {
    const doc = block(
      `cd src/services/viajes && ${run(8083)} &`,
      `cd src/services/inventario && ${run(8085)}`,
    );
    expect(ports({ 'docs/a.md': doc })).toEqual({
      'src/services/viajes': 8083,
      'src/services/inventario': 8085,
    });
  });

  it('las rutas salen de la carpeta del documento, y si no, de la raíz', () => {
    expect(ports({ 'svc/README.md': block('cd a', run(8086)) }, ['svc/a', 'a'])).toEqual({
      'svc/a': 8086,
    });
    expect(
      ports({ 'a.md': block('cd back', 'cd pagos', run(8086)) }, ['pagos', 'back/pagos']),
    ).toEqual({ 'back/pagos': 8086 });
    expect(ports({ 'docs/a.md': block('cd src/services', 'cd viajes', run(8083)) })).toEqual({
      'src/services/viajes': 8083,
    });
    // Sin `cd`, un comando de `docs/` no se atribuye al servicio de la raíz.
    expect(ports({ 'docs/a.md': block(run(8086)) }, [''])).toEqual({});
    expect(ports({ 'README.md': block(run(8086)) }, [''])).toEqual({ '': 8086 });
  });

  it('el mismo puerto en dos documentos vale; dos distintos, ninguno', () => {
    const doc = (port: number) => block('cd src/services/viajes', run(port));
    expect(ports({ 'a.md': doc(8083), 'b.md': doc(8083) })).toEqual({
      'src/services/viajes': 8083,
    });
    expect(ports({ 'a.md': doc(8083), 'b.md': doc(9000), 'c.md': doc(8083) })).toEqual({});
  });

  // En el README del propio servicio: sin estas reglas, cada caso le daría un puerto que no es suyo.
  it.each([
    ['el texto fuera de un bloque', run(8083)],
    ['un comentario', block(`# ${run(8083)}`)],
    ['un comentario al final', block('./mvnw spring-boot:run # o --server.port=9000')],
    ['un bloque que no es de consola', fenced('yaml', '- SERVER_PORT=8080', 'ports: "9000:8080"')],
    ['una carpeta que no es un servicio', block('cd otra', run(8083))],
    ['una ruta que no se conoce', block('cd $DIR', run(8083))],
    ['una ruta fuera del proyecto', block('cd ../../../../viajes', run(8083))],
    ['otra forma de cambiar de carpeta', block('pushd ../pagos', run(8083))],
    ['un `cd` que no se entiende', block('PS C:\\> cd ../pagos', run(8083))],
    ['lo que sigue a una subconsola', block('(cd ../pagos && ls)', run(8083))],
    [
      'varios servicios en una línea',
      block(`./mvnw spring-boot:run & cd ../pagos && ${run(8086)}`),
    ],
    ['el puerto de administración', block('MANAGEMENT_SERVER_PORT=9090 ./mvnw spring-boot:run')],
    ['un puerto imposible', block(run(99999))],
    ['un contenedor', block('docker run -e SERVER_PORT=8080 -p 9000:8080 viajes')],
    [
      'un contenedor en varias líneas de PowerShell',
      fenced('powershell', 'docker run `', '-e SERVER_PORT=8080 `', '-p 9000:8080 viajes'),
    ],
    ['otro módulo de Maven', block(`SERVER_PORT=8083 ./mvnw -pl ../otro spring-boot:run`)],
    ['otro proyecto, con la opción pegada', block(`${run(8086)} -f../pagos/pom.xml`)],
    ['una opción que se queda en Maven', block('./mvnw spring-boot:run -Dserver.port=8083')],
    ['una opción detrás del jar', block('java -jar target/v.jar -Dserver.port=8083')],
    [
      'lo que sigue a un `cd` antes de `;`',
      block('cd ../pagos; ./mvnw spring-boot:run &', run(8086)),
    ],
    [
      'lo que se ejecuta dentro de un contenedor',
      block('docker compose exec viajes bash', 'java -jar app.jar --server.port=8080'),
    ],
    ['lo que se ejecuta en otro equipo', block('ssh servidor', run(8083))],
    ['otro módulo de Gradle', block('./gradlew :otro:bootRun --args="--server.port=8083"')],
    ['el jar de otra carpeta', block('java -jar ../pagos/target/p.jar --server.port=8086')],
    ['unas pruebas', block('./mvnw verify -Dserver.port=9999')],
    ['dos puertos en un comando', block('SERVER_PORT=1111 java -jar v.jar --server.port=2222')],
  ])('no cuenta %s', (_name, doc) => {
    expect(ports({ 'src/services/viajes/README.md': doc })).toEqual({});
  });
});
