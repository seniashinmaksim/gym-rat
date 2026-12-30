/**
 * Weekly set levels and the workout size on the phone (owner 2026-12-30), EN + RU: bars coloured by level, the word
 * next to the number, the one-sentence note for "a lot", the plan inside the size, Settings (size, switch back).
 * SYNTHETIC data; throwaway passwords.
 */
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createBackup } from '../src/lib/backup';
import { ex, set, workout } from '../tests/fixtures';
import { dataQualityHistory, dayAfterLast } from '../tests/sim/dataQuality';
import { createVault, restoreBackup, useLang } from './helpers';

const VAULT_PW = 'synthetic-e2e-vault-12';
const BACKUP_PW = 'synthetic-e2e-backup-12';
const ROOT = path.join('test-artifacts', 'set-levels');
const BACKUP = path.join(ROOT, 'synthetic.gymrat-backup.json');
const DATA = dataQualityHistory({ sessions: 12 });
const NOW = dayAfterLast(DATA, 9); // the history has left the last 7 days
const iso = (back: number) => new Date(NOW.getTime() - back * 86_400_000).toISOString().slice(0, 10);
const monday = iso(2);
// In the last 7 days: 20 triceps sets (a lot), 5 chest sets (growing), 2 abs sets (below minimum).
DATA.workouts.push(workout(monday, [
  ex('triceps_pushdown_rope', Array.from({ length: 20 }, () => set(20, 12, 2))),
  ex('pec_deck', Array.from({ length: 5 }, () => set(50, 12, 2))),
  ex('cable_crunch', Array.from({ length: 2 }, () => set(30, 12, 2))),
], { startTime: '07:00', endTime: '08:30', locationId: DATA.workouts[0].locationId }));

test.beforeAll(async () => {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(BACKUP, JSON.stringify(await createBackup(DATA, async () => null, BACKUP_PW)));
});

const row = (page: Page, m: string) => page.locator(`#row-${m}`);
const plannedSets = async (page: Page) => (await page.getByTestId('next-workout-list').locator('b.font-semibold').allTextContents()).reduce((n, t) => n + Number(t.split('×')[0]), 0);

for (const lang of ['en', 'ru'] as const) {
  test(`set levels and workout size (${lang})`, async ({ page }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(20_000);
    await useLang(page, lang);
    await page.clock.install({ time: NOW });
    await createVault(page, VAULT_PW, lang);
    await restoreBackup(page, BACKUP, BACKUP_PW, lang);
    await page.goto('/#/');
    const t = (en: string, ru: string) => (lang === 'en' ? en : ru);

    await expect(row(page, 'triceps').getByTestId('volume-bar')).toHaveAttribute('data-level', 'lot');
    await expect(row(page, 'triceps').getByTestId('set-level')).toHaveText(t('A lot', 'Много'));
    await expect(row(page, 'triceps').getByTestId('level-note')).toContainText(t('little growth', 'почти не добавят роста'));
    await expect(row(page, 'chest').getByTestId('set-level')).toHaveText(t('Growing', 'Растёт'));
    await expect(row(page, 'chest').getByTestId('done-target')).toContainText('5 / 9');
    await expect(row(page, 'abs').getByTestId('set-level')).toHaveText(t('Below minimum', 'Ниже минимума'));

    // The sliding week: the last 7 days, today included — no "days left", no Monday reset.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('Last 7 days', 'Последние 7 дней'));
    await row(page, 'chest').getByRole('button').first().click();
    await expect(row(page, 'chest').getByTestId('window-note')).toContainText(t('5 of them leave the 7 days on', '5 из них выйдут из 7 дней'));
    // Listed under "Next time" (no room today): the details say so instead of "Today ≈ 3".
    await expect(row(page, 'chest')).toContainText(t("3 due now; today's workout has room for none.", 'Пора сделать 3; в сегодняшнюю тренировку не помещается.'));
    await row(page, 'chest').screenshot({ path: path.join(ROOT, `chest-${lang}.png`) });
    await row(page, 'chest').getByRole('button').first().click();

    // The size was filled once from the usual workouts and is shown on the plan card; the plan stays inside it.
    const size = page.getByTestId('workout-size');
    await expect(size).toBeVisible();
    const usual = Number((await size.textContent())!.match(/\d+/)![0]);
    // What this size covers, and a larger one in one tap — with Undo.
    const reach = page.getByTestId('size-reach');
    await expect(reach).toContainText(t('of your weekly targets', 'недельных целей'));
    await reach.screenshot({ path: path.join(ROOT, `reach-${lang}.png`) });
    const first = await plannedSets(page);
    expect(first).toBeLessThanOrEqual(usual);
    expect(first).toBeGreaterThan(8);
    const laterBefore = await page.getByTestId('week-group-later').locator('li').count();
    await page.screenshot({ path: path.join(ROOT, `plan-${lang}.png`) });
    await page.getByTestId('week-head').scrollIntoViewIfNeeded();
    await page.locator('#root').screenshot({ path: path.join(ROOT, `week-${lang}.png`) }).catch(() => undefined);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // A smaller workout: fewer sets planned, muscles without room are "next time".
    await size.getByRole('link').click();
    await page.getByTestId('workout-sets').selectOption('8');
    await page.getByTestId('set-levels').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(ROOT, `settings-${lang}.png`) });
    await page.goto('/#/');
    await expect(size).toContainText('8');
    expect(await plannedSets(page)).toBeLessThanOrEqual(8);
    const later = await page.getByTestId('week-group-later').locator('li').count();
    expect(later).toBeGreaterThan(laterBefore);
    expect(await plannedSets(page)).toBeGreaterThan(0);
    // Too small for the targets: the card says so and offers 5 more sets in one tap — with Undo.
    await expect(reach).toContainText(t('13 sets: about', 'По 13 подх.: примерно'));
    await expect(reach).toContainText(t('one more workout a week: about', 'ещё одна тренировка в неделю: примерно'));
    await reach.scrollIntoViewIfNeeded();
    await reach.screenshot({ path: path.join(ROOT, `reach-small-${lang}.png`) });
    await page.getByTestId('use-size').click();
    await expect(size).toContainText('13');
    await page.getByRole('button', { name: t('Undo', 'Отменить') }).click();
    await expect(size).toContainText('8');

    // Switch back to the earlier numbers, and forward again.
    await page.goto('/#/settings');
    await page.getByTestId('set-levels').selectOption('earlier');
    await page.goto('/#/');
    await expect(row(page, 'chest').getByTestId('done-target')).toContainText('5 / 12');
    await page.goto('/#/settings');
    await page.getByTestId('set-levels').selectOption('evidence');
    await page.goto('/#/');
    await expect(row(page, 'chest').getByTestId('done-target')).toContainText('5 / 9');
  });
}
