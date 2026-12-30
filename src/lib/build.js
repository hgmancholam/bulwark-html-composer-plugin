import { addressParser } from 'postal-mime';
import { isAddress } from './message.js';
import { headerFields } from './outgoing.js';

const EOL = '\r\n';
const utf8 = new TextEncoder();

function base64(bytes) {
  const parts = [];
  // A multiple of 57 bytes, so every chunk ends with a full line of 76.
  for (let i = 0; i < bytes.length; i += 57 * 512) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 57 * 512))));
  return parts.join('').replace(/.{76}(?=.)/g, `$&${EOL}`);
}

function quotedPrintable(text) {
  return text.replace(/\r\n?/g, '\n').split('\n').map((line) => {
    const bytes = utf8.encode(line);
    const pieces = Array.from(bytes, (byte, i) => {
      const plain = (byte > 32 && byte < 127 && byte !== 61) || ((byte === 32 || byte === 9) && i < bytes.length - 1);
      return plain ? String.fromCharCode(byte) : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    });
    let out = '';
    let width = 0;
    for (const piece of pieces) {
      if (width + piece.length > 75) {
        out += `=${EOL}`;
        width = 0;
      }
      out += piece;
      width += piece.length;
    }
    return out;
  }).join(EOL);
}

const oneLine = (text) => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** Header text: as is when it is short ASCII, else in encoded words. */
function words(value) {
  const text = oneLine(value);
  if (/^[\x20-\x7e]{0,60}$/.test(text) && !text.includes('=?')) return text;
  const chunks = [''];
  for (const char of text) {
    if (utf8.encode(chunks.at(-1) + char).length > 42) chunks.push('');
    chunks[chunks.length - 1] += char;
  }
  return chunks.map((chunk) => `=?utf-8?B?${btoa(String.fromCharCode(...utf8.encode(chunk)))}?=`).join(`${EOL} `);
}

function person({ name = '', address }) {
  const text = oneLine(name);
  if (!text) return address;
  return `${/^[\x20-\x7e]{1,60}$/.test(text) && !text.includes('=?') ? `"${text.replace(/["\\]/g, '\\$&')}"` : words(text)} <${address}>`;
}

/** Each person typed in a field, in order, and whether the address can be used. */
export const splitPeople = (text) =>
  addressParser(text.replace(/\s*\n\s*/g, ' '), { flatten: true }).map(({ name, address }) => ({ name, address, valid: isAddress(address) && /^[\x21-\x7e]+$/.test(address) }));

/** The people typed in a field. `invalid` lists what has no usable address. */
export function readPeople(text) {
  const all = splitPeople(text);
  return { people: all.filter(({ valid }) => valid).map(({ name, address }) => ({ name, address })), invalid: all.filter(({ valid }) => !valid).map(({ name, address }) => address || name) };
}

export const writePeople = (list) => [list ?? []].flat().flatMap((entry) => entry.group ?? entry).map(({ name, address }) => (name ? `"${name.replace(/["\\]/g, '\\$&')}" <${address}>` : address)).join(', ');

const cidOf = (file) => file.contentId?.replace(/^<|>$/g, '');

/** Whether the HTML shows this file as an embedded image. */
export function isUsed(html, file) {
  const cid = cidOf(file);
  return Boolean(cid) && [cid, encodeURIComponent(cid), cid.replace(/&/g, '&amp;')].some((each) => html.includes(`cid:${each}`));
}

const part = (headers, body) => [...headers, '', body].join(EOL);

