import PostalMime, { addressParser } from 'postal-mime';

/** postal-mime leaves out the encoding of text attachments, and without it they can be misread. */
class Parser extends PostalMime {
  collectAttachment(node, ...rest) {
    super.collectAttachment(node, ...rest);
    const file = this.attachments.at(-1);
    const { charset } = node.contentType.parsed.params;
    // It turns invitations into UTF-8.
    if (charset) file.charset = /^(?:text\/calendar|application\/ics)$/.test(file.mimeType) ? 'utf-8' : charset;
  }
}

/** The parts of a message, from its original bytes. */
export function parseMessage(raw) {
  return new Parser().parse(raw);
}

const ADDRESS = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/;
export const isAddress = (text) => ADDRESS.test(text ?? '');

/**
 * Everyone in To, Cc and Bcc (or only in `fields`), once each. `invalid` lists the entries without
 * a usable address: sending must stop on them instead of skipping someone.
 */
export function recipientsOf(message, fields = ['to', 'cc', 'bcc']) {
  const addresses = new Map();
  const invalid = [];
  for (const { key, value } of message.headers) {
    if (!fields.includes(key)) continue;
    for (const { name, address } of addressParser(value, { flatten: true })) {
      if (isAddress(address)) addresses.set(address.toLowerCase(), address);
      else invalid.push(address || name);
    }
  }
  return { addresses: [...addresses.values()], invalid };
}
