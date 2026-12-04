// E2E smoke (Plan 14.8): two real browsers, create room, join by code, start, finish setup, roll,
// build, end turn, then one player reloads and reconnects with the same identity.
//
// The board is a WebGL canvas, so piece placement goes through the Socket.IO protocol via a bot
// helper (scripts/bot-core.ts, protocol + PlayerView only). Everything else is real UI: lobby,
// roll and end-turn buttons, and DOM assertions on the HUD (turn owner, phase text, scoreboard)
// plus a pixel check that the canvas is not blank.
//
// A player has one socket: when the helper takes a seat over, the browser's own socket stops
// getting updates, so that page is reloaded afterwards (which also exercises rejoin).
import { expect, test, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import type { Bot as BotType } from '../../../scripts/bot-core';

// scripts/e2e.mjs bundles the bot (shared rules + socket.io-client) into one plain JS file,
// because Playwright cannot load the TypeScript workspace package with its JSON import by itself.
const bundle = process.env.E2E_BOT_BUNDLE;
if (!bundle) throw new Error('E2E_BOT_BUNDLE is not set. Run the tests with "npm run test:e2e".');
const { Bot } = (await import(pathToFileURL(bundle).href)) as { Bot: typeof BotType };
type Bot = BotType;

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

interface Identity {
  code: string;
  playerId: string;
  token: string;
}

const identityOf = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem('catan.identity') ?? 'null') as Identity | null,
  );

async function nameField(page: Page, name: string) {
  await page.getByLabel('Your name').fill(name);
}

/** Counts distinct colours in the board canvas screenshot: a blank canvas has one or two. */
async function canvasColours(page: Page): Promise<number> {
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const png = await canvas.screenshot();
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4 * 7)
      seen.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
    return seen.size;
  }, png.toString('base64'));
}

async function expectBoardDrawn(page: Page) {
  await expect
    .poll(() => canvasColours(page), { message: 'board canvas should not be blank' })
    .toBeGreaterThan(8);
}

/** Take a seat over with a protocol client, run `fn`, hand the seat back and reload the page. */
async function viaProtocol(page: Page, fn: (bot: Bot) => Promise<void>) {
  const id = await identityOf(page);
  if (!id) throw new Error('page has no saved identity');
  const bot = new Bot({ url: BASE, name: 'helper', seed: 7 });
  await bot.connect();
  await bot.rejoin(id);
  await bot.waitForView(() => true);
  try {
    await fn(bot);
  } finally {
    bot.stop();
  }
  await page.reload();
}

