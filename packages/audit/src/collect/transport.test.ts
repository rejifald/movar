import { createServer } from 'node:http';
import type { Server, ServerResponse } from 'node:http';
import { getDefaultAutoSelectFamily, setDefaultAutoSelectFamily } from 'node:net';
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProber } from './probe';
import { nodeTransport } from './transport';
import { LOCAL_VANTAGE, MAX_BODY_BYTES } from './assemble';

const PAGE = '<html lang="uk">привіт</html>';

let server: Server;
let port = 0;

/** More codings than one body is decoded through. */
const MANY_CODINGS = Array.from({ length: 6 }, () => 'gzip').join(', ');

function gzippedSixTimes(text: string): Buffer {
  let bytes = Buffer.from(text);
  for (let pass = 0; pass < 6; pass += 1) bytes = gzipSync(bytes);
  return bytes;
}

/** Bodies a server may send, by path: the coding it names, and the bytes. */
const CODED: Readonly<Record<string, readonly [string, Buffer]>> = {
  '/member': ['constructor', Buffer.from(PAGE)],
  '/zlib': ['deflate', deflateSync(PAGE)],
  '/raw': ['deflate', deflateRawSync(PAGE)],
  '/empty-deflate': ['deflate', Buffer.alloc(0)],
  '/brotli': ['br', brotliCompressSync(PAGE)],
  '/short-brotli': ['br', brotliCompressSync(PAGE).subarray(0, -1)],
  '/empty-brotli': ['br', Buffer.alloc(0)],
  '/many-codings': [MANY_CODINGS, gzippedSixTimes(PAGE)],
};

/** Answers that never finish, by path: each must still settle the probe. */
const UNFINISHED: Readonly<Record<string, (response: ServerResponse) => void>> = {
  '/stalled-deflate': (response) => {
    response.writeHead(200, { 'content-encoding': 'deflate' });
    response.write(deflateSync(PAGE).subarray(0, 6));
  },
  '/cut-deflate': (response) => {
    response.writeHead(200, { 'content-encoding': 'deflate', 'content-length': '1000' });
    response.write(deflateSync(PAGE).subarray(0, 6), () => response.destroy());
  },
  '/stalled-plain': (response) => {
    response.writeHead(200);
    response.write('<html');
  },
  '/switching': (response) => {
    response.socket?.write('HTTP/1.1 101 Switching Protocols\r\n\r\n');
  },
  '/upgrading': (response) => {
    response.socket?.write(
      'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: raw\r\n\r\n',
    );
  },
};

beforeAll(async () => {
  server = createServer((request, response) => {
    const unfinished = UNFINISHED[request.url ?? ''];
    if (unfinished !== undefined) {
      unfinished(response);
      return;
    }
    const coded = CODED[request.url ?? ''];
    if (coded !== undefined) {
      response.writeHead(200, { 'content-encoding': coded[0] });
      response.end(coded[1]);
      return;
    }
    if (request.url === '/cookies') {
      response.writeHead(200, { 'set-cookie': ['a=1; Path=/', 'b=2; Path=/'] });
      response.end(PAGE);
      return;
    }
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
  server.closeAllConnections();
  server.close();
});

const GET = { method: 'GET', redirect: 'manual', headers: {} } as const;

const probe = async (url: string, operatorUrls: readonly string[]) =>
  createProber({ vantage: LOCAL_VANTAGE, operatorUrls }).probe({ url, acceptLanguage: null });

describe('the default transport', () => {
  it('fetches a localhost URL the operator typed', async () => {
    const url = `http://localhost:${port}/`;
    const result = await probe(url, [url]);

    expect(result.probe.outcome).toBe('ok');
    expect(result.body).toBe(PAGE);
  });

  it.each([
    ['/member', PAGE],
    ['/zlib', PAGE],
    ['/raw', PAGE],
    ['/empty-deflate', ''],
    ['/brotli', PAGE],
    ['/empty-brotli', ''],
  ])('reads the body at %s', async (path, body) => {
    const url = `http://127.0.0.1:${port}${path}`;
    const result = await probe(url, [url]);

    expect(result.probe.outcome).toBe('ok');
    expect(result.body).toBe(body);
  });

  it('reads a brotli body cut short as far as it got', async () => {
    const url = `http://127.0.0.1:${port}/short-brotli`;
    const result = await probe(url, [url]);

    expect(result.probe.outcome).toBe('ok');
    expect(result.body).toContain('<html');
  });

  it.each(Object.keys(UNFINISHED))('settles the probe of %s by its timeout', async (path) => {
    const url = `http://127.0.0.1:${port}${path}`;
    const prober = createProber({ vantage: LOCAL_VANTAGE, operatorUrls: [url], timeoutMs: 500 });
    const result = await prober.probe({ url, acceptLanguage: null });

    // A bare `101` reads as an empty response; all the rest as no body at all.
    expect(result.body ?? '').toBe('');
  });

  it('does not read a body under more codings than it decodes', async () => {
    const url = `http://127.0.0.1:${port}/many-codings`;
    const result = await probe(url, [url]);

    expect(result.body).toBeNull();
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
    const response = await nodeTransport(`http://name.invalid:${port}/`, {
      ...GET,
      addresses: ['127.0.0.1'],
    });
    await response.body?.cancel?.();

    expect(response.status).toBe(200);
    expect(response.headers.get('x-host')).toBe(`name.invalid:${port}`);
  });

  it('gives the connection one checked address when it asks for one', async () => {
    const before = getDefaultAutoSelectFamily();
    setDefaultAutoSelectFamily(false);
    try {
      const response = await nodeTransport(`http://name.invalid:${port}/`, {
        ...GET,
        addresses: ['127.0.0.1'],
      });
      await response.body?.cancel?.();

      expect(response.status).toBe(200);
    } finally {
      setDefaultAutoSelectFamily(before);
    }
  });

  it.each([
    ['/cookies', ['a=1; Path=/', 'b=2; Path=/']],
    ['/', []],
  ])('lists the cookies set by %s one by one', async (path, cookies) => {
    const response = await nodeTransport(`http://127.0.0.1:${port}${path}`, GET);
    await response.body?.cancel?.();

    expect(response.headers.getSetCookie?.()).toEqual(cookies);
  });

  it('does not request a URL that carries credentials', async () => {
    await expect(nodeTransport(`http://user:word@127.0.0.1:${port}/`, GET)).rejects.toThrow(
      'carrying credentials',
    );
  });

  it('speaks TLS to an https URL', async () => {
    await expect(nodeTransport(`https://127.0.0.1:${port}/`, GET)).rejects.toThrow(
      /SSL|TLS|EPROTO/,
    );
  });
});
