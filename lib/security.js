import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Blocks loopback, link-local, private and reserved address ranges.
 * Accepts a bare IP string (v4 or v6) and returns true when it must not be fetched.
 */
export function isBlockedAddress(address) {
  if (!address) return true;

  const family = net.isIP(address);
  if (family === 4) return isBlockedIPv4(address);
  if (family === 6) return isBlockedIPv6(address);
  return true;
}

function isBlockedIPv4(address) {
  const [a, b] = address.split('.').map(Number);
  // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16, 192.0.0.0/24, 198.18.0.0/15
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, broadcast
  if (a >= 224) return true;
  return false;
}

function isBlockedIPv6(address) {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  // IPv4-mapped / IPv4-compatible forms, e.g. ::ffff:127.0.0.1
  const mapped = normalized.match(/(?:^|:)((?:\d{1,3}\.){3}\d{1,3})$/);
  if (mapped) return isBlockedIPv4(mapped[1]);
  // fc00::/7 unique local, fe80::/10 link local, ff00::/8 multicast
  if (/^f[cd]/.test(normalized)) return true;
  if (/^fe[89ab]/.test(normalized)) return true;
  if (/^ff/.test(normalized)) return true;
  return false;
}

/**
 * Validates that a URL is safe to fetch server-side.
 * Throws an Error with a `status` field when the target is not permitted.
 */
export async function assertSafeUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw httpError(400, 'That does not look like a valid URL.');
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    throw httpError(400, 'Only http:// and https:// URLs are supported.');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) throw httpError(400, 'The URL is missing a hostname.');
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw httpError(400, 'Local addresses cannot be scraped.');
  }
  if (hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    throw httpError(400, 'Private network addresses cannot be scraped.');
  }

  // Fail fast on literal IPs, then resolve hostnames to catch DNS pointing inward.
  if (net.isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw httpError(400, 'Private and reserved addresses cannot be scraped.');
    }
    return parsed;
  }

  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw httpError(502, `Could not resolve "${hostname}". Check the URL and try again.`);
  }

  const unsafe = records.find((record) => isBlockedAddress(record.address));
  if (unsafe) {
    throw httpError(400, 'Private and reserved addresses cannot be scraped.');
  }

  return parsed;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
