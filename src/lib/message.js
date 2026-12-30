import PostalMime, { addressParser } from 'postal-mime';

/** The parts of a message, from its original bytes. */
export function parseMessage(raw) {
  return PostalMime.parse(raw);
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
