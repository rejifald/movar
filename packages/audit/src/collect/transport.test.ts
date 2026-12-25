import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProber } from './probe';
import { LOCAL_VANTAGE, MAX_BODY_BYTES } from './assemble';

const PAGE = '<html lang="uk">привіт</html>';

let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((request, response) => {
    const large = request.url === '/large';
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-encoding': 'gzip',
      'x-host': request.headers.host ?? '',
    });
    response.end(gzipSync(large ? ' '.repeat(MAX_BODY_BYTES * 2) : PAGE));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  port = typeof address === 'object' && address !== null ? address.port : 0;
});

afterAll(() => {
  server.close();
});

const probe = async (url: string, operatorUrls: readonly string[]) =>
  createProber({ vantage: LOCAL_VANTAGE, operatorUrls }).probe({ url, acceptLanguage: null });

describe('the default transport', () => {
  it('fetches a localhost URL the operator typed', async () => {
    const url = `http://localhost:${port}/`;
    const result = await probe(url, [url]);

    expect(result.probe.outcome).toBe('ok');
    expect(result.body).toBe(PAGE);
  });

  it('counts decoded bytes against the ceiling', async () => {
    const url = `http://127.0.0.1:${port}/large`;
    const result = await probe(url, [url]);

    expect(result.probe.bodyTruncated).toBe(true);
    expect(result.body).toHaveLength(MAX_BODY_BYTES);
  });

  it('refuses a name that resolves to loopback when nobody typed it', async () => {
    const result = await probe(`http://localhost:${port}/`, []);

    expect(result.probe.refused).toBe('non-public-address');
    expect(result.probe.status).toBe(0);
  });

  it('connects to the address that was checked, not to a second answer', async () => {
    const { nodeTransport } = await import('./transport');
    const response = await nodeTransport(`http://name.invalid:${port}/`, {
      method: 'GET',
      redirect: 'manual',
      headers: {},
      addresses: ['127.0.0.1'],
    });
    await response.body?.cancel?.();

    expect(response.status).toBe(200);
    expect(response.headers.get('x-host')).toBe(`name.invalid:${port}`);
  });
});
