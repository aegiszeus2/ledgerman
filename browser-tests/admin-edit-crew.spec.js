// admin-edit-crew.spec.js
// Damiano, 1 November: "on the admin edit page of the timecards there is no option to
// select which employees were with me on site, like there is when originally creating
// a timecard". The admin Edit Submission modal (Approvals → Edit) now carries an
// On-Site Employees section: the same checkbox list the worker's own form shows,
// prefilled from the card, and the set carried through to the admin-edit save only
// when it actually changed.
const { test, expect } = require('@playwright/test');

const HARNESS = '/browser-tests/harness-admin.html';

const SUB = (over) => Object.assign({
    id: 'sub1', workerId: 'w1', workerName: 'Kosta S', projectId: 'p1', date: '2026-10-28',
    status: 'Pending', rateType: 'Hourly', hours: 8, rate: 30, startTime: '07:00', endTime: '15:30',
    description: 'gravel down, Section 15', equipmentEntries: [], photoIds: [],
}, over || {});

const CREW = [
    { id: 'w1', name: 'Kosta S',         defaultRate: 30, role: 'Supervisor', status: 'Active' },
    { id: 'w2', name: 'Jonathan Brewer', defaultRate: 28, role: 'Worker',     status: 'Active' },
    { id: 'w3', name: 'Brianne L',       defaultRate: 26, role: 'Worker',     status: 'Active' },
];

async function open(page, sub, workers) {
    await page.goto(HARNESS);
    await page.evaluate((w) => { window.__workers = w; }, workers || CREW);
    await page.evaluate((s) => window.openEdit(s), sub);
    await page.waitForSelector('.modal-overlay.active', { state: 'attached' });
}

const boxes = (page) => page.$$eval('#editCrewList .edit-crew-chk', els => els.map(e => ({
    id: e.value,
    checked: e.checked,
    label: e.closest('label').textContent.trim(),
})));

const calls = (page) => page.evaluate(() => window.__calls);

