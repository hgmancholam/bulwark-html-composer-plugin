import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';

const SERVER = 'http://localhost:3100'; // Never a real server.

/** Direct access to a local mailbox, to check what really arrived. */
export async function mailbox(user) {
  const headers = { Authorization: `Basic ${btoa(`${user}@example.org:test-pass-123`)}` };
  const account = (await (await fetch(`${SERVER}/.well-known/jmap`, { headers })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];
  const call = async (method, args) => {
    const body = JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', 'urn:ietf:params:jmap:contacts'], methodCalls: [[method, { accountId: account, ...args }, '0']] });
    return (await (await fetch(`${SERVER}/jmap/`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body })).json()).methodResponses[0][1];
  };
  const folders = (await call('Mailbox/get', {})).list;
  const folder = (role) => folders.find((each) => each.role === role).id;
  return {
    /** Adds a contact and returns what deletes it. */
    async addContact(name, address) {
      const { list } = await call('AddressBook/get', {});
      const { created, notCreated } = await call('ContactCard/set', { create: { c: { '@type': 'Card', version: '1.0', kind: 'individual', addressBookIds: { [list[0].id]: true }, name: { full: name }, emails: { e: { address } } } } });
      expect(created?.c, JSON.stringify(notCreated)).toBeTruthy();
      return () => call('ContactCard/set', { destroy: [created.c.id] });
    },
    async addDraft(source) {
      const { blobId } = await (await fetch(`${SERVER}/jmap/upload/${account}/`, { method: 'POST', headers: { ...headers, 'Content-Type': 'message/rfc822' }, body: source })).json();
      const { created } = await call('Email/import', { emails: { draft: { blobId, mailboxIds: { [folder('drafts')]: true }, keywords: { $draft: true, $seen: true } } } });
      expect(created?.draft).toBeTruthy();
    },
    /** Deletes the messages with this subject from every folder. */
    async remove(subject) {
      // Not by subject: the server's search index lags behind new messages.
      const { ids } = await call('Email/query', { limit: 500 });
      const { list } = await call('Email/get', { ids, properties: ['subject'] });
      await call('Email/set', { destroy: list.filter((email) => email.subject === subject).map((email) => email.id) });
    },
    /** Cancels the scheduled sends of this subject and returns their times. */
    async cancelScheduled(subject) {
      const { list } = await call('EmailSubmission/get', { ids: null });
      const pending = list.filter(({ undoStatus }) => undoStatus === 'pending');
      const { list: emails } = await call('Email/get', { ids: pending.map(({ emailId }) => emailId), properties: ['subject'] });
      const own = pending.filter(({ emailId }) => emails.find(({ id }) => id === emailId)?.subject === subject);
      const { updated } = await call('EmailSubmission/set', { update: Object.fromEntries(own.map(({ id }) => [id, { undoStatus: 'canceled' }])) });
      expect(Object.keys(updated ?? {})).toHaveLength(own.length);
      return own.map(({ sendAt }) => sendAt);
    },
    /** The sources of the messages with this subject in a folder. */
    async find(role, subject) {
      const { ids } = await call('Email/query', { filter: { inMailbox: folder(role) }, sort: [{ property: 'receivedAt', isAscending: false }], limit: 100 });
      const { list } = await call('Email/get', { ids, properties: ['subject', 'blobId'] });
      return Promise.all(list.filter((email) => email.subject === subject).map(async ({ blobId }) => (await fetch(`${SERVER}/jmap/download/${account}/${blobId}/m.eml?accept=message/rfc822`, { headers })).text()));
    },
  };
}

export const head = (source) => source.slice(0, source.indexOf('\r\n\r\n'));
export const body = (source) => source.slice(source.indexOf('\r\n\r\n')).trimEnd();

const created = [];

/** Deletes what the tests of this file created, so the samples stay in view. */
export async function cleanUp() {
  for (const { subject, ...boxes } of created.splice(0)) await Promise.all(Object.values(boxes).flatMap((box) => [box.remove(subject), box.remove(`${subject} 2`), box.remove(`[TEST] ${subject}`)]));
}

/** A subject of its own, whose messages are deleted after the test. */
export async function track() {
  const subject = `Send test ${crypto.randomUUID()}`;
  const [alice, bob, carol] = await Promise.all([mailbox('alice'), mailbox('bob'), mailbox('carol')]);
  created.push({ subject, alice, bob, carol });
  return { subject, alice, bob, carol };
}

/** A new draft of the newsletter sample: Bcc, List-Unsubscribe, images and plain text. */
export async function newDraft(change = (source) => source) {
  const subject = `Send test ${crypto.randomUUID()}`;
  const source = change(readFileSync('test/fixtures/bcc-unsubscribe.eml', 'latin1'))
    .replace(/^Subject: .*$/m, `Subject: ${subject}`)
    .replace(/^Message-ID: .*$/m, `Message-ID: <${crypto.randomUUID()}@example.org>`);
  const alice = await mailbox('alice');
  await alice.addDraft(source);
  const [bob, carol] = [await mailbox('bob'), await mailbox('carol')];
  created.push({ subject, alice, bob, carol });
  return { subject, source, alice, bob, carol };
}
