import { expect, test } from 'vitest';
import { peopleOf, suggest } from '../src/lib/contacts.js';

const card = (name, ...addresses) => ({ name, emails: Object.fromEntries(addresses.map((address, i) => [i, { address }])) });

test('reads each usable address once, with the best name', () => {
  expect(peopleOf([
    card({ full: 'José Díaz' }, 'jose@example.org', 'not an address', 'josé@example.org'),
    card({ components: [{ kind: 'surname', value: 'Doe' }, { kind: 'given', value: 'Ann' }] }, 'ann@example.org'),
    card(undefined, 'team@example.org'),
    { organizations: { o: { name: 'Team' } }, emails: { e: { address: 'TEAM@example.org' } } },
    { kind: 'group', name: { full: 'All' }, members: { a: true } },
  ])).toEqual([
    { name: 'José Díaz', address: 'jose@example.org' },
    { name: 'Ann Doe', address: 'ann@example.org' },
    { name: 'Team', address: 'TEAM@example.org' },
  ]);
});

test('suggests by name or address, word starts first, without those already there', () => {
  const people = [['Daniel', 'd@example.org'], ['José Díaz', 'x@example.org'], ['Anna', 'a@example.org'], ['Joanan Anker', 'j@example.org']].map(([name, address]) => ({ name, address }));
  const names = (...args) => suggest(people, ...args).map(({ name }) => name);
  expect(names('an')).toEqual(['Anna', 'Joanan Anker', 'Daniel']);
  expect(names('jose d')).toEqual(['José Díaz']);
  expect(names('A@EXAMPLE')).toEqual(['Anna']);
  expect(names('an', [{ address: 'A@example.org' }])).toEqual(['Joanan Anker', 'Daniel']);
  expect(names(' ')).toEqual([]);
});
