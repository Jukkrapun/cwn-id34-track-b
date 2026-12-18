/** 4.2 · R1–R4 and G7 status rules (one batch per TC, submitted through /submit as staff1). */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, resultsFinal, rowData } from '../helpers/api';

interface RuleCase {
  id: string;
  title: string;
  lines: string[];
  expected: string[];
}

const CASES: RuleCase[] = [
  { id: 'TC-R1-1', title: 'R1 money below line 74 → WARN', lines: ['[[REFUND:74:120]] refund please'], expected: ['WARN'] },
  { id: 'TC-R1-3', title: 'R1 above line 76 → ALERT', lines: ['[[REFUND:76:120]] refund please'], expected: ['ALERT'] },
  { id: 'TC-R1-4', title: 'R1 CANCEL at 75 → ALERT', lines: ['[[CANCEL:75:120]] cancel fee?'], expected: ['ALERT'] },
  { id: 'TC-R1-5', title: 'R1 PAYMENT at 75 → ALERT', lines: ['[[PAYMENT:75:120]] card declined'], expected: ['ALERT'] },
  { id: 'TC-R1-6', title: 'R1 CANCEL 74 and PAYMENT 74 → WARN', lines: ['[[CANCEL:74:120]] cancel fee?', '[[PAYMENT:74:120]] card declined'], expected: ['WARN', 'WARN'] },
  { id: 'TC-R2-1', title: 'R2 other category below line 59 → WARN', lines: ['[[ORDER:59:120]] where is it'], expected: ['WARN'] },
  { id: 'TC-R2-2', title: 'R2 at line 60 → OK', lines: ['[[ORDER:60:120]] where is it'], expected: ['OK'] },
  { id: 'TC-R2-3', title: 'R2 above line 61 → OK', lines: ['[[ORDER:61:120]] where is it'], expected: ['OK'] },
  { id: 'TC-R3-1', title: 'R3 reply below line 19 → WARN', lines: ['[[ORDER:90:19]] where is it'], expected: ['WARN'] },
  { id: 'TC-R3-2', title: 'R3 reply at line 20 → OK', lines: ['[[ORDER:90:20]] where is it'], expected: ['OK'] },
  { id: 'TC-R3-3', title: 'R3 reply above line 21 → OK', lines: ['[[ORDER:90:21]] where is it'], expected: ['OK'] },
  { id: 'TC-R4-1', title: 'R4 L=4 help → INVALID', lines: ['help'], expected: ['INVALID'] },
  { id: 'TC-R4-2', title: 'R4 L=5 helps → OK', lines: ['helps'], expected: ['OK'] },
  { id: 'TC-R4-3', title: 'R4 L=6 help!! → OK', lines: ['help!!'], expected: ['OK'] },
  { id: 'TC-R4-5', title: 'R4 trims spaces and ignores prefix in L', lines: ['   help   ', '[[REFUND:90:120]]  helps '], expected: ['INVALID', 'ALERT'] },
  { id: 'TC-PRI-1', title: 'G7 R1+R3 → ALERT', lines: ['[[PAYMENT:90:10]] card declined'], expected: ['ALERT'] },
  { id: 'TC-PRI-2', title: 'G7 R1+R4 → INVALID', lines: ['[[REFUND:90:120]] hi'], expected: ['INVALID'] },
  { id: 'TC-PRI-3', title: 'G7 R2+R3 → WARN and R4+R3 → INVALID', lines: ['[[ORDER:59:10]] where is it', '[[BILLING:10:5]] where is it'], expected: ['WARN', 'INVALID'] },
];

async function submitAndCheck(page: import('@playwright/test').Page, lines: string[], expected: string[]): Promise<void> {
  await uiLogin(page, 'staff1');
  const res = await uiSubmit(page, lines);
  expect(res.status, 'POST /api/batches').toBe(201);
  expect(res.body.items).toBe(lines.length);
  await resultsFinal(page, lines.length);
  const data = await rowData(page);
  for (let i = 0; i < lines.length; i++) {
    const row = data.find((r) => r.item === String(i + 1));
    expect(row, `row data-item=${i + 1}`).toBeTruthy();
    expect(row!.status, `data-status of "${lines[i]}"`).toBe(expected[i]);
    expect(row!.originalStatus, `data-original-status of "${lines[i]}"`).toBe(expected[i]);
    expect(row!.attempts).toBe('1');
    expect(row!.unit).toBe('U1');
  }
  await page.waitForTimeout(800);
}

for (const c of CASES) {
  test(`${c.id} ${c.title}`, async ({ page }) => {
    await submitAndCheck(page, c.lines, c.expected);
  });
}

test('TC-R1-2 R1 at line 75 → ALERT and answer conversion', async ({ page }) => {
  await submitAndCheck(page, ['[[REFUND:75:120]] refund please'], ['ALERT']);
  await page.getByTestId('result-link').first().click();
  const main = page.locator('main');
  await expect(page.getByTestId('item-status')).toHaveText(/ALERT/);
  await expect(main).toContainText('REFUND');
  await expect(main).toContainText('check_refund_policy');
  await expect(main).toContainText('75%');
  await expect(main).toContainText('120 ตัวอักษร');
  await page.waitForTimeout(800);
});

test('TC-R4-4 R4 category outside the 11 → INVALID', async ({ page }) => {
  await submitAndCheck(page, ['[[BILLING:90:120]] refund please'], ['INVALID']);
  await page.getByTestId('result-link').first().click();
  await expect(page.getByTestId('item-status')).toHaveText(/INVALID/);
  await expect(page.locator('main')).toContainText('BILLING');
  await page.waitForTimeout(800);
});
