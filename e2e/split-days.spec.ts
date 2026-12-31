/**
 * Split training on the phone (owner 2026-12-31), EN + RU: the plan card names the kind of day, plans only its muscles,
 * another day is one tap away. SYNTHETIC data; throwaway passwords.
 */
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createBackup } from '../src/lib/backup';
import { data, ex, set, workout } from '../tests/fixtures';
import { createVault, restoreBackup, useLang } from './helpers';

const ROOT = path.join('test-artifacts', 'split-days');
const BACKUP = path.join(ROOT, 'synthetic.gymrat-backup.json');
const DAYS: Record<number, string[]> = {
  0: ['incline_dumbbell_press', 'pec_deck', 'lateral_raise', 'triceps_pushdown_rope'],
  2: ['lat_pulldown', 'seated_cable_row', 'reverse_pec_deck', 'machine_biceps_curl'],
  4: ['back_squat', 'romanian_deadlift', 'leg_extension', 'seated_leg_curl', 'standing_calf_raise'],
};
const NOW = new Date('2026-07-13T17:00:00Z'); // a Monday after six weeks: push day
const DATA = data(Array.from({ length: 42 }, (_, i) => i).flatMap((i) => (DAYS[i % 7]
  ? [workout(new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10), DAYS[i % 7].map((id) => ex(id, [1, 2, 3].map(() => set(40, 10, 2)))), { startTime: '17:00', endTime: '18:15' })] : [])));

test.beforeAll(async () => {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(BACKUP, JSON.stringify(await createBackup(DATA, async () => null, 'synthetic-e2e-backup-31')));
});

for (const lang of ['en', 'ru'] as const) {
  test(`the plan follows the kind of day (${lang})`, async ({ page }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(20_000);
    const t = (en: string, ru: string) => (lang === 'en' ? en : ru);
    await useLang(page, lang);
    await page.clock.install({ time: NOW });
    await createVault(page, 'synthetic-e2e-vault-31', lang);
    await restoreBackup(page, BACKUP, 'synthetic-e2e-backup-31', lang);
    await page.goto('/#/');
    const picker = page.getByTestId('day-picker');
    const list = page.getByTestId('next-workout-list');
    await expect(picker).toContainText(t('Chest', 'Грудные'));
    await expect(picker).toContainText(t('your usual day', 'ваш обычный день'));
    await expect(list).toContainText(t('Incline dumbbell press', 'Жим гантелей на наклонной'));
    await expect(list).not.toContainText(t('squat', 'Приседания'));
    // Legs wait for their own day.
    await expect(page.getByTestId('week-group-later').locator('#row-quads')).toBeVisible();

    await picker.getByRole('button', { name: t('Another day', 'Другой день') }).click();
    const chips = picker.getByRole('group').getByRole('button');
    await expect(chips).toHaveCount(4); // three kinds + whole body
    for (const c of await chips.all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await picker.screenshot({ path: path.join(ROOT, `chips-${lang}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await chips.filter({ hasText: t('uadriceps', 'вадрицепс') }).click();
    await expect(picker).toContainText(t('your choice for today', 'ваш выбор на сегодня'));
    await expect(list).toContainText(t('squat', 'Приседания'));
    await expect(list).not.toContainText(t('Incline dumbbell press', 'Жим гантелей на наклонной'));
    await page.screenshot({ path: path.join(ROOT, `legs-${lang}.png`) });

    await picker.getByRole('button', { name: t('Back to the usual day', 'Вернуть обычный день') }).click();
    await expect(picker).toContainText(t('your usual day', 'ваш обычный день'));
    await expect(list).toContainText(t('Incline dumbbell press', 'Жим гантелей на наклонной'));
  });
}
