// assistant-timecard-submission.spec.js
// Lucas, 30 November 2026: "change the assistant so it saves time the same way the crew app
// does. One way to enter time." The assistant used to POST straight to /api/timecards, which
// created a card with no submission behind it, and Time Approvals could not edit those cards
// because it saves an edit through /api/submissions/<id>/admin-edit. This test holds the line:
// the create_timecard action writes a submission and never posts a timecard.
// Runs against harness-assistant.html (stub AppData, stub fetch, no network).
const { test, expect } = require('@playwright/test');

const HARNESS = '/browser-tests/harness-assistant.html';

async function run(page, action) {
    await page.goto(HARNESS);
    await page.waitForFunction(() => !!window.AIAssistant);
    await page.evaluate((a) => { window.__action = a; window.AIAssistant.send('log it'); }, action);
    await page.waitForFunction(() => window.__fetched.some(f => f.url.indexOf('/api/ai/chat') !== -1));
    await page.waitForTimeout(400);
    return page.evaluate(() => ({ saved: window.__saved, fetched: window.__fetched, toast: window.__toast }));
}

const GOOD = { workerId: 'w1', workerName: 'Kosta S', projectId: 'p1', date: '2026-11-30',
               regularHours: 8, otHours: 2, shift: 'Day', costCode: '01-100',
               notes: 'Granular and compaction, north bay' };

test.describe('assistant create_timecard writes one time record', () => {

    test('it saves a submission and never posts to /api/timecards', async ({ page }) => {
        const r = await run(page, GOOD);
        expect(r.saved.length).toBe(1);
        expect(r.saved[0].entity).toBe('submissions');
        const s = r.saved[0].item;
        expect(s.workerId).toBe('w1');
        expect(s.projectId).toBe('p1');
        expect(s.date).toBe('2026-11-30');
        expect(s.hours).toBe(8);
        expect(s.otHours).toBe(2);
        expect(s.status).toBe('Pending');
        expect(s.rateType).toBe('Hourly');
        expect(s.description).toBe('Granular and compaction, north bay');
        expect(s.overlapReason).toBe('');
        expect(s.entryMethod).toBe('Assistant');
        expect(s.id).toBeTruthy();
        expect(s.rate).toBeUndefined();          // rates are resolved from the worker master
        expect(s.flatRate).toBeNull();
        // the whole point: no direct timecard write anywhere in the exchange
        expect(r.fetched.filter(f => f.url.indexOf('/api/timecards') !== -1)).toEqual([]);
    });

    test('a card with no hours is refused before anything is written', async ({ page }) => {
        const r = await run(page, { workerId: 'w1', projectId: 'p1', date: '2026-11-30' });
        expect(r.saved).toEqual([]);
        expect(r.fetched.filter(f => f.url.indexOf('/api/timecards') !== -1)).toEqual([]);
    });

    test('zero hours is a real entry, not a missing one', async ({ page }) => {
        const r = await run(page, Object.assign({}, GOOD, { regularHours: 0, otHours: 0 }));
        expect(r.saved.length).toBe(1);
        expect(r.saved[0].item.hours).toBe(0);
    });

    test('a server refusal reaches the user instead of being swallowed', async ({ page }) => {
        await page.goto(HARNESS);
        await page.waitForFunction(() => !!window.AIAssistant);
        await page.evaluate((a) => {
            window.__action = a;
            window.AppData.saveEntityAsync = function () {
                return Promise.reject(new Error('You already have an entry on that day for this job.'));
            };
            window.AIAssistant.send('log it');
        }, GOOD);
        await page.waitForFunction(() => !!window.__toast, null, { timeout: 10000 });
        const t = await page.evaluate(() => window.__toast);
        expect(t.kind).toBe('error');
        expect(t.message).toContain('already have an entry');
    });
});
