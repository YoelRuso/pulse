import { describe, expect, it } from 'vitest';
import { parseProperties, parseYaml, placeholderNames, resolveDefaults } from './props.js';

describe('parseProperties', () => {
  it('lee claves y valores con su línea, sin comentarios', () => {
    const props = parseProperties('# nota\nserver.port=8081\n\n! otra\napp.name : reservas\n');
    expect(props).toEqual([
      { key: 'server.port', value: '8081', line: 2, text: 'server.port=8081' },
      { key: 'app.name', value: 'reservas', line: 5, text: 'app.name : reservas' },
    ]);
  });
});

describe('parseYaml', () => {
  it('aplana las claves anidadas por sangría', () => {
    const yaml = [
      'spring:',
      '  application:',
      '    name: viajes # comentario',
      'server:',
      '  port: "8083"',
      'urbanmove:',
      '  zones:',
      '    base-url: ${ZONES_BASE_URL:http://localhost:8084}',
      '  list:',
      '    - a',
    ].join('\n');
    expect(parseYaml(yaml).map((p) => [p.key, p.value, p.line])).toEqual([
      ['spring.application.name', 'viajes', 3],
      ['server.port', '8083', 5],
      ['urbanmove.zones.base-url', '${ZONES_BASE_URL:http://localhost:8084}', 8],
    ]);
  });
});

describe('resolveDefaults', () => {
  it('usa el valor por defecto de los marcadores', () => {
    expect(resolveDefaults('${A:http://localhost:8082}')).toBe('http://localhost:8082');
    expect(resolveDefaults('http://${HOST:localhost}:${PORT:80}/x')).toBe('http://localhost:80/x');
    expect(resolveDefaults('sin marcador')).toBe('sin marcador');
  });

  it('no inventa lo que solo sabe el entorno', () => {
    expect(resolveDefaults('${TOPIC_ARN}')).toBeNull();
  });
});

it('placeholderNames da las variables nombradas', () => {
  expect(placeholderNames('${A:x}-${B}')).toEqual(['A', 'B']);
});
