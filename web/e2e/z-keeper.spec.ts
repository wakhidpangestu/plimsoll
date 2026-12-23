import { execFileSync } from 'node:child_process';

import { deployment, expect, pass, test } from './help.ts';

const keeper = (...args: string[]) =>
  execFileSync(process.execPath, ['keeper/index.ts', '--local', ...args], { cwd: '..', encoding: 'utf8' });

/** Last on purpose: it moves the chain by a day and then by the whole term. */
test('the keeper proves conduct after a day, closes at maturity, and then has nothing to do', async ({ page }) => {
  const id = deployment.loans.running;
  await pass(86_400);
  expect(keeper('--dry')).toContain(`would requestConduct for loan ${id}`);
  const day = keeper();
  expect(day).toContain(`loan ${id}: requestConduct`);
  expect(day).toContain(`loan ${id}: proveConduct`);
  await page.goto(`/#/loans/${id}`);
  await expect(page.getByText('Inside its quota until')).toBeVisible();

  await pass(90 * 86_400);
  const end = keeper();
  expect(end).toContain(`loan ${id}: close`);
  await page.reload();
  await expect(page.getByText('Inside its quota for the whole loan.')).toBeVisible();
  expect(keeper()).toContain('0 steps done');
});