test('two players: lobby, setup, roll, build, end turn, reload and reconnect', async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  // The first-run tutorial offer would cover the lobby: this test is not about it.
  for (const ctx of [ctxA, ctxB])
    await ctx.addInitScript(() => localStorage.setItem('catan.tutorial', 'never'));
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors: string[] = [];
  for (const [who, p] of [
    ['A', a],
    ['B', b],
  ] as const) {
    p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  }

  // ---- lobby through the real UI ----
  await a.goto('/');
  await nameField(a, 'Alice');
  await a.getByRole('button', { name: 'Create room' }).click();
  await a.getByRole('button', { name: 'Open room' }).click();
  const code = (await a.locator('.code').first().innerText()).trim();
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  await b.goto('/');
  await nameField(b, 'Bob');
  await b.getByRole('button', { name: 'Join room' }).click();
  await b.getByLabel('Room code').fill(code);
  await b.getByRole('button', { name: 'Join now' }).click();
  await expect(b.locator('.players')).toContainText('Alice');
  await expect(a.locator('.players')).toContainText('Bob');

  // A "Bob joined." toast can sit over the button for a moment and swallow the click: retry.
  await expect(async () => {
    const start = a.getByRole('button', { name: 'Start game' });
    if (await start.isVisible()) await start.click();
    await expect(b.getByTestId('turn-owner')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  for (const p of [a, b]) {
    await expect(p.getByTestId('turn-owner')).toBeVisible();
    await expect(p.getByTestId('turn-owner')).toContainText(/Place a settlement/);
    await expectBoardDrawn(p);
  }

  // ---- setup placements through the protocol ----
  const idA = (await identityOf(a))!;
  const idB = (await identityOf(b))!;
  expect(idA.code).toBe(code);
  expect(idB.code).toBe(code);
  expect(idA.playerId).not.toBe(idB.playerId);

  const botA = new Bot({ url: BASE, name: 'helperA', seed: 1 });
  const botB = new Bot({ url: BASE, name: 'helperB', seed: 2 });
  await Promise.all([botA.connect(), botB.connect()]);
  await botA.rejoin(idA);
  await botB.rejoin(idB);
  for (const bot of [botA, botB]) bot.haltWhen = (v) => v.turn.phase !== 'setup';
  botA.play();
  botB.play();
  await Promise.all([
    botA.waitForView((v) => v.turn.phase !== 'setup', 20_000),
    botB.waitForView((v) => v.turn.phase !== 'setup', 20_000),
  ]);
  expect(botA.stats.errors).toEqual([]);
  expect(botB.stats.errors).toEqual([]);
  const activeId = botA.view!.turn.activePlayer;
  botA.stop();
  botB.stop();

  await Promise.all([a.reload(), b.reload()]);

  const byId = {
    [idA.playerId]: { page: a, name: 'Alice' },
    [idB.playerId]: { page: b, name: 'Bob' },
  };
  const other = activeId === idA.playerId ? idB.playerId : idA.playerId;
  const active = byId[activeId]!;
  const waiting = byId[other]!;

  // HUD after setup: active player may roll, the other waits, scoreboard lists both with 2 VP.
  await expect(active.page.getByTestId('turn-owner')).toContainText('Your turn');
  await expect(active.page.getByTestId('turn-owner')).toContainText('Roll the dice');
  await expect(waiting.page.getByTestId('turn-owner')).toContainText(`Turn: ${active.name}`);
  for (const p of [a, b]) {
    const rows = p.locator('.scoreboard .score-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Alice' })).toContainText('2 VP');
    await expect(rows.filter({ hasText: 'Bob' })).toContainText('2 VP');
    await expectBoardDrawn(p);
  }

  // ---- roll through the real UI ----
  await active.page.getByRole('button', { name: /Roll dice/ }).click();
  await expect(active.page.getByTestId('dice')).not.toContainText('not rolled');
  await expect(waiting.page.getByTestId('dice')).not.toContainText('not rolled');
  if (await active.page.getByTestId('turn-owner').getByText('Move the robber').isVisible()) {
    // A 7: the robber has to move first (also protocol, it is a click on the canvas).
    await viaProtocol(active.page, async (bot) => {
      expect(await bot.moveRobber()).toBe(true);
    });
  }
  await expect(active.page.getByTestId('turn-owner')).toContainText('Main phase');
  await expect(waiting.page.getByTestId('turn-owner')).toContainText('Main phase');

  // ---- build a road (costs 2 cards), visible as a smaller hand on the other player's scoreboard ----
  const cardsOf = async (name: string) => {
    const txt = await waiting.page
      .locator('.scoreboard .score-row')
      .filter({ hasText: name })
      .locator('.score-stats')
      .innerText();
    return Number(/(\d+) cards/.exec(txt)![1]);
  };
  const before = await cardsOf(active.name);
  await viaProtocol(active.page, async (bot) => {
    const built = await bot.buildOne(['build:road']);
    expect(
      built,
      JSON.stringify({
        hand: bot.view?.hand,
        rejected: bot.stats.rejectedSamples,
        phase: bot.view?.turn.phase,
      }),
    ).toBe(true);
  });
  await expect.poll(() => cardsOf(active.name)).toBe(before - 2);

  // ---- end turn through the real UI ----
  await expect(active.page.getByTestId('turn-owner')).toContainText('Your turn');
  await active.page.getByRole('button', { name: /End turn/ }).click();
  await expect(waiting.page.getByTestId('turn-owner')).toContainText('Your turn');
  await expect(waiting.page.getByTestId('turn-owner')).toContainText('Roll the dice');
  await expect(active.page.getByTestId('turn-owner')).toContainText(`Turn: ${waiting.name}`);

  // ---- the player who is now on turn reloads and gets the same seat back ----
  const idBefore = await identityOf(waiting.page);
  await waiting.page.reload();
  await expect(waiting.page.locator('.lobby')).toHaveCount(0);
  await expect(waiting.page.getByTestId('turn-owner')).toContainText('Your turn');
  await expect(waiting.page.getByTestId('turn-owner')).toContainText('Roll the dice');
  expect(await identityOf(waiting.page)).toEqual(idBefore);
  const mine = waiting.page.locator('.scoreboard .score-row').filter({ hasText: waiting.name });
  await expect(mine).toContainText('you');
  await expect(mine).not.toContainText('offline');
  await expectBoardDrawn(waiting.page);
  // ...and can keep playing: roll works after the reconnect.
  await waiting.page.getByRole('button', { name: /Roll dice/ }).click();
  await expect(waiting.page.getByTestId('dice')).not.toContainText('not rolled');

  // ---- the other player leaves the running game: back at the start page, the rest wins ----
  // (A rolled 7 shows an info dialog on both screens; it would cover the button.)
  for (const p of [active.page, waiting.page]) {
    const ok = p.getByRole('button', { name: 'Understood' });
    if (await ok.isVisible().catch(() => false)) await ok.click();
  }
  await active.page.getByRole('button', { name: 'Leave', exact: true }).click();
  await active.page.getByRole('button', { name: 'Leave game' }).click();
  await expect(active.page.locator('.lobby')).toBeVisible();
  await expect(waiting.page.getByText('You win!')).toBeVisible();

  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});
