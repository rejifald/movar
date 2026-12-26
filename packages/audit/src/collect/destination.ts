/**
 * Which destinations the Node collector may send a request to.
 *
 * A redirect's `Location` and a page's declared targets name the next request,
 * and neither was typed by the operator. So every hop is checked first: only
 * `http` and `https`, and no loopback, private, link-local, unique-local or
 * unspecified destination — unless the operator typed a URL on that same host,
 * or typed one that is itself such a destination.
 */

import { BlockList, isIP, isIPv6 } from 'node:net';
import type { ProbeRefusal } from '../evidence';

/**
 * Every address a host name resolves to. Injected like `fetchImpl`: the default
 * transport comes with the system resolver.
 */
export type ResolveHost = (hostname: string) => Promise<readonly string[]>;

/* eslint-disable sonarjs/no-hardcoded-ip -- the address ranges are the rule itself */
/**
 * The ranges that are not the public internet: unspecified, private, shared,
 * loopback, link-local, and IPv6 unique-local and site-local.
 */
const NON_PUBLIC_RANGES: readonly string[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '::/128',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
  'fec0::/10',
];

/** NAT64's well-known prefix, which carries an IPv4 address in its last 32 bits. */
const NAT64_PREFIX = '64:ff9b::';
/* eslint-enable sonarjs/no-hardcoded-ip -- the ranges end here */

/** Names that are local whatever they resolve to. */
const LOCAL_NAMES: readonly string[] = ['localhost', 'local'];

const NAT64_PREFIX_BITS = 96;

const familyOf = (address: string) => (isIPv6(address) ? 'ipv6' : 'ipv4');

/** `BlockList` also matches an IPv4-mapped IPv6 address against the IPv4 rules. */
const nonPublic = new BlockList();
for (const range of NON_PUBLIC_RANGES) {
  const [network = '', prefix] = range.split('/');
  nonPublic.addSubnet(network, Number(prefix), familyOf(network));
  if (familyOf(network) === 'ipv4') {
    nonPublic.addSubnet(`${NAT64_PREFIX}${network}`, NAT64_PREFIX_BITS + Number(prefix), 'ipv6');
  }
}

/** Is this literal IP address outside the public internet? */
export function isNonPublicAddress(address: string): boolean {
  return nonPublic.check(address, familyOf(address));
}

export type Destination =
  | { readonly refused: ProbeRefusal }
  /**
   * `addresses` are the ones that were checked, for the transport to connect to
   * without resolving the name a second time.
   */
  | { readonly refused?: undefined; readonly addresses?: readonly string[] };

/** A URL's host as an address or a name: no IPv6 brackets, no trailing dot. */
function hostOf(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/u, '$1').replace(/\.$/u, '');
}

/** The hosts of the URLs the operator typed. An unreadable one names none. */
function hostsOf(urls: readonly string[]): ReadonlySet<string> {
  return new Set(urls.flatMap((url) => (URL.canParse(url) ? [hostOf(new URL(url))] : [])));
}

interface Lookup {
  readonly nonPublic: boolean;
  /** Is there no public answer at all? */
  readonly wholly: boolean;
  /** The resolved addresses, when the name had to be resolved. */
  readonly addresses?: readonly string[];
}

/** Rejects when the name does not resolve, which is a transport failure. */
async function lookUp(host: string, resolveHost: ResolveHost | undefined): Promise<Lookup> {
  if (isIP(host) !== 0) {
    const inside = isNonPublicAddress(host);
    return { nonPublic: inside, wholly: inside };
  }
  const local = LOCAL_NAMES.some((name) => host === name || host.endsWith(`.${name}`));
  if (resolveHost === undefined) return { nonPublic: local, wholly: local };
  const addresses = await resolveHost(host);
  if (addresses.length === 0) throw new Error(`no address for ${host}`);
  // One non-public answer counts for the name: the connection could go to any.
  return {
    nonPublic: local || addresses.some((address) => isNonPublicAddress(address)),
    wholly: local || addresses.every((address) => isNonPublicAddress(address)),
    addresses,
  };
}

export function createDestinationCheck(options: {
  readonly operatorUrls: readonly string[];
  /** Absent: only literal addresses and local names are checked. */
  readonly resolveHost: ResolveHost | undefined;
}): (url: string) => Promise<Destination> {
  const typedHosts = hostsOf(options.operatorUrls);
  let typedInside: Promise<boolean> | undefined;

  /** Did the operator type a destination that is not on the public internet? */
  const operatorIsInside = async () => {
    typedInside ??= Promise.all(
      [...typedHosts].map(async (host) => {
        const found = await lookUp(host, options.resolveHost).catch(() => null);
        return found?.wholly === true;
      }),
    ).then((inside) => inside.includes(true));
    return typedInside;
  };

  return async (url) => {
    // Unparseable is left to the transport, which fails on it.
    if (!URL.canParse(url)) return {};
    const target = new URL(url);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return { refused: 'unsupported-scheme' };
    }
    const host = hostOf(target);
    if (typedHosts.has(host)) return {};
    const { nonPublic: inside, addresses } = await lookUp(host, options.resolveHost);
    if (inside && !(await operatorIsInside())) return { refused: 'non-public-address' };
    return addresses === undefined ? {} : { addresses };
  };
}
