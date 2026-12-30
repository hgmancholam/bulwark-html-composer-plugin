// Prepares the bytes to send. Only header lines change; the body is copied
// byte for byte, and every header not named here keeps its original bytes.

const toText = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return text;
};
const toBytes = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0));

function split(raw) {
  const bytes = new Uint8Array(raw);
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 10) continue;
    const next = bytes[i + 1] === 13 ? i + 2 : i + 1;
    if (bytes[next] !== 10) continue;
    const eol = bytes[i - 1] === 13 ? '\r\n' : '\n';
    // Each field with its folded lines and line breaks.
    const fields = toText(bytes.subarray(0, i + 1)).match(/[^\n]*\n(?:[ \t][^\n]*\n)*/g);
    return { fields, eol, rest: bytes.subarray(i + 1) };
  }
  throw new Error('The message has no end of headers');
}

function join(fields, rest) {
  const head = toBytes(fields.join(''));
  const out = new Uint8Array(head.length + rest.length);
  out.set(head);
  out.set(rest, head.length);
  return out;
}

/**
 * Throws when a header line could mean one thing to this code and another to
 * the parser or the mail server, so nobody is missed or revealed.
 */
export function checkHeaders(raw) {
  const { fields } = split(raw);
  if (!fields.every((field) => /^[!-9;-~]+:/.test(field) && !/\n[ \t]+\r?\n/.test(field))) throw new Error('Malformed header line');
}

const nameOf = (field) => field.slice(0, field.indexOf(':')).trim().toLowerCase();

/** Each header field, with its line breaks. */
export const headerFields = (raw) => split(raw).fields.map((line) => ({ name: nameOf(line), line }));

/** Puts the field where the old one was, or at the end; `null` removes it. */
function set(fields, name, line) {
  const key = name.toLowerCase();
  const at = fields.findIndex((field) => nameOf(field) === key);
  const kept = fields.filter((field) => nameOf(field) !== key);
  if (line !== null) kept.splice(at < 0 ? kept.length : at, 0, line);
  return kept;
}

const dateLine = (now, eol) => `Date: ${now.toUTCString().replace('GMT', '+0000')}${eol}`;

/** The saved message, ready to send as is (FR-10, FR-12, FR-13). */
export function prepareSend(raw, { now, messageId }) {
  let { fields, eol, rest } = split(raw);
  fields = set(fields, 'Bcc', null);
  fields = set(fields, 'Resent-Bcc', null);
  fields = set(fields, 'Date', dateLine(now, eol));
  if (!fields.some((field) => nameOf(field) === 'message-id')) fields.push(`Message-ID: <${messageId}>${eol}`);
  return join(fields, rest);
}

/**
 * A test copy for the user alone (FR-17). It gets a Message-ID of its own:
 * with the draft's, a mail program could drop the real message as a duplicate.
 */
export function prepareTest(raw, { now, messageId, to }) {
  if (!/^[\x21-\x7e]+@[\x21-\x7e]+$/.test(to) || /[<>,;:"]/.test(to)) throw new Error('Not a valid address for the test');
  let { fields, eol, rest } = split(raw);
  const subject = fields.find((field) => nameOf(field) === 'subject') ?? `Subject:${eol}`;
  const value = subject.slice(subject.indexOf(':') + 1);
  fields = set(fields, 'Subject', `Subject: [TEST]${/^\s/.test(value) ? '' : ' '}${value}`);
  fields = set(fields, 'To', `To: ${to}${eol}`);
  fields = set(fields, 'Cc', null);
  fields = set(fields, 'Bcc', null);
  fields = set(fields, 'Resent-Bcc', null);
  fields = set(fields, 'Date', dateLine(now, eol));
  fields = set(fields, 'Message-ID', `Message-ID: <${messageId}>${eol}`);
  return join(fields, rest);
}
