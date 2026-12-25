import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { parseCloudinaryUrl, withCloudinaryUrl } from '../src/lib/cloudinary-url.js';

describe('CLOUDINARY_URL', () => {
  it('scompone cloudinary://API_KEY:API_SECRET@CLOUD_NAME', () => {
    expect(parseCloudinaryUrl('cloudinary://123456789012345:AbC-dEf_123@macelleria')).toEqual({
      CLOUDINARY_API_KEY: '123456789012345', CLOUDINARY_API_SECRET: 'AbC-dEf_123', CLOUDINARY_CLOUD_NAME: 'macelleria',
    });
  });

  it('formati non validi => null', () => {
    for (const bad of ['https://123:abc@demo', 'cloudinary://123@demo', 'cloudinary://123:abc', 'cloudinary://:abc@demo', '']) {
      expect(parseCloudinaryUrl(bad), bad).toBeNull();
    }
  });

  it('le variabili separate già impostate hanno la precedenza', () => {
    const { env } = withCloudinaryUrl({ CLOUDINARY_URL: 'cloudinary://k:s@dalla-url', CLOUDINARY_CLOUD_NAME: 'separata' });
    expect(env.CLOUDINARY_CLOUD_NAME).toBe('separata');
    expect(env.CLOUDINARY_API_KEY).toBe('k');
    expect(env.CLOUDINARY_API_SECRET).toBe('s');
  });

  const start = (extra: Record<string, string>) => spawnSync(process.execPath, ['--import', 'tsx', '-e', "await import('./src/env.ts'); console.log('ENV-OK')"], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1:1',
      JWT_SECRET: 'x'.repeat(48), ALLOWED_ORIGINS: 'https://macelleria-vetrine-web.vercel.app', ...extra,
    },
  });

  it('in produzione basta CLOUDINARY_URL al posto delle tre variabili', () => {
    const r = start({ CLOUDINARY_URL: 'cloudinary://123456789012345:segreto-di-prova@macelleria' });
    expect(r.stdout).toContain('ENV-OK');
    expect(r.status).toBe(0);
  });

  it('CLOUDINARY_URL malformata => errore chiaro, senza stampare il segreto', () => {
    const r = start({ CLOUDINARY_URL: 'cloudinary://123456789012345:segreto-da-non-stampare' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/CLOUDINARY_URL: formato non valido/);
    expect(r.stderr + r.stdout).not.toContain('segreto-da-non-stampare');
  });

  it('senza Cloudinary in produzione l\'API non parte', () => {
    const r = start({});
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/oppure imposta CLOUDINARY_URL/);
  });
});
