// payroll-overlap-earlier.spec.js
// Damiano, 1 November: "why is what Brianne still owed from previous periods not showing
// up on the pay run window?" Her open balance sat on a catch-up period of 1 to 25 October,
// recorded in one run instead of week by week. The pay run window only offered an earlier
// period whose END DATE fell before the new period started, so a period that reached into
// the new week vanished from the window even though it was still owed. An earlier period
// is now one that BEGAN before the new period begins. Recording an old period still cannot
// see a balance from a later one, because a later period also starts later.
// Harness, no network. w1 stands in for Brianne.
const { test, expect } = require('@playwright/test');
const HARNESS = '/browser-tests/harness-payroll.html';
const TC = (id, wid, date, hrs) => ({ id, workerId: wid, date, projectId: 'p1', status: 'approved', regularHours: hrs, otHours: 0, dtHours: 0 });

// The live shape: one run covering 1 to 25 October, net 2635, only 290 of it paid to that
// period, so 2345 is still owed on a period that ends inside the following week.
const CATCHUP = {
    id: 'catchup', periodStart: '2026-10-01', periodEnd: '2026-10-25', paidDate: '2026-11-01', method: 'Cash', reference: '', notes: '',
    status: 'recorded', ledger: 'periods', createdAt: '2026-11-01T14:00:00Z',
    lines: [{ workerId: 'w1', workerName: 'Kosta S', rate: 0, regularHours: 162.75, otHours: 0, dtHours: 0, hours: 162.75,
        gross: 2635, deductionTotal: 0, net: 2635, ownPaid: 290, shortfall: 2345, adjustReason: 'Cash on hand issue',
        allocations: [], allocationsTotal: 0, paid: 290, days: [], timecardIds: ['c1'], deductions: [] }],
    totals: { hours: 162.75, gross: 2635, deductions: 0, net: 2635, paid: 290, shortfall: 2345, allocated: 0, recovered: 0 }
};

async function openNewRun(page, approved, runs, from, to) {
    await page.goto(HARNESS);
    await page.evaluate(([a, r]) => { window.__approved = a; window.__posted = []; return window.load(r || [], [], 'runs'); }, [approved, runs || []]);
    await page.waitForSelector('#payNewRunBtn');
    await page.click('#payNewRunBtn');
    await page.fill('#payFrom', from); await page.dispatchEvent('#payFrom', 'change');
    await page.fill('#payTo', to); await page.dispatchEvent('#payTo', 'change');
    await page.click('#payLoadBtn');
}
async function setEarlier(page, wid, runId, value) {
    const sel = '.pay-line[data-wid="' + wid + '"] .pay-earlier-row[data-run="' + runId + '"] .pay-earlier-amt';
    await page.fill(sel, value);
    await page.dispatchEvent(sel, 'change');
}
async function record(page, paidDate) {
    await page.fill('#payPaidDate', paidDate); await page.dispatchEvent('#payPaidDate', 'change');
    await page.click('#payRecordBtn');
}

test.describe('Payroll, an earlier period that overlaps the new one', () => {
    test('THE FIX: a catch-up period still owed shows on the next run even though it ends inside it', async ({ page }) => {
        // The window the admin actually opens: Mon 19 to Sun 25 October, the last completed week.
        await openNewRun(page, [], [CATCHUP], '2026-10-19', '2026-10-25');
        await page.waitForSelector('.pay-line');
        const bri = page.locator('.pay-line[data-wid="w1"]');
        await expect(bri).toContainText('No approved hours this period');
        await expect(bri.locator('.pay-earlier')).toContainText('Carried forward from earlier periods');
        await expect(bri.locator('.pay-earlier-row[data-run="catchup"]')).toContainText('$2,345.00 from Thu, Oct 1 to Sun, Oct 25, owed since Sun, Nov 1 (Cash on hand issue)');
        await expect(bri.locator('.pay-earlier-due')).toContainText('$2,345.00 owed on earlier periods');
    });
    test('it also shows on the following week, which starts after the catch-up period ends', async ({ page }) => {
        await openNewRun(page, [TC('n1', 'w1', '2026-10-28', 8)], [CATCHUP], '2026-10-26', '2026-11-01');
        await page.waitForSelector('.pay-line');
        await expect(page.locator('.pay-line[data-wid="w1"] .pay-earlier-row[data-run="catchup"]')).toContainText('$2,345.00');
    });
    test('paying toward it settles on the catch-up period, and the remainder stays on that period', async ({ page }) => {
        await openNewRun(page, [], [CATCHUP], '2026-10-19', '2026-10-25');
        await page.waitForSelector('.pay-line');
        await setEarlier(page, 'w1', 'catchup', '1000');
        await record(page, '2026-11-06');
        await expect.poll(() => page.evaluate(() => window.__posted.length)).toBe(1);
        const run = await page.evaluate(() => window.__posted[0].body);
        expect(run.lines.find(l => l.workerId === 'w1')).toMatchObject({
            hours: 0, net: 0, ownPaid: 0, paid: 1000, allocationsTotal: 1000,
            allocations: [{ runId: 'catchup', periodStart: '2026-10-01', periodEnd: '2026-10-25', amount: 1000 }]
        });
        await page.evaluate(() => { AdminPayroll._view = 'list'; AdminPayroll._draft = null; AdminPayroll._tab = 'runs'; AdminPayroll._renderContent(); });
        await expect(page.locator('.pay-run-row[data-id="catchup"] .pay-run-short')).toContainText('$1,345.00 still owed on this period');
    });
    test('a run for a period that starts BEFORE the catch-up period still sees nothing', async ({ page }) => {
        await openNewRun(page, [TC('o1', 'w1', '2026-09-29', 4)], [CATCHUP], '2026-09-27', '2026-10-03');
        await page.waitForSelector('.pay-line');
        await expect(page.locator('.pay-line[data-wid="w1"]')).toHaveCount(1);
        await expect(page.locator('.pay-earlier')).toHaveCount(0);
        await expect(page.locator('.pay-earlier-due')).toHaveCount(0);
    });
    test('a person with no hours and only an OVERPAID overlapping period gets no line', async ({ page }) => {
        const over = JSON.parse(JSON.stringify(CATCHUP));
        over.lines[0].ownPaid = 2700; over.lines[0].shortfall = 0; over.lines[0].paid = 2700;
        await openNewRun(page, [], [over], '2026-10-19', '2026-10-25');
        await expect(page.locator('#adminContent')).toContainText('No approved hours in this period');
        await expect(page.locator('.pay-line')).toHaveCount(0);
    });
    test('editing the catch-up run itself does not offer its own period as an earlier one', async ({ page }) => {
        await page.goto(HARNESS);
        await page.evaluate((r) => { window.__approved = []; window.__posted = []; return window.load([r], [], 'runs'); }, CATCHUP);
        await page.waitForSelector('.pay-run-row[data-id="catchup"]');
        await page.click('.pay-run-row[data-id="catchup"] .pay-view-btn');
        await page.click('#payEditBtn');
        await page.waitForSelector('.pay-line');
        await expect(page.locator('.pay-earlier-row[data-run="catchup"]')).toHaveCount(0);
    });
});
