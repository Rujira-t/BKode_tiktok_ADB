// RFC 3501 (IMAP) modified UTF-7 encode/decode — a direct port of the same routine
// Appium's io.appium.settings UnicodeIME helper uses (itself adapted from the `utf7` npm
// package), reproduced here verbatim rather than added as a dependency since it's small,
// self-contained, and this is the exact encoding the on-device UnicodeIME app expects.

function allocateAsciiBuffer(length) {
  return Buffer.alloc(length, "ascii");
}

function encodeChunk(str) {
  const b = allocateAsciiBuffer(str.length * 2);
  for (let i = 0, bi = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    b[bi++] = c >> 8;
    b[bi++] = c & 0xff;
  }
  return b.toString("base64").replace(/=+$/, "");
}

function decodeChunk(str) {
  const b = Buffer.from(str, "base64");
  const r = [];
  for (let i = 0; i < b.length; ) {
    r.push(String.fromCharCode((b[i++] << 8) | b[i++]));
  }
  return r.join("");
}

export function imapEncode(str) {
  return str.replace(/&/g, "&-").replace(/[^\x20-\x7e]+/g, (chunk) => {
    const body = (chunk === "&" ? "" : encodeChunk(chunk)).replace(/\//g, ",");
    return `&${body}-`;
  });
}

export function imapDecode(str) {
  return str.replace(/&([^-]*)-/g, (_, chunk) => (chunk === "" ? "&" : decodeChunk(chunk.replace(/,/g, "/"))));
}