test.describe('admin Edit Submission: on-site employees', () => {

    test('the section is there with one tick box per active employee, none ticked on a card that names nobody', async ({ page }) => {
        await open(page, SUB());
        const legends = await page.$$eval('.modal fieldset legend', ls => ls.map(l => l.textContent.trim()));
        expect(legends).toContain('On-Site Employees');
        const b = await boxes(page);
        expect(b.map(x => x.id)).toEqual(['w1', 'w2', 'w3']);
        expect(b.every(x => x.checked === false)).toBe(true);
        expect(b[1].label).toContain('Jonathan Brewer');
    });

    test('the crew already on the card comes up ticked', async ({ page }) => {
        await open(page, SUB({ employeesPresent: ['w2'] }));
        const b = await boxes(page);
        expect(b.filter(x => x.checked).map(x => x.id)).toEqual(['w2']);
    });

    test('ids stored as objects are read the same way', async ({ page }) => {
        await open(page, SUB({ employeesPresent: [{ id: 'w3', name: 'Brianne L' }] }));
        const b = await boxes(page);
        expect(b.filter(x => x.checked).map(x => x.id)).toEqual(['w3']);
    });

    test('ticking someone sends the new set on save', async ({ page }) => {
        await open(page, SUB({ employeesPresent: ['w2'] }));
        await page.check('#editCrewList .edit-crew-chk[value="w3"]');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.editSubmission.length === 1);
        const c = await calls(page);
        expect(c.editSubmission[0].fields.employeesPresent).toEqual(['w2', 'w3']);
    });

    test('unticking everyone sends an empty set, which is how a crew gets cleared', async ({ page }) => {
        await open(page, SUB({ employeesPresent: ['w2', 'w3'] }));
        await page.uncheck('#editCrewList .edit-crew-chk[value="w2"]');
        await page.uncheck('#editCrewList .edit-crew-chk[value="w3"]');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.editSubmission.length === 1);
        const c = await calls(page);
        expect(c.editSubmission[0].fields.employeesPresent).toEqual([]);
    });

    test('an edit that leaves the crew alone sends no crew at all, so the edit history stays clean', async ({ page }) => {
        await open(page, SUB({ employeesPresent: ['w2'] }));
        await page.fill('#editHours', '7.5');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.editSubmission.length === 1);
        const c = await calls(page);
        expect(c.editSubmission[0].fields.hours).toBe(7.5);
        expect('employeesPresent' in c.editSubmission[0].fields).toBe(false);
    });

    test('someone on the card who is no longer active still shows, ticked and marked, and survives the save', async ({ page }) => {
        const withGone = CREW.concat([{ id: 'w9', name: 'Gone Guy', defaultRate: 25, role: 'Worker', status: 'Inactive' }]);
        await open(page, SUB({ employeesPresent: ['w9'] }), withGone);
        const b = await boxes(page);
        expect(b.map(x => x.id)).toEqual(['w1', 'w2', 'w3', 'w9']);
        const gone = b.filter(x => x.id === 'w9')[0];
        expect(gone.checked).toBe(true);
        expect(gone.label).toContain('no longer active');
        await page.fill('#editHours', '9');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.editSubmission.length === 1);
        const c = await calls(page);
        expect('employeesPresent' in c.editSubmission[0].fields).toBe(false);   // untouched set, not resent
        const sub = await page.evaluate(() => window.__subs['sub1']);
        expect(sub.employeesPresent).toEqual(['w9']);                            // and not lost
    });

    test('an inactive employee nobody picked is not offered', async ({ page }) => {
        const withGone = CREW.concat([{ id: 'w9', name: 'Gone Guy', defaultRate: 25, role: 'Worker', status: 'Inactive' }]);
        await open(page, SUB(), withGone);
        const b = await boxes(page);
        expect(b.map(x => x.id)).toEqual(['w1', 'w2', 'w3']);
    });

    test('a timecard an admin adds carries the crew it ticked', async ({ page }) => {
        await page.goto(HARNESS);
        await page.evaluate((w) => { window.__workers = w; }, CREW);
        await page.evaluate(() => window.openEdit(null));          // null id = Add Timecard
        await page.waitForSelector('.modal-overlay.active', { state: 'attached' });
        await page.selectOption('#editWorkerId', 'w1');
        await page.selectOption('#editProjectId', 'p1');
        await page.fill('#editDate', '2026-10-28');
        await page.fill('#editHours', '8');
        await page.check('#editCrewList .edit-crew-chk[value="w2"]');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.saveSubmission.length === 1);
        const c = await calls(page);
        expect(c.saveSubmission[0].employeesPresent).toEqual(['w2']);
        expect(c.saveSubmission[0].entryMethod).toBe('Admin Entry');
    });

    test('a new timecard with nobody ticked sends no crew key', async ({ page }) => {
        await page.goto(HARNESS);
        await page.evaluate((w) => { window.__workers = w; }, CREW);
        await page.evaluate(() => window.openEdit(null));
        await page.waitForSelector('.modal-overlay.active', { state: 'attached' });
        await page.selectOption('#editWorkerId', 'w1');
        await page.selectOption('#editProjectId', 'p1');
        await page.fill('#editDate', '2026-10-28');
        await page.fill('#editHours', '8');
        await page.click('.modal-footer ._ui-submit');
        await page.waitForFunction(() => window.__calls.saveSubmission.length === 1);
        const c = await calls(page);
        expect('employeesPresent' in c.saveSubmission[0]).toBe(false);
    });
});

test.describe('admin Edit Submission: on-site employees — mobile', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the tick list fits a 390 pixel phone with no sideways scroll', async ({ page }) => {
        await open(page, SUB({ employeesPresent: ['w2'] }));
        const over = await page.evaluate(() => {
            const el = document.querySelector('#editCrewList');
            const r  = el.getBoundingClientRect();
            return { wide: r.width > window.innerWidth, doc: document.documentElement.scrollWidth, win: window.innerWidth, rows: el.querySelectorAll('.edit-crew-chk').length };
        });
        expect(over.wide).toBe(false);
        expect(over.doc).toBeLessThanOrEqual(over.win + 1);
        expect(over.rows).toBe(3);
    });
});
