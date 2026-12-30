import PostalMime, { addressParser } from 'postal-mime';

/** The parts of a message, from its original bytes. */
export function parseMessage(raw) {
  return PostalMime.parse(raw);
}

const ADDRESS = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/;

/**
 * Everyone in To, Cc and Bcc, once each. `invalid` lists the entries without
 * a usable address: sending must stop on them instead of skipping someone.
 */
export function recipientsOf(message) {
  const addresses = new Map();
  const invalid = [];
  for (const { key, value } of message.headers) {
    if (!['to', 'cc', 'bcc'].includes(key)) continue;
    for (const { name, address } of addressParser(value, { flatten: true })) {
      if (ADDRESS.test(address)) addresses.set(address.toLowerCase(), address);
      else invalid.push(address || name);
    }
  }
  return { addresses: [...addresses.values()], invalid };
}
