import AxeBuilder from '@axe-core/playwright';

import { deployment, expect, test, watch } from './help.ts';

const PAGES = [
  ['home', '/'],
  ['loans', '/#/loans'],
  ['token check', `/#/loans/of/${deployment.contracts.TestProjectToken!.address}`],
  ['loan', `/#/loans/${deployment.loans.stopped}`],
  ['new loan', '/#/new'],
  ['guide', '/#/docs/guide'],
  ['privacy', '/#/docs/privacy'],
  ['contracts', '/#/docs/contracts'],
] as const;

const DEVICES = [
  ['small phone', 320, 568],
  ['phone', 390, 844],
  ['large phone', 430, 932],
  ['phone on its side', 844, 390],
  ['folded open', 673, 841],
  ['tablet', 820, 1180],
  ['laptop', 1280, 720],
  ['desktop', 1920, 1080],
  ['wide', 2560, 1440],
] as const;

for (const [device, width, height] of DEVICES)
  test(`fits a ${device}, ${width} by ${height}`, async ({ browser, page: _ }) => {
    const touch = width < 1000;
    const c = await browser.newContext({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'reduce',
    });
    const page = await c.newPage();
    watch(page);
    for (const [name, path] of PAGES) {
      await page.goto(path);
      await page.locator('main h1').first().waitFor();
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth - window.innerWidth;
        // Controls a thumb has to hit. Links inside running text are exempt, as in WCAG 2.5.8.
        const small = [
          ...document.querySelectorAll<HTMLElement>(
            'button, select, input:not([type=radio]):not([type=checkbox]), nav a, .btn',
          ),
        ]
          .filter((e) => e.offsetParent && !e.closest('p'))
          .map((e) => ({ e, b: e.getBoundingClientRect() }))
          .filter(({ b }) => b.height > 0 && (b.height < 24 || b.width < 24))
          .map(({ e }) => e.innerText || e.getAttribute('aria-label') || e.tagName);
        return { wide, small };
      });
      expect.soft(r, `${name} on a ${device}`).toEqual({ wide: 0, small: [] });
    }
    await c.close();
  });

test('the words under the line never run into the black hole, at any width', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Never more than').first().waitFor();
  for (const path of ['/', `/#/loans/${deployment.loans.running}`, '/#/new']) {
    await page.goto(path);
    await page.waitForTimeout(500);
    await page.locator('[data-hole]').first().waitFor();
    await page.locator('[data-words]').first().waitFor();
    const hits: string[] = [];
    for (let width = 320; width <= 2000; width += 40) {
      await page.setViewportSize({ width, height: 900 });
      const gap = await page.evaluate(() => {
        const b = document.querySelector('[data-hole]')!.getBoundingClientRect();
        const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2];
        const text = document.createRange();
        text.selectNodeContents(document.querySelector('[data-words]')!);
        // The bright ring reaches a quarter of the box from its centre.
        return Math.min(
          ...[...text.getClientRects()].map(
            (r) =>
              Math.hypot(cx - Math.min(Math.max(cx, r.left), r.right), cy - Math.min(Math.max(cy, r.top), r.bottom)) -
              b.width / 4,
          ),
        );
      });
      if (gap < 0) hits.push(`${width}: ${Math.round(gap)}px`);
    }
    expect.soft(hits, path).toEqual([]);
  }
});

for (const [name, path] of PAGES)
  test(`${name} has no accessibility violations`, async ({ browser, page: _ }) => {
    const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const page = await c.newPage();
    watch(page);
    await page.goto(path);
    await page.locator('main h1').first().waitFor();
    await page.waitForTimeout(900);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    await c.close();
  });

test('the wallet menu has no accessibility violations and keeps the keyboard inside', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(500);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]!.html}`)).toEqual([]);
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => document.activeElement === document.body || !!document.activeElement!.closest('dialog'),
      ),
    ).toBe(true);
  }
});

test('works from the keyboard alone', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('read from the chain just now')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByText('Skip to content')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Offer a loan' }).last()).toBeVisible();
  const reviewer = page.getByRole('button', { name: 'Exchange reviewer' });
  for (let i = 0; i < 12 && !(await reviewer.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(reviewer).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('used of a private quota')).toBeVisible();
});

test('still explains itself without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await expect(page.locator('.hull img[src="/hole-720.webp"]')).toBeVisible();
  await expect(page.getByText('Never more than 1,500,000 DEMO in any 24 hours').first()).toBeVisible();
});

test('draws the ship where there is a graphics chip', async ({ page }) => {
  // The test machine has none, so it pretends.
  await page.addInitScript(() => {
    const proto = WebGLRenderingContext.prototype as unknown as { getExtension: (name: string) => unknown };
    const ask = proto.getExtension;
    proto.getExtension = function (name) {
      return name === 'WEBGL_debug_renderer_info' ? null : ask.call(this, name);
    };
  });
  await page.goto('/');
  const canvas = page.locator('.hull canvas');
  await expect(canvas).toHaveCount(1);
  await expect(canvas).toHaveCSS('opacity', '1');
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(400);
});
