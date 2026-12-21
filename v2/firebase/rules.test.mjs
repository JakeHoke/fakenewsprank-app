import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {after, before, test} from 'node:test';
import {assertFails, assertSucceeds, initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {Timestamp, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc} from 'firebase/firestore';
import {getMetadata, listAll, ref, uploadBytes} from 'firebase/storage';

const projectId = 'demo-fnp-firebase-v2';
const bucket = 'gs://' + projectId + '.appspot.com';
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
let env;
const path = {
  draft: 'users/alice/drafts/fictional-draft',
  job: 'users/alice/jobs/fictional-job',
  balance: 'users/alice/credits/balance',
  report: 'reports/fictional-report',
  ledger: 'creditLedger/fictional-ledger',
  payment: 'paymentEvents/fictional-event',
  storage: 'drafts/alice/fictional-draft/original.png'
};
const story = {
  status: 'published', title: 'The fictional mayor is a dog',
  description: 'Clearly labeled synthetic data.',
  bodyText: 'The fictional village voted for a dog.',
  publishedAt: Timestamp.fromMillis(1790000000000),
  imageKey: 'demo-artwork'
};
const db = (uid, claims = {}) => uid ? env.authenticatedContext(uid, claims).firestore() : env.unauthenticatedContext().firestore();
const storage = (uid, claims = {}) => uid ? env.authenticatedContext(uid, claims).storage(bucket) : env.unauthenticatedContext().storage(bucket);
const get = (db, name) => getDoc(doc(db, name));

before(async () => {
  // Fail before contacting any Firebase service if someone runs this directly.
  if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
      !/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_STORAGE_EMULATOR_HOST || '')) {
    throw Error('Run with npm test using the loopback demo emulators only.');
  }
  env = await initializeTestEnvironment({
    projectId,
    firestore: {rules: read('./firestore.rules')},
    storage: {rules: read('./storage.rules')}
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const admin = context.firestore();
    await Promise.all([
      setDoc(doc(admin, path.draft), {title: 'Private draft'}),
      setDoc(doc(admin, path.job), {status: 'queued'}),
      setDoc(doc(admin, path.balance), {balance: 5}),
      setDoc(doc(admin, 'users/alice/credits/internal'), {owner: 'alice'}),
      setDoc(doc(admin, path.report), {privateEvidence: 'synthetic only'}),
      setDoc(doc(admin, path.ledger), {delta: 5}),
      setDoc(doc(admin, path.payment), {status: 'synthetic'}),
      setDoc(doc(admin, 'articles/legacy'), {status: 'published'}),
      setDoc(doc(admin, 'publicArticles/correct'), story),
      setDoc(doc(admin, 'publicArticles/withdrawn'), {...story, status: 'removed'}),
      setDoc(doc(admin, 'publicArticles/erroneous'), {...story, ownerUid: 'alice'}),
      setDoc(doc(admin, 'publicArticles/nested'), {...story, bodyText: {raw: 'private'}}),
      uploadBytes(ref(context.storage(bucket), path.storage), Uint8Array.from([1, 2, 3]))
    ]);
  });
});
after(async () => { if (env) await env.cleanup(); });

test('even an owner cannot directly read private drafts, jobs or balances', async () => {
  for (const client of [db(), db('alice'), db('bob'), db('alice', {admin: true})]) {
    for (const name of [path.draft, path.job, path.balance, 'users/alice/credits/internal']) {
      await assertFails(get(client, name));
    }
    for (const name of ['drafts', 'jobs', 'credits']) {
      await assertFails(getDocs(collection(client, 'users/alice/' + name)));
      await assertFails(getDocs(collectionGroup(client, name)));
    }
  }
});

test('reports, raw payment/credit records and legacy collection are private', async () => {
  for (const client of [db(), db('alice'), db('alice', {admin: true})]) {
    for (const name of [path.report, path.ledger, path.payment, 'articles/legacy']) {
      await assertFails(get(client, name));
    }
  }
});

test('only published, scalar projections can be fetched; list is not public', async () => {
  const anon = db();
  assert.equal((await assertSucceeds(get(anon, 'publicArticles/correct'))).get('title'), story.title);
  for (const id of ['withdrawn', 'erroneous', 'nested']) {
    await assertFails(get(anon, 'publicArticles/' + id));
  }
  await assertFails(getDocs(collection(anon, 'publicArticles')));
});

test('clients cannot create, mutate, promote or delete backend records', async () => {
  const alice = db('alice', {admin: true});
  await assertFails(setDoc(doc(alice, 'users/alice/drafts/new'), {title: 'Attempt'}));
  await assertFails(updateDoc(doc(alice, path.draft), {status: 'published'}));
  await assertFails(updateDoc(doc(alice, path.job), {status: 'complete'}));
  await assertFails(updateDoc(doc(alice, path.balance), {balance: 500}));
  await assertFails(setDoc(doc(alice, 'publicArticles/forged'), story));
  await assertFails(deleteDoc(doc(alice, 'publicArticles/correct')));
  await assertFails(setDoc(doc(alice, 'reports/forged'), {body: 'Attempt'}));
});

test('Storage denies client access even on public-looking paths', async () => {
  for (const client of [storage(), storage('alice', {admin: true}), storage('bob')]) {
    await assertFails(getMetadata(ref(client, path.storage)));
    await assertFails(listAll(ref(client, 'drafts/alice')));
    await assertFails(uploadBytes(ref(client, 'public/correct/image.png'), Uint8Array.from([1, 2, 3])));
  }
});
