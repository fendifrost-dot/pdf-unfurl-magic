/**
 * Running-balance ledger. Pure math so the editor and the ledger page
 * stay in agreement: deposits, withdrawals, and the ending balance
 * follow the starting balance and the current rows.
 */

export interface LedgerTransaction {
  id: string;
  item: string;
  deposit: number;
  withdrawal: number;
}

export interface ComputedTransaction extends LedgerTransaction {
  runningBalance: number;
}

export interface LedgerSummary {
  rows: ComputedTransaction[];
  depositsTotal: number;
  withdrawalsTotal: number;
  endingBalance: number;
}

export interface ParsedLedgerRow {
  item: string;
  deposit: number;
  withdrawal: number;
}

export interface LedgerImport {
  source: string;
  startingBalance: number | null;
  transactions: ParsedLedgerRow[];
}

export const LEDGER_STORAGE_KEY = "pdf-relief.ledger.v1";
export const LEDGER_IMPORT_KEY = "pdf-relief.ledger.import";

const WITHDRAWAL_HINT =
  /\b(rent|fee|fees|payment|purchase|debit|withdraw|withdrawal|bill|grocery|groceries|atm|check|cheque|tax|insurance|utility|utilities|subscription|charge)\b/i;
const DEPOSIT_HINT =
  /\b(deposit|payroll|salary|paycheck|refund|credit|invoice|interest|reimburse)\b/i;
const MONEY_TOKEN = /^\(?-?\$?\s*-?[\d,]+(?:\.\d+)?\)?-?$/;

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseAmount(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, "");
  if (cleaned === "" || cleaned === "-") return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return roundCents(parsed);
}

export function parseSignedAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const negative = trimmed.startsWith("(") && trimmed.endsWith(")");
  const cleaned = (negative ? trimmed.slice(1, -1) : trimmed).replace(/[$,\s]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === "+") return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  return roundCents(negative ? -Math.abs(parsed) : parsed);
}

export function computeLedger(
  startingBalance: number,
  transactions: LedgerTransaction[],
): LedgerSummary {
  let running = roundCents(startingBalance);
  let depositsTotal = 0;
  let withdrawalsTotal = 0;
  const rows: ComputedTransaction[] = transactions.map((tx) => {
    const deposit = tx.deposit > 0 ? roundCents(tx.deposit) : 0;
    const withdrawal = tx.withdrawal > 0 ? roundCents(tx.withdrawal) : 0;
    depositsTotal = roundCents(depositsTotal + deposit);
    withdrawalsTotal = roundCents(withdrawalsTotal + withdrawal);
    running = roundCents(running + deposit - withdrawal);
    return { ...tx, deposit, withdrawal, runningBalance: running };
  });
  return { rows, depositsTotal, withdrawalsTotal, endingBalance: running };
}

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

export function formatInputNumber(value: number): string {
  return value === 0 ? "" : value.toFixed(2);
}

function isMoneyToken(text: string): boolean {
  const trimmed = text.trim();
  return MONEY_TOKEN.test(trimmed) && /\d/.test(trimmed);
}

function signedMoney(raw: string): number | null {
  const trimmed = raw.trim();
  const paren = trimmed.startsWith("(") && trimmed.endsWith(")");
  const trailingMinus = /-$/.test(trimmed);
  const withoutWrap = trimmed.replace(/^\(/, "").replace(/\)$/, "").replace(/-$/, "").trim();
  const leadingMinus = withoutWrap.startsWith("-");
  const parsed = parseAmount(withoutWrap.replace(/^-/, ""));
  if (parsed === null) return null;
  return paren || trailingMinus || leadingMinus ? -parsed : parsed;
}

function rowFromAmount(item: string, amount: number): ParsedLedgerRow | null {
  if (amount === 0) return null;
  const label = item.trim() || (amount < 0 ? "Withdrawal" : "Deposit");
  const hintedWithdrawal = WITHDRAWAL_HINT.test(label) && !DEPOSIT_HINT.test(label);
  const withdrawal = amount < 0 || hintedWithdrawal;
  const abs = roundCents(Math.abs(amount));
  return withdrawal
    ? { item: label, deposit: 0, withdrawal: abs }
    : { item: label, deposit: abs, withdrawal: 0 };
}

