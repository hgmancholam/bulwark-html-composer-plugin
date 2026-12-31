import { isAddress } from './message.js';

const MOST = 8;
// "jose" also finds "José".
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function nameOf({ name, nicknames, organizations }) {
  const part = (kind) => name?.components?.find((each) => each.kind === kind)?.value;
  return name?.full?.trim() || [part('given'), part('surname')].filter(Boolean).join(' ') || Object.values(nicknames ?? {})[0]?.name || Object.values(organizations ?? {})[0]?.name || '';
}

/** Each address of the contact cards, once. Groups have none of their own and are left out. */
export function peopleOf(cards) {
  const people = new Map();
  for (const card of cards) {
    for (const { address } of Object.values(card.emails ?? {})) {
      // The same addresses that can be saved.
      if (!isAddress(address) || !/^[\x21-\x7e]+$/.test(address)) continue;
      const key = address.toLowerCase();
      const name = nameOf(card);
      if (!people.get(key)?.name) people.set(key, { name: name.toLowerCase() === key ? '' : name, address });
    }
  }
  return [...people.values()];
}

/** The people that match what is typed, those where a word starts with it first. `taken` are already in the field. */
export function suggest(people, typed, taken = []) {
  const query = plain(typed.trim());
  if (!query) return [];
  const used = new Set(taken.map(({ address }) => address.toLowerCase()));
  const starts = [];
  const inside = [];
  for (const person of people) {
    if (used.has(person.address.toLowerCase())) continue;
    const text = plain(`${person.name} ${person.address}`);
    let at = text.indexOf(query);
    if (at < 0) continue;
    while (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1])) at = text.indexOf(query, at + 1);
    (at < 0 ? inside : starts).push(person);
  }
  return [...starts, ...inside].slice(0, MOST);
}
