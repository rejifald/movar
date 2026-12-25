/**
 * The default transport: one request over `node:http` / `node:https`.
 *
 * Not the platform `fetch`, which resolves the host name itself. Here the
 * connection is made to the addresses the caller already checked.
 */

import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import { Duplex, pipeline, Readable } from 'node:stream';
import {
  constants,
  createBrotliDecompress,
  createGunzip,
  createInflate,
  createInflateRaw,
} from 'node:zlib';
import type { ResolveHost } from './destination';
import type { FetchLike, FetchLikeResponse } from './probe';

export const systemResolveHost: ResolveHost = async (hostname) => {
  const found = await lookup(hostname, { all: true });
  return found.map((entry) => entry.address);
};

/** Answer a connection's name lookup with addresses settled earlier. */
function pinned(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (_hostname, options, callback) => {
    const [first] = entries;
    if (options.all === true) callback(null, entries);
    else callback(null, first?.address ?? '', first?.family);
  };
}

/** A body cut short by the server still decodes as far as it got. */
const PARTIAL = { flush: constants.Z_SYNC_FLUSH, finishFlush: constants.Z_SYNC_FLUSH };
const BROTLI_PARTIAL = {
  flush: constants.BROTLI_OPERATION_FLUSH,
  finishFlush: constants.BROTLI_OPERATION_FLUSH,
};

/** The low four bits of a zlib header's first byte name the method: 8, deflate. */
const METHOD_BITS = 0x0f;
const DEFLATE_METHOD = 8;

async function* startingWith(first: Buffer, rest: AsyncIterator<Buffer>): AsyncGenerator<Buffer> {
  yield first;
  for (let next = await rest.next(); next.done !== true; next = await rest.next()) {
    yield next.value;
  }
}

/**
 * `deflate` names a zlib stream, but some servers send it without the header.
 * The first byte tells the two apart.
 */
async function* eitherInflate(source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  const rest = source[Symbol.asyncIterator]();
  const first = await rest.next();
  if (first.done === true) return;
  const wrapped = ((first.value[0] ?? 0) & METHOD_BITS) === DEFLATE_METHOD;
  const decoder = wrapped ? createInflate(PARTIAL) : createInflateRaw(PARTIAL);
  pipeline(Readable.from(startingWith(first.value, rest)), decoder, () => {
    // As below: the reader of `decoder` gets the error.
  });
  yield* decoder as AsyncIterable<Buffer>;
}

/** A Map, so that a coding named like an object's own member finds nothing. */
const DECODERS: ReadonlyMap<string, () => Duplex> = new Map([
  ['gzip', () => createGunzip(PARTIAL)],
  ['x-gzip', () => createGunzip(PARTIAL)],
  ['deflate', () => Duplex.from(eitherInflate)],
  ['br', () => createBrotliDecompress(BROTLI_PARTIAL)],
]);

/** The most content codings one body is decoded through. */
const MAX_CODINGS = 5;

/** A body nobody will read: reading it fails at once. */
function unreadBody(message: IncomingMessage): Readable {
  message.destroy();
  return new Readable({
    read() {
      this.destroy(new Error(`more than ${MAX_CODINGS} content codings`));
    },
  });
}

/** The body with its `Content-Encoding` undone, decoded as it is read. */
function decodedBody(message: IncomingMessage): Readable {
  const codings = (message.headers['content-encoding'] ?? '')
    .split(',')
    .map((coding) => coding.trim().toLowerCase())
    .filter((coding) => coding !== '')
    .toReversed();
  if (codings.length > MAX_CODINGS) return unreadBody(message);
  let stream: Readable = message;
  for (const coding of codings) {
    const decoder = DECODERS.get(coding)?.();
    if (decoder === undefined) continue;
    // `pipeline` destroys both ends when either fails or is cancelled; the
    // error reaches whoever is reading the decoder.
    pipeline(stream, decoder, () => {
      // Nothing to do here: the reader of `decoder` gets the error.
    });
    stream = decoder;
  }
  return stream;
}

function responseOf(message: IncomingMessage): FetchLikeResponse {
  const headers = new Map(
    Object.entries(message.headersDistinct).map(([name, values]) => [
      name,
      (values ?? []).join(', '),
    ]),
  );
  return {
    status: message.statusCode ?? 0,
    headers: {
      get: (name) => headers.get(name.toLowerCase()) ?? null,
      getSetCookie: () => message.headersDistinct['set-cookie'] ?? [],
      forEach: (each: (value: string, key: string) => void) => {
        for (const [name, value] of headers) each(value, name);
      },
    },
    body: Readable.toWeb(decodedBody(message)) as ReadableStream<Uint8Array>,
  };
}

export const nodeTransport: FetchLike = async (url, init) => {
  const target = new URL(url);
  if (target.username !== '' || target.password !== '') {
    throw new TypeError('a URL carrying credentials is not requested');
  }
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send(
      target,
      {
        method: init.method,
        headers: { ...init.headers, 'accept-encoding': 'gzip, deflate, br' },
        // A connection of its own: a pooled one was opened to an earlier answer.
        agent: false,
        ...(init.signal === undefined ? {} : { signal: init.signal }),
        ...(init.addresses === undefined ? {} : { lookup: pinned(init.addresses) }),
      },
      (message) => {
        // A throw here would be uncaught: it must settle the request instead.
        try {
          resolve(responseOf(message));
        } catch (error) {
          message.destroy();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
    );
    request.on('error', reject);
    // A `101` hands the socket over and never calls back with a response.
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('the server switched protocols'));
    });
    // Whatever else ends the request without a response; a no-op after one.
    request.on('close', () => {
      reject(new Error('the request closed without a response'));
    });
    request.end();
  });
};
