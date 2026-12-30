// Imports the sample emails into alice's Drafts on the local test server.
import { readdirSync, readFileSync } from 'node:fs';

const SERVER = 'http://localhost:3100'; // Never a real server.
const headers = { Authorization: `Basic ${btoa('alice@example.org:test-pass-123')}` };
const ask = async (path, options) => {
  const res = await fetch(SERVER + path, options);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
};

const account = (await ask('/.well-known/jmap', { headers })).primaryAccounts['urn:ietf:params:jmap:mail'];
const call = async (method, args) => {
  const { methodResponses } = await ask('/jmap/', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: [[method, { accountId: account, ...args }, '0']] }),
  });
  return methodResponses[0][1];
};

const drafts = (await call('Mailbox/get', {})).list.find((box) => box.role === 'drafts').id;
const emails = {};
for (const file of readdirSync('test/fixtures')) {
  const { blobId } = await ask(`/jmap/upload/${account}/`, { method: 'POST', headers: { ...headers, 'Content-Type': 'message/rfc822' }, body: readFileSync(`test/fixtures/${file}`) });
  emails[file.replace('.eml', '')] = { blobId, mailboxIds: { [drafts]: true }, keywords: { $draft: true, $seen: true } };
}
const { created, notCreated } = await call('Email/import', { emails });
console.log('Imported:', Object.keys(created ?? {}).join(', '));
if (notCreated && Object.keys(notCreated).length) {
  console.error('Failed:', notCreated);
  process.exit(1);
}
