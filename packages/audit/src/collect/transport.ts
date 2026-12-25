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
import { pipeline, Readable } from 'node:stream';
import { constants, createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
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

const DECODERS = {
  gzip: () => createGunzip(PARTIAL),
  'x-gzip': () => createGunzip(PARTIAL),
  deflate: () => createInflate(PARTIAL),
  br: () => createBrotliDecompress(),
};

/** The body with its `Content-Encoding` undone, decoded as it is read. */
function decodedBody(message: IncomingMessage): Readable {
  const codings = (message.headers['content-encoding'] ?? '')
    .split(',')
    .map((coding) => coding.trim().toLowerCase())
    .toReversed();
  let stream: Readable = message;
  for (const coding of codings) {
    if (!(coding in DECODERS)) continue;
    const decoder = DECODERS[coding as keyof typeof DECODERS]();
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
        resolve(responseOf(message));
      },
    );
    request.on('error', reject);
    request.end();
  });
};
