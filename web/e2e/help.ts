import { readFileSync } from 'node:fs';

import { test as base, expect, type Browser, type Page } from '@playwright/test';

const RPC = 'http://127.0.0.1:8545';
export async function rpc<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = (await r.json()) as { result: T; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
export const pass = async (sec: number) => {
  await rpc('evm_increaseTime', [sec]);
  await rpc('evm_mine');
};
export const deployment = JSON.parse(readFileSync('../deployments/local.json', 'utf8')) as {
  contracts: Record<string, { address: string }>;
  loans: Record<string, string>;
};

/** A browser wallet that signs with one of the local node's unlocked accounts. */
const wallet = ([account, url]: [string, string]) => {
  const provider = {
    on() {},
    removeListener() {},
    async request({ method, params }: { method: string; params?: unknown[] }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params ?? [] }),
      });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
      return j.result;
    },
  };
  // As real wallets do (EIP-6963).
  const info = {
    uuid: 'e2e',
    rdns: 'test.wallet',
    name: 'Test Wallet',
    icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
  };
  const announce = () =>
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info, provider } }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
};

export async function open(browser: Browser, account: string | undefined, path: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  if (account) await page.addInitScript(wallet, [account, RPC] as [string, string]);
  watch(page);
  await page.goto(path);
  if (account) {
    await page.getByRole('button', { name: 'Connect wallet' }).click();
    await page.getByRole('button', { name: 'Test Wallet' }).click();
  }
  return page;
}

/** Every test fails on a page error, a console error or a failed request. */
export const problems: string[] = [];
export function watch(page: Page) {
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
}
export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ page }, use) => {
      problems.length = 0;
      watch(page);
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
