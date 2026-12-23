import { readFileSync } from 'node:fs';

import { expect, open, pass, rpc, test } from './help.ts';

test('a judge sees the dump stopped, without a wallet', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('read from the chain just now')).toBeVisible();
  await page.getByRole('button', { name: 'Exchange reviewer' }).click();
  await expect(page.getByText('650,000 used of a private quota of 1,000,000')).toBeVisible();
  await page.getByRole('link', { name: 'See a dump get stopped' }).click();
  await expect(page.getByText('The desk asked for more than its quota.')).toBeVisible();
  await page.getByRole('button', { name: 'Open as the demo reviewer' }).click();
  await expect(page.getByText('Yes. The loan is stopped')).toBeVisible();
  await expect(page.getByText(/^300,000\s*DEMO$/)).toBeVisible();
});

test('a holder checks a token and gets the worst day', async ({ page }) => {
  await page.goto('/#/loans');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText('That is not an address.')).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo token' }).click();
  await expect(page.getByText(/At most [\d,]+ DEMO can leave these vaults in any 24 hours/)).toBeVisible();
  await expect(page.getByAltText('Badge with the most')).toBeVisible();
  await page.goto(`/#/loans/of/0x${'1'.repeat(40)}`);
  await expect(page.getByText('That does not mean there is no loan.')).toBeVisible();
});

test('one loan, from offer to public proof, by four people', async ({ browser, page: _ }) => {
  const [, , , , project, desk, exchange, stranger] = await rpc<string[]>('eth_accounts');

  const p = await open(browser, project, '/#/new');
  await p.getByRole('button', { name: 'Encrypt and offer' }).click();
  await expect(p.getByText('Enter the desk’s wallet address.')).toBeVisible();
  await p.getByLabel('Desk', { exact: true }).fill(desk!);
  await p.getByLabel('Per', { exact: true }).selectOption('600');
  await p.getByLabel('Venue 1 address').fill(exchange!);
  await p.getByRole('button', { name: 'Add a venue' }).click();
  await p.getByLabel('Venue 2 address').fill(desk!);
  await p.getByLabel('Venue 2 payout').selectOption('c');
  await p.getByRole('button', { name: 'Encrypt and offer' }).click();
  await p.waitForURL(/#\/loans\/\d+$/, { timeout: 90_000 });
  const path = new URL(p.url()).hash;
  await expect(p.getByText('Copy the link for the desk')).toBeVisible();

  const d = await open(browser, desk, `/${path}`);
  const look = async () => {
    await d.getByRole('button', { name: 'Open with my wallet' }).click();
    await expect(d.getByRole('button', { name: 'Seal it again' })).toBeVisible();
  };
  const release = async (amount: string) => {
    await d.getByLabel('Amount in DEMO').fill(amount);
    await d.getByRole('button', { name: 'Release', exact: true }).click();
  };
  await look();
  await d.getByRole('button', { name: 'Accept these terms' }).click();
  await expect(d.getByText('Release to a venue')).toBeVisible();

  await look();
  await release('60000');
  await expect(d.getByText('60,000 DEMO reached the venue')).toBeVisible();
  await look();
  await expect(d.getByText('40,000 DEMO left for now')).toBeVisible();
  await d.getByLabel('Release to a venue').selectOption('1');
  await release('30000');
  await expect(d.getByText('Sent. Open the loan again')).toBeVisible();
  await d.getByLabel('Give tokens back').fill('5000');
  await d.getByRole('button', { name: 'Give back' }).click();
  await expect(d.getByText('Returned. Plimsoll never takes more than you owe.')).toBeVisible();

  await look();
  await d.getByLabel('Amount in DEMO').fill('500000');
  await expect(d.getByText('This is over your quota.')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Release', exact: true })).toBeDisabled();
  await d.getByText('This is over your quota.').click();
  await d.getByRole('button', { name: 'Release', exact: true }).click();
  await expect(d.getByText(/reached the venue|Sent\. Open/)).toBeVisible();
  await look();
  await expect(d.getByText('Yes. The loan is stopped')).toBeVisible();

  await pass(120);
  const s = await open(browser, stranger, `/${path}`);
  await expect(s.getByText('Only the project, the desk')).toBeVisible();
  await s.getByRole('button', { name: 'Prove the desk' }).click();
  await expect(s.getByText('Proven: the desk asked for more than its quota.')).toBeVisible();

  await p.reload();
  await p.getByRole('button', { name: 'Connect wallet' }).click();
  await p.getByRole('button', { name: 'Close and take the rest back' }).click();
  await expect(p.getByText('Closed. What was left is back in your wallet.')).toBeVisible();
});

test('a project lends its own ERC-20', async ({ browser, page: _ }) => {
  const [, project, , , , desk, exchange] = await rpc<string[]>('eth_accounts');
  // A token Plimsoll has never seen, so the page also has to create its sealed version.
  const { bytecode } = JSON.parse(
    readFileSync('../artifacts/contracts/test/TestProjectToken.sol/TestProjectToken.json', 'utf8'),
  );
  const hash = await rpc('eth_sendTransaction', [{ from: project, data: bytecode, gas: '0x2dc6c0' }]);
  const { contractAddress: erc20 } = await rpc<{ contractAddress: string }>('eth_getTransactionReceipt', [hash]);
  const p = await open(browser, project, '/#/new');
  await p.getByText('Your own token').click();
  await p.getByLabel('Token address').fill(`0x${'2'.repeat(40)}`);
  await expect(p.getByText('There is no ERC-20 token at this address')).toBeVisible();
  await p.getByLabel('Token address').fill(erc20);
  await expect(p.getByText('also creates its sealed version')).toBeVisible();
  await p.getByLabel('Desk', { exact: true }).fill(desk!);
  await p.getByLabel('Venue 1 address').fill(exchange!);
  await expect(p.getByText('at least 20 days')).toBeVisible();
  await p.getByRole('button', { name: 'Encrypt and offer' }).click();
  await p.waitForURL(/#\/loans\/\d+$/, { timeout: 90_000 });
  await p.goto('/#/new');
  await p.getByText('Your own token').click();
  await p.getByLabel('Token address').fill(erc20);
  await expect(p.getByText('with a sealed version at')).toBeVisible();
});
