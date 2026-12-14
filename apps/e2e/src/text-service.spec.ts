import { expect, test } from '@playwright/test';

// through the gateway (baseURL), the only entry point; texts come from apps/text-service/data
const api = '/text-service';
const iliad = 'urn:cts:sample:iliad_1.txtparsed';

test('lists the sample works', async ({ request }) => {
  const res = await request.get(`${api}/texts`);
  expect(res.status()).toBe(200);
  expect((await res.json()).urns).toEqual(expect.arrayContaining([`${iliad}:`, 'urn:cts:sample:odyssey_1.txtparsed:']));
});

test('serves a line by URN', async ({ request }) => {
  const res = await request.get(`${api}/texts/${iliad}:1`);
  expect(res.status()).toBe(200);
  expect((await res.json()).nodes).toMatchObject([{ urn: [`${iliad}:1`], text: ['μῆνιν ἄειδε θεὰ Πηληϊάδεω Ἀχιλῆος'] }]);
});

test('serves a range and a content anchor', async ({ request }) => {
  const range = await (await request.get(`${api}/texts/${iliad}:1-3`)).json();
  expect(range.nodes).toHaveLength(3);

  const anchored = await (await request.get(`${api}/texts/${iliad}:1@${encodeURIComponent('Ἀχιλῆος')}[1]`)).json();
  expect(anchored.nodes[0].text[0]).toBe('Ἀχιλῆος');
});

test('gives a content hash', async ({ request }) => {
  const res = await (await request.get(`${api}/texts/hash/${iliad}:1`)).json();
  expect(res.hashes[0].hash).toMatch(/^[0-9a-f]{40}$/);
});
