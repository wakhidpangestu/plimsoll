import { deployment, expect, test } from './help.ts';

const erc20 = deployment.contracts.TestProjectToken!.address;

test('one loan as JSON, with the sealed fields named and never valued', async ({ request }) => {
  const r = await request.get(`/api/loans/${deployment.loans.stopped}`);
  expect(r.status()).toBe(200);
  expect(r.headers()['access-control-allow-origin']).toBe('*');
  const j = await r.json();
  expect(j).toMatchObject({
    status: 'closed',
    ceiling: { amount: '1500000', windowSeconds: 600 },
    conduct: { overLimitProven: true },
  });
  expect(JSON.stringify(j)).not.toMatch(/0x[0-9a-f]{64}/i);
});

test('a token check adds up the running loans', async ({ request }) => {
  const j = await (await request.get(`/api/check/${erc20}`)).json();
  expect(Number(j.mostPerDay.amount)).toBeGreaterThanOrEqual(1_500_000);
  expect(j.loans.length).toBeGreaterThanOrEqual(4);
  const none = await (await request.get(`/api/check/0x${'1'.repeat(40)}`)).json();
  expect([none.mostPerDay, none.loans]).toEqual([null, []]);
});

test('the badge is an image that runs nothing', async ({ request }) => {
  const r = await request.get(`/api/badge/${erc20}.svg`);
  expect(r.headers()['content-type']).toContain('image/svg+xml');
  expect(r.headers()['content-security-policy']).toBe("default-src 'none'");
  const s = await r.text();
  expect(s).toContain('at most');
  expect(s).not.toMatch(/<script|onload|href/i);
});

test('bad requests get a clear answer and no cache', async ({ request }) => {
  for (const [path, status] of [
    ['/api/loans/x', 400],
    ['/api/loans/999999', 404],
    ['/api/check/0x12', 400],
    ['/api/nothing', 404],
  ] as const) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(status);
    expect(r.headers()['cache-control']).toBe('no-store');
    expect((await r.json()).error).toBeTruthy();
  }
  expect((await request.post('/api/loans/1')).status()).toBe(405);
});
