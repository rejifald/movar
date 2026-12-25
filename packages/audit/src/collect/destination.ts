/**
 * Which destinations the Node collector may send a request to.
 *
 * A redirect's `Location` and a page's declared targets name the next request,
 * and neither was typed by the operator. So every hop is checked first: only
 * `http` and `https`, and no loopback, private, link-local, unique-local or
 * unspecified address — unless the operator typed a URL on that same host.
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
/* eslint-enable sonarjs/no-hardcoded-ip -- the ranges end here */

const familyOf = (address: string) => (isIPv6(address) ? 'ipv6' : 'ipv4');

/** `BlockList` also matches an IPv4-mapped IPv6 address against the IPv4 rules. */
const nonPublic = new BlockList();
for (const range of NON_PUBLIC_RANGES) {
  const [network = '', prefix] = range.split('/');
  nonPublic.addSubnet(network, Number(prefix), familyOf(network));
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

/** A URL's host as an address or a name: no IPv6 brackets. */
function hostOf(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/u, '$1');
}

/** The hosts of the URLs the operator typed. An unreadable one names none. */
function hostsOf(urls: readonly string[]): ReadonlySet<string> {
  return new Set(urls.flatMap((url) => (URL.canParse(url) ? [hostOf(new URL(url))] : [])));
}

/** Rejects when the name does not resolve, which is a transport failure. */
async function addressesOf(host: string, resolveHost: ResolveHost): Promise<Destination> {
  const addresses = await resolveHost(host);
  if (addresses.length === 0) throw new Error(`no address for ${host}`);
  // One non-public answer refuses the name: the connection could go to any.
  return addresses.some((address) => isNonPublicAddress(address))
    ? { refused: 'non-public-address' }
    : { addresses };
}

export function createDestinationCheck(options: {
  readonly operatorUrls: readonly string[];
  /** Absent: only literal addresses are checked. */
  readonly resolveHost: ResolveHost | undefined;
}): (url: string) => Promise<Destination> {
  const typedHosts = hostsOf(options.operatorUrls);

  return async (url) => {
    // Unparseable is left to the transport, which fails on it.
    if (!URL.canParse(url)) return {};
    const target = new URL(url);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return { refused: 'unsupported-scheme' };
    }
    const host = hostOf(target);
    if (typedHosts.has(host)) return {};
    if (isIP(host) !== 0) {
      return isNonPublicAddress(host) ? { refused: 'non-public-address' } : {};
    }
    return options.resolveHost === undefined ? {} : addressesOf(host, options.resolveHost);
  };
}