function filePart(file, inline) {
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.mimeType) ? file.mimeType : 'application/octet-stream';
  const name = oneLine(file.filename || 'file').replace(/["\\/]/g, '_');
  const ascii = /^[\x20-\x7e]{1,60}$/.test(name);
  return part([
    // Without its method an invitation is only a file.
    `Content-Type: ${type}${/^[a-z]+$/i.test(file.method ?? '') ? `; method=${file.method}` : ''}${/^[\w.:+-]+$/.test(file.charset ?? '') ? `; charset=${file.charset}` : ''}`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: ${inline ? 'inline' : 'attachment'};${EOL} ${ascii ? `filename="${name}"` : `filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`}`,
    ...(cidOf(file) ? [`Content-ID: <${cidOf(file).replace(/[\s<>]/g, '')}>`] : []),
  ], base64(new Uint8Array(file.content)));
}

const textPart = (type, text) => part([`Content-Type: text/${type}; charset=utf-8`, 'Content-Transfer-Encoding: quoted-printable'], quotedPrintable(text));

function multipart(type, parts) {
  if (parts.length === 1) return parts[0];
  const boundary = `=_${crypto.randomUUID()}`;
  return part([`Content-Type: multipart/${type};${EOL} boundary="${boundary}"`], [...parts.flatMap((each) => [`--${boundary}`, each]), `--${boundary}--`, ''].join(EOL));
}

// Outlook reads one and most others the other, as Bulwark's editor writes them.
const PRIORITIES = { high: ['X-Priority: 1 (Highest)', 'Importance: high'], low: ['X-Priority: 5 (Lowest)', 'Importance: low'] };

/** The options a message was saved with. `receipt` is true for its sender, or another address. */
export function readOptions({ headers, from }) {
  const value = (name) => headers.find(({ key }) => key === name)?.value ?? '';
  const [asked] = readPeople(value('disposition-notification-to')).people;
  const level = parseInt(value('x-priority'), 10) || { high: 1, low: 5 }[value('importance').trim().toLowerCase()];
  return {
    receipt: asked ? asked.address.toLowerCase() === [from ?? []].flat()[0]?.address?.toLowerCase() || asked.address : false,
    priority: level <= 2 ? 'high' : level >= 4 ? 'low' : 'normal',
  };
}

// Written again below. The Message-ID goes because the message is another one.
const REPLACED = /^(?:from|to|cc|bcc|subject|date|message-id|mime-version|disposition-notification-to|importance|x-priority|x-msmail-priority|content-[\w-]+)$/;

/**
 * The bytes of a draft. `original` is the message it was opened from: its
 * other headers, such as List-Unsubscribe, are kept.
 */
export function buildMessage({ original, from, to, cc, bcc, subject, html, text, files, receipt, priority }, now = new Date()) {
  const lists = { To: to, Cc: cc, Bcc: bcc };
  const kept = original ? headerFields(original).filter(({ name }) => !REPLACED.test(name)).map(({ line }) => line.replace(/\r?\n$/, '').replace(/\r?\n/g, EOL)) : [];
  const head = [
    `From: ${person(from)}`,
    ...Object.entries(lists).filter(([, people]) => people.length > 0).map(([name, people]) => `${name}: ${people.map(person).join(`,${EOL} `)}`),
    `Subject: ${words(subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    ...(receipt ? [`Disposition-Notification-To: ${receipt === true ? from.address : receipt}`] : []),
    ...(PRIORITIES[priority] ?? []),
    ...kept,
    'MIME-Version: 1.0',
  ];
  const inline = files.filter((file) => isUsed(html, file));
  const body = multipart('mixed', [
    multipart('alternative', [textPart('plain', text), multipart('related', [textPart('html', html), ...inline.map((file) => filePart(file, true))])]),
    ...files.filter((file) => !inline.includes(file)).map((file) => filePart(file, false)),
  ]);
  // Kept headers may hold any byte, so this is not UTF-8. Everything written here is ASCII.
  return Uint8Array.from(`${head.join(EOL)}${EOL}${body}${EOL}`, (char) => char.charCodeAt(0));
}

/** Why a message cannot be edited without breaking it, or undefined. */
export function uneditable(raw) {
  const text = new TextDecoder('latin1').decode(raw);
  return /^content-type:\s*(?:multipart\/(?:signed|encrypted)|message\/|application\/(?:x-)?pkcs7)/im.test(text) ? 'edit.uneditable' : undefined;
}
