import { describe, expect, it } from 'vitest';
import { MASK, isEnvFile, isSecretFile, maskEnv } from './secrets.js';

describe('isEnvFile', () => {
  it.each(['.env', '.env.local', '.ENV.production'])('%s es de secretos', (name) => {
    expect(isEnvFile(name)).toBe(true);
  });

  it.each(['.env.example', '.env.sample', 'env.ts', 'my.env', '.envrc'])('%s no lo es', (name) => {
    expect(isEnvFile(name)).toBe(false);
  });
});

describe('isSecretFile', () => {
  it.each(['server.pem', 'tls.key', 'id_rsa', 'id_ed25519.pub', 'cert.pfx'])(
    '%s no se lee',
    (name) => {
      expect(isSecretFile(name)).toBe(true);
    },
  );

  it.each(['keys.ts', 'monkey.json', 'README.md'])('%s sí se lee', (name) => {
    expect(isSecretFile(name)).toBe(false);
  });
});

describe('maskEnv', () => {
  it('oculta los valores y conserva nombres, comentarios y líneas vacías', () => {
    const text = '# LocalStack\nAWS_REGION=us-east-1\n\nexport TOKEN = "abc"\nVACIA=\n';
    expect(maskEnv(text)).toEqual({
      content: `# LocalStack\nAWS_REGION=${MASK}\n\nexport TOKEN = ${MASK}\nVACIA=\n`,
      masked: true,
    });
  });

  it('oculta entera cualquier línea que no sea una asignación', () => {
    const text = 'KEY="-----BEGIN\nMIIEvQIBADANBgkq\n-----END"\r\nOTRA=1';
    const { content } = maskEnv(text);
    expect(content).toBe(`KEY=${MASK}\n${MASK}\n${MASK}\r\nOTRA=${MASK}`);
    expect(content).not.toContain('MIIE');
  });

  it('oculta también los valores comentados', () => {
    const { content, masked } = maskEnv(
      '# TOKEN=abc\n  #export CLAVE = "def"\n# la vieja: OTRA=ghi=\n# VACIA=\n',
    );
    expect(content).toBe(
      `# TOKEN=${MASK}\n  #export CLAVE = ${MASK}\n# la vieja: OTRA=${MASK}\n# VACIA=\n`,
    );
    expect(masked).toBe(true);
  });

  it('sin valores no marca nada como oculto', () => {
    expect(maskEnv('# solo comentarios\n')).toEqual({
      content: '# solo comentarios\n',
      masked: false,
    });
  });
});