/** One visible PDF line or a typed row: description plus a trailing amount. */
export function parseLedgerLine(text: string): ParsedLedgerRow | null {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  if (isMoneyToken(trimmed)) {
    const amount = signedMoney(trimmed);
    return amount === null ? null : rowFromAmount("", amount);
  }
  const match = trimmed.match(/^(.*\S)\s+(\(?-?\$?\s*-?[\d,]+(?:\.\d+)?\)?-?)$/);
  if (!match) return null;
  const amount = signedMoney(match[2] ?? "");
  if (amount === null) return null;
  return rowFromAmount((match[1] ?? "").replace(/[-–—:]+$/g, "").trim(), amount);
}

export function transactionsFromLines(
  lines: Array<{ text: string; x?: number; y?: number }>,
): { startingBalance: number | null; transactions: ParsedLedgerRow[] } {
  const sorted = lines
    .map((line) => ({
      text: line.text.replace(/\s+/g, " ").trim(),
      x: line.x ?? 0,
      y: line.y,
    }))
    .filter((line) => line.text.length > 0)
    .sort((a, b) => (b.y ?? 0) - (a.y ?? 0) || a.x - b.x);

  const bands: Array<typeof sorted> = [];
  for (const line of sorted) {
    const band = bands[bands.length - 1];
    const anchor = band?.[0];
    const sameBand =
      !!band &&
      !!anchor &&
      typeof anchor.y === "number" &&
      typeof line.y === "number" &&
      Math.abs(anchor.y - line.y) <= Math.max(3, 4);
    if (sameBand) band.push(line);
    else bands.push([line]);
  }

  let startingBalance: number | null = null;
  const transactions: ParsedLedgerRow[] = [];
  for (const band of bands) {
    const joined = band
      .map((part) => part.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    const money = band.filter((part) => isMoneyToken(part.text));
    const label = band
      .filter((part) => !isMoneyToken(part.text))
      .map((part) => part.text)
      .join(" ")
      .trim();
    if (
      /^(starting|beginning|opening|previous)\s+balance\b/i.test(label) ||
      /^(starting|beginning|opening|previous)\s+balance\b/i.test(joined)
    ) {
      const raw = money[0]?.text ?? joined;
      const parsed = parseSignedAmount(raw.replace(/^[^\d$(-]+/, ""));
      if (parsed !== null) startingBalance = parsed;
      continue;
    }
    if (/^(ending|closing|new)\s+balance\b/i.test(label) || /^total\b/i.test(label)) continue;

    const amountSource = money[0];
    if (amountSource) {
      const amount = signedMoney(amountSource.text);
      const row = amount === null ? null : rowFromAmount(label, amount);
      if (row) transactions.push(row);
      continue;
    }
    const single = parseLedgerLine(joined);
    if (single) transactions.push(single);
  }
  return { startingBalance, transactions };
}

export function stageLedgerImport(payload: LedgerImport): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(LEDGER_IMPORT_KEY, JSON.stringify(payload));
}

export function takeLedgerImport(): LedgerImport | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(LEDGER_IMPORT_KEY);
  if (!raw) return null;
  window.sessionStorage.removeItem(LEDGER_IMPORT_KEY);
  try {
    const parsed = JSON.parse(raw) as Partial<LedgerImport>;
    if (!parsed || !Array.isArray(parsed.transactions)) return null;
    return {
      source: typeof parsed.source === "string" ? parsed.source : "PDF",
      startingBalance: typeof parsed.startingBalance === "number" ? parsed.startingBalance : null,
      transactions: parsed.transactions.filter(
        (row): row is ParsedLedgerRow =>
          !!row &&
          typeof row.item === "string" &&
          typeof row.deposit === "number" &&
          typeof row.withdrawal === "number",
      ),
    };
  } catch {
    return null;
  }
}
