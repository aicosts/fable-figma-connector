// Turns the images an agent passes to ask_fable into base64 data URLs for
// DigitalOcean's chat completions API.
//
// Accepted inputs: data:image/...;base64 URLs, or public https URLs that this
// server downloads. Downloads are guarded against SSRF: https only, every DNS
// answer checked against private/internal ranges at connect time (so DNS
// rebinding can't slip past), redirects re-checked, size and time capped, and
// the bytes must actually be a PNG, JPEG, WebP or GIF.
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Anthropic's per-image limit
// Total time per image, redirects included (not just idle time).
const DOWNLOAD_TIMEOUT_MS = Number(process.env.FABLE_IMAGE_TIMEOUT_MS || 20_000);
const MAX_REDIRECTS = 3;

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(addr, prefix, "ipv4");
// IPv4-mapped (::ffff:0:0/96) is not listed: Node's BlockList already checks those
// against the IPv4 rules above, and listing it would match every IPv4 address.
// Ranges that embed an IPv4 address the server could tunnel to are blocked outright.
for (const [addr, prefix] of [
  ["::", 96], // unspecified, loopback, IPv4-compatible
  ["100::", 64], // discard
  ["64:ff9b::", 96], ["64:ff9b:1::", 48], // NAT64
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8], // private, link/site-local, multicast
]) blocked.addSubnet(addr, prefix, "ipv6");

export function isBlockedAddress(address) {
  const family = net.isIPv6(address) ? "ipv6" : "ipv4";
  return blocked.check(address, family);
}

// dns.lookup replacement for https.request: refuses internal addresses.
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const bad = addresses.find((a) => isBlockedAddress(a.address));
    if (bad || !addresses.length) {
      return callback(new Error(`Image host ${hostname} resolves to a non-public address`));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function sniffMime(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

function toDataUrl(buf, where) {
  if (buf.length > MAX_IMAGE_BYTES) throw new Error(`${where} is over 5 MB`);
  const mime = sniffMime(buf);
  if (!mime) throw new Error(`${where} is not a PNG, JPEG, WebP or GIF`);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function download(url, signal, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error("Image URL is not a valid URL"));
    }
    if (u.protocol !== "https:") return reject(new Error("Image URLs must use https"));
    if (u.username || u.password) return reject(new Error("Image URLs must not contain credentials"));
    // Node skips the lookup hook for IP-literal hosts, so check those here.
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && isBlockedAddress(host)) {
      return reject(new Error(`Image host ${host} is a non-public address`));
    }

    if (signal.aborted) return reject(new Error("Image download timed out"));
    const fail = (err) => reject(signal.aborted ? new Error("Image download timed out") : err);
    const req = https.get(u, { lookup: safeLookup, signal, headers: { Accept: "image/*" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return reject(new Error("Image URL redirects too many times"));
        return resolve(download(new URL(res.headers.location, u).href, signal, redirectsLeft - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Image download failed with HTTP ${res.statusCode}`));
      }
      const declared = Number(res.headers["content-length"] || 0);
      if (declared > MAX_IMAGE_BYTES) {
        res.destroy();
        return reject(new Error("Image is over 5 MB"));
      }
      const chunks = [];
      let size = 0;
      res.on("data", (c) => {
        size += c.length;
        if (size > MAX_IMAGE_BYTES) {
          res.destroy();
          reject(new Error("Image is over 5 MB"));
        } else chunks.push(c);
      });
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", fail);
      res.on("close", () => { if (!res.complete) fail(new Error("Image download was interrupted")); });
    });
    req.on("error", fail);
  });
}

// Returns data URLs in the same order as the input.
export async function prepareImages(images = []) {
  if (images.length > MAX_IMAGES) throw new Error(`At most ${MAX_IMAGES} images per request`);
  return Promise.all(
    images.map(async (img, i) => {
      const where = `Image ${i + 1}`;
      const s = img.trim();
      const m = s.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
      if (m) {
        if (!m[2]) throw new Error(`${where}: data URLs must be base64`);
        return toDataUrl(Buffer.from(m[3], "base64"), where);
      }
      if (/^https:\/\//i.test(s)) return toDataUrl(await download(s, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)), where);
      // Bare base64 with no prefix: accept it and sniff the type.
      if (/^[A-Za-z0-9+/=\s]+$/.test(s) && s.length > 100) return toDataUrl(Buffer.from(s, "base64"), where);
      throw new Error(`${where}: pass an https URL or a data:image/...;base64 URL`);
    }),
  );
}
