// Address classes for the listener check: which addresses a socket is bound to, and whether
// that is "this machine only", "one chosen network card", or "every network card".

import net from "node:net";

const LOOPBACK = new net.BlockList();
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK.addAddress("::1", "ipv6");

const PRIVATE = new net.BlockList();
PRIVATE.addSubnet("10.0.0.0", 8, "ipv4");
PRIVATE.addSubnet("172.16.0.0", 12, "ipv4");
PRIVATE.addSubnet("192.168.0.0", 16, "ipv4");
PRIVATE.addSubnet("169.254.0.0", 16, "ipv4");
PRIVATE.addSubnet("100.64.0.0", 10, "ipv4"); // carrier-grade NAT, also used by Tailscale
PRIVATE.addSubnet("fc00::", 7, "ipv6");
PRIVATE.addSubnet("fe80::", 10, "ipv6");

/**
 * Strip brackets, zone ids (%eth0) and IPv4-mapped IPv6 prefixes, and write IPv6 in its short
 * lower-case form (2001:DB8:0::10 becomes 2001:db8::10). Returns "" when not an IP.
 */
export function normalizeIp(address) {
  let ip = String(address ?? "").trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (ip === "*") return "*";
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];
  const version = net.isIP(ip);
  if (version === 6) return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  return version ? ip.toLowerCase() : "";
}

/**
 * "all" (0.0.0.0, ::, *), "loopback", "lan" (private ranges) or "public" for an address.
 * Throws TypeError when the text is not an address.
 */
export function classifyAddress(address) {
  const ip = normalizeIp(address);
  if (!ip) throw new TypeError(`Not an IP address: ${address}`);
  if (ip === "*" || ip === "0.0.0.0" || ip === "::") return "all";
  const type = net.isIP(ip) === 4 ? "ipv4" : "ipv6";
  if (LOOPBACK.check(ip, type)) return "loopback";
  if (PRIVATE.check(ip, type)) return "lan";
  return "public";
}

/** True when two addresses are the same IP (after normalisation). */
export function sameIp(a, b) {
  const x = normalizeIp(a);
  return x !== "" && x === normalizeIp(b);
}
