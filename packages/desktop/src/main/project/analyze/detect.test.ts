import { ProjectAnalysis } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { analyzeProject, composeServices, toId, type ProjectFiles } from './detect.js';

const POM = (artifact: string, actuator = true) => `<project>
  <parent><artifactId>spring-boot-starter-parent</artifactId></parent>
  <artifactId>${artifact}</artifactId>
  <dependencies>
    <dependency><artifactId>spring-boot-starter-web</artifactId></dependency>
    ${actuator ? '<dependency><artifactId>spring-boot-starter-actuator</artifactId></dependency>' : ''}
  </dependencies>
</project>`;

/** Un proyecto como UrbanMove: dos servicios Spring, una web, compose y Terraform. */
function project(): ProjectFiles {
  const texts = new Map<string, string>([
    ['pom.xml', '<project><modules><module>x</module></modules>spring-boot</project>'],
    ['services/reservas/pom.xml', POM('reservas-service')],
    [
      'services/reservas/src/main/resources/application.properties',
      [
        'spring.application.name=reservas',
        'server.port=${PORT:8081}',
        'urbanmove.availability.base-url=${AVAILABILITY_BASE_URL:http://localhost:8082}',
        'urbanmove.events.sns.topic-arn=${T:arn:aws:sns:us-east-1:000000000000:reservas-events}',
        'urbanmove.events.sqs.rides-queue=reservas-viajes-queue',
        'spring.cloud.aws.region.static=${AWS_REGION:us-east-1}',
        'urbanmove.zones.base-url=http://localhost:8084',
      ].join('\n'),
    ],
    ['services/disponibilidad/pom.xml', POM('availability-service', false)],
    [
      'services/disponibilidad/src/main/resources/application.yml',
      'spring:\n  application:\n    name: disponibilidad\n',
    ],
    [
      'web/package.json',
      JSON.stringify({ name: '@urbanmove/web', devDependencies: { vite: '7', react: '19' } }),
    ],
    ['web/vite.config.ts', 'export default { server: { port: 5175 } };'],
    [
      'docker-compose.yml',
      [
        'services:',
        '  localstack:',
        '    image: localstack/localstack:4',
        '    ports:',
        '      - "4566:4566"',
        '  reservas-db:',
        '    image: postgres:17',
        '    ports:',
        '      - "5433:5432"',
        '  disponibilidad:',
        '    build: ./services/disponibilidad',
        '    ports:',
        '      - "8082:8080"',
      ].join('\n'),
    ],
    ['infra/main.tf', 'provider "aws" {\n  region = "eu-west-1"\n}\n'],
  ]);
  const paths = [
    ...texts.keys(),
    'services/reservas/src/main/java/com/um/reservations/ReservationsApplication.java',
    'services/disponibilidad/src/main/java/com/um/availability/AvailabilityApplication.java',
  ];
  return { name: 'urbanmove', paths, texts, docs: new Map(), truncated: false };
}

describe('analyzeProject', () => {
  const analysis = analyzeProject(project());
  const service = (id: string) => analysis.services.find((s) => s.id === id);

  it('cumple el esquema que valida la ventana', () => {
    expect(() => ProjectAnalysis.parse(analysis)).not.toThrow();
  });

  it('encuentra los servicios Spring Boot con su puerto y su salud', () => {
    expect(service('reservas')).toMatchObject({
      label: 'Reservas',
      tech: 'Spring Boot',
      port: 8081,
      healthPath: '/actuator/health',
      suggested: true,
    });
    // Sin actuator no hay ruta de salud; el puerto sale del compose.
    expect(service('disponibilidad')).toMatchObject({ port: 8082, healthPath: null });
    // El pom padre de los módulos no es un servicio.
    expect(service('urbanmove')).toBeUndefined();
  });

  it('cada propuesta dice de qué fichero y línea sale', () => {
    expect(service('reservas')!.evidence).toContainEqual({
      file: 'services/reservas/src/main/resources/application.properties',
      line: 2,
      text: 'server.port=${PORT:8081}',
    });
  });

  it('la web de Vite, con el puerto de su configuración', () => {
    expect(service('web')).toMatchObject({ kind: 'app', tech: 'React (Vite)', port: 5175 });
  });

  it('la documentación da el puerto que falta, pero no cambia uno que ya se sabe', () => {
    const base = project();
    const run = (dir: string, port: number) =>
      `\`\`\`bash\ncd services/${dir}\nSERVER_PORT=${port} ./mvnw spring-boot:run\n\`\`\``;
    const { services } = analyzeProject({
      ...base,
      texts: new Map([...base.texts, ['services/viajes/pom.xml', POM('viajes')]]),
      paths: [...base.paths, 'services/viajes/src/main/java/com/um/rides/RidesApplication.java'],
      docs: new Map([['docs/local.md', `${run('viajes', 8083)}\n${run('reservas', 9999)}`]]),
    });
    const viajes = services.find((s) => s.id === 'viajes');
    expect(viajes).toMatchObject({ port: 8083, healthPath: '/actuator/health' });
    expect(viajes!.evidence).toContainEqual({
      file: 'docs/local.md',
      line: 3,
      text: 'SERVER_PORT=8083',
    });
    expect(viajes).not.toHaveProperty('springDir');
    expect(services.find((s) => s.id === 'reservas')!.port).toBe(8081);
  });

  it('si el actuator va en su propio puerto, la salud se pregunta ahí', () => {
    const health = (...lines: string[]) => {
      const { services } = analyzeProject({
        name: 'p',
        paths: ['viajes/src/main/java/x/ViajesApplication.java'],
        texts: new Map([
          ['viajes/pom.xml', POM('viajes')],
          ['viajes/src/main/resources/application.properties', lines.join('\n')],
        ]),
        docs: new Map([['viajes/README.md', '```\nSERVER_PORT=8083 ./mvnw spring-boot:run\n```']]),
        truncated: false,
      });
      return { port: services[0]!.port, path: services[0]!.healthPath };
    };
    const context = 'server.servlet.context-path=/api';
    expect(health(context)).toEqual({ port: 8083, path: '/api/actuator/health' });
    expect(health(context, 'management.server.port=9090')).toEqual({
      port: 9090,
      path: '/actuator/health',
    });
    // El mismo puerto que la aplicación (8080 si no se dice otro) no es uno propio.
    expect(health(context, 'management.server.port=8080')).toEqual({
      port: 8080,
      path: '/api/actuator/health',
    });
    expect(health('management.server.port=-1').path).toBeNull();
  });

  it('el puerto del actuator en un perfil no cambia el de este equipo', () => {
    const dir = 'viajes/src/main/resources';
    const { services } = analyzeProject({
      name: 'p',
      paths: ['viajes/src/main/java/x/ViajesApplication.java'],
      texts: new Map([
        ['viajes/pom.xml', POM('viajes')],
        [`${dir}/application.properties`, 'server.port=8081'],
        [`${dir}/application-prod.properties`, 'management.server.port=9090'],
      ]),
      docs: new Map(),
      truncated: false,
    });
    expect(services[0]).toMatchObject({ port: 8081, healthPath: '/actuator/health' });
  });

  it('las bases de datos del compose se proponen sin marcar', () => {
    expect(service('reservas-db')).toMatchObject({
      tech: 'PostgreSQL',
      port: 5433,
      suggested: false,
    });
    expect(service('localstack')).toBeUndefined();
  });

  it('conexiones: HTTP entre servicios, publicación en tópicos y consumo de colas', () => {
    const edges = analysis.edges.map((e) => `${e.via} ${e.source} -> ${e.target}`);
    expect(edges).toEqual(
      expect.arrayContaining([
        // `availability` es el paquete Java de disponibilidad.
        'http reservas -> disponibilidad',
        'publish reservas -> reservas-events',
        'consume reservas-viajes-queue -> reservas',
        'http reservas -> zones',
      ]),
    );
  });

  it('a quien se llama y no está en el repositorio se propone como externo', () => {
    expect(service('zones')).toMatchObject({ external: true, port: 8084 });
  });

  it('endpoint de LocalStack del compose y región', () => {
    expect(analysis.endpoint?.value).toBe('http://localhost:4566');
    expect(analysis.endpoint?.evidence[0]).toMatchObject({ file: 'docker-compose.yml', line: 5 });
    // La primera que aparece manda; el resto se ignora si no coincide.
    expect(['us-east-1', 'eu-west-1']).toContain(analysis.region?.value);
  });

  it('un proyecto vacío no propone nada', () => {
    const empty = analyzeProject({
      name: 'x',
      paths: [],
      texts: new Map(),
      docs: new Map(),
      truncated: false,
    });
    expect(empty).toMatchObject({ endpoint: null, region: null, services: [], edges: [] });
  });
});

describe('composeServices', () => {
  it('lee nombre, imagen, build y puertos', () => {
    const [db, api] = composeServices(
      'compose.yaml',
      'services:\n  db:\n    image: "mysql:8"\n    ports:\n      - 127.0.0.1:3307:3306\n  api:\n    build: .\nvolumes:\n  data:\n',
    );
    expect(db).toMatchObject({ name: 'db', image: 'mysql:8', build: false });
    expect(db!.ports.map((p) => [p.host, p.container])).toEqual([[3307, 3306]]);
    expect(api).toMatchObject({ name: 'api', build: true, ports: [] });
  });
});

it('toId da ids válidos para extraNodes', () => {
  expect(toId('Mi Servicio/API')).toBe('mi-servicio-api');
  expect(toId('***')).toBe('servicio');
});

it('una carpeta con caracteres de expresión regular no rompe el análisis', () => {
  const texts = new Map([['api(v2)/pom.xml', POM('api')]]);
  const paths = [...texts.keys(), 'api(v2)/src/main/java/x/ApiApplication.java'];
  const analysis = analyzeProject({ name: 'p', paths, texts, docs: new Map(), truncated: false });
  expect(analysis.services.map((s) => s.id)).toEqual(['api-v2']);
});
