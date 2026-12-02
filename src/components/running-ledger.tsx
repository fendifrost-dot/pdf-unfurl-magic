import { Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  computeLedger,
  formatCurrency,
  formatInputNumber,
  LEDGER_STORAGE_KEY,
  parseAmount,
  parseSignedAmount,
  roundCents,
  takeLedgerImport,
  type LedgerTransaction,
} from "@/lib/ledger";
import { parseCsvStatement } from "@/lib/statement-parser";

type LedgerState = {
  startingBalance: number;
  transactions: LedgerTransaction[];
};

const EMPTY_STATE: LedgerState = { startingBalance: 0, transactions: [] };

function newId(): string {
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadState(): LedgerState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<LedgerState>;
    if (typeof parsed.startingBalance !== "number" || !Array.isArray(parsed.transactions)) {
      return EMPTY_STATE;
    }
    return {
      startingBalance: roundCents(parsed.startingBalance),
      transactions: parsed.transactions.filter(
        (row): row is LedgerTransaction =>
          !!row &&
          typeof row.id === "string" &&
          typeof row.item === "string" &&
          typeof row.deposit === "number" &&
          typeof row.withdrawal === "number",
      ),
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function RunningLedger() {
  const [state, setState] = useState<LedgerState>(EMPTY_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [startingInput, setStartingInput] = useState("0.00");
  const [startingError, setStartingError] = useState<string | null>(null);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [newItem, setNewItem] = useState("");
  const [newDeposit, setNewDeposit] = useState("");
  const [newWithdrawal, setNewWithdrawal] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const itemInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const imported = takeLedgerImport();
    if (imported && (imported.transactions.length > 0 || imported.startingBalance !== null)) {
      const next: LedgerState = {
        startingBalance: imported.startingBalance ?? 0,
        transactions: imported.transactions.map((row, index) => ({
          id: `tx-import-${index}`,
          item: row.item,
          deposit: row.deposit,
          withdrawal: row.withdrawal,
        })),
      };
      setState(next);
      setStartingInput(next.startingBalance.toFixed(2));
      setNotice(
        `Loaded ${next.transactions.length} line${next.transactions.length === 1 ? "" : "s"} from ${imported.source}.`,
      );
    } else {
      const stored = loadState();
      setState(stored);
      setStartingInput(stored.startingBalance.toFixed(2));
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors. The totals still update on screen.
    }
  }, [hydrated, state]);

  const summary = useMemo(
    () => computeLedger(state.startingBalance, state.transactions),
    [state.startingBalance, state.transactions],
  );

  const shownAmount = (id: string, field: "deposit" | "withdrawal", value: number) => {
    const key = `${id}:${field}`;
    return Object.prototype.hasOwnProperty.call(amountDrafts, key)
      ? amountDrafts[key]!
      : formatInputNumber(value);
  };

  const commitAmount = (id: string, field: "deposit" | "withdrawal", raw: string) => {
    const parsed = parseAmount(raw);
    if (parsed === null) return;
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) => {
        if (tx.id !== id) return tx;
        if (field === "deposit") {
          return { ...tx, deposit: parsed, withdrawal: parsed > 0 ? 0 : tx.withdrawal };
        }
        return { ...tx, withdrawal: parsed, deposit: parsed > 0 ? 0 : tx.deposit };
      }),
    }));
  };

  const applyRows = (
    transactions: LedgerTransaction[],
    startingBalance: number | null,
    message: string,
  ) => {
    setState((prev) => ({
      startingBalance: startingBalance ?? prev.startingBalance,
      transactions,
    }));
    if (startingBalance !== null) {
      setStartingInput(startingBalance.toFixed(2));
      setStartingError(null);
    }
    setAmountDrafts({});
    setNotice(message);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Starting balance, each deposit or withdrawal, then a running balance. Totals update as
          you type.
        </p>
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            className="hidden"
            aria-label="Upload CSV statement"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const parsed = parseCsvStatement(await file.text());
              if (parsed.transactions.length === 0) {
                setNotice(`No transactions found in ${file.name}.`);
                return;
              }
              applyRows(
                parsed.transactions.map((row, index) => ({ ...row, id: `tx-csv-${index}` })),
                parsed.startingBalance,
                `Imported ${parsed.transactions.length} from ${file.name}.`,
              );
            }}
          />
          <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
            <Upload className="size-3.5" /> Upload CSV
          </Button>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          {notice}
        </p>
      )}

      <section aria-label="Account summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="rounded-lg border border-border bg-card p-4">
          <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Starting balance
          </span>
          <input
            aria-label="Starting balance"
            inputMode="decimal"
            value={startingInput}
            onChange={(event) => {
              const value = event.target.value;
              setStartingInput(value);
              const parsed = parseSignedAmount(value);
              if (parsed === null) {
                setStartingError("Enter a valid number");
                return;
              }
              setStartingError(null);
              setState((prev) => ({ ...prev, startingBalance: parsed }));
            }}
            onBlur={() => {
              const parsed = parseSignedAmount(startingInput);
              if (parsed !== null) setStartingInput(parsed.toFixed(2));
            }}
            className="mt-1 w-full bg-transparent font-mono text-2xl font-semibold outline-none"
          />
          {startingError && <span className="mt-1 block text-xs text-destructive">{startingError}</span>}
        </label>
        <div className="rounded-lg border border-border bg-card p-4">
          <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Deposits
          </span>
          <output data-testid="deposits-total" className="mt-1 block font-mono text-2xl font-semibold text-success">
            +{formatCurrency(summary.depositsTotal)}
          </output>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Withdrawals
          </span>
          <output data-testid="withdrawals-total" className="mt-1 block font-mono text-2xl font-semibold text-warning">
            −{formatCurrency(summary.withdrawalsTotal)}
          </output>
        </div>
        <div className="rounded-lg border border-primary/30 bg-card p-4">
          <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Ending balance
          </span>
          <output
            data-testid="ending-balance"
            className={`mt-1 block font-mono text-2xl font-bold ${summary.endingBalance < 0 ? "text-destructive" : ""}`}
          >
            {formatCurrency(summary.endingBalance)}
          </output>
        </div>
      </section>

      <section aria-label="Transactions" className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="hidden grid-cols-[1fr_7.5rem_7.5rem_8.5rem_2.5rem] gap-2 border-b border-border bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:grid">
          <span>Item</span>
          <span className="text-right">Deposit</span>
          <span className="text-right">Withdrawal</span>
          <span className="text-right">Balance</span>
          <span className="sr-only">Remove</span>
        </div>
        <div className="divide-y divide-border">
          {summary.rows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No lines yet. Add one below, upload a CSV, or send a PDF page here from Edit.
            </p>
          ) : (
            summary.rows.map((row) => (
              <div
                key={row.id}
                className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[1fr_7.5rem_7.5rem_8.5rem_2.5rem] sm:items-center"
              >
                <input
                  aria-label="Transaction item"
                  value={row.item}
                  onChange={(event) => {
                    const item = event.target.value;
                    setState((prev) => ({
                      ...prev,
                      transactions: prev.transactions.map((tx) =>
                        tx.id === row.id ? { ...tx, item } : tx,
                      ),
                    }));
                  }}
                  className="w-full rounded bg-transparent px-2 py-1 text-sm outline-none focus:bg-accent"
                />
                {(["deposit", "withdrawal"] as const).map((field) => (
                  <label key={field} className="block">
                    <span className="text-[11px] capitalize text-muted-foreground sm:sr-only">{field}</span>
                  <input
                    aria-label={`${field} for ${row.item}`}
                    inputMode="decimal"
                    value={shownAmount(row.id, field, row[field])}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setAmountDrafts((prev) => ({ ...prev, [`${row.id}:${field}`]: raw }));
                      commitAmount(row.id, field, raw);
                    }}
                    onBlur={() => {
                      const key = `${row.id}:${field}`;
                      const raw = amountDrafts[key];
                      if (raw !== undefined) commitAmount(row.id, field, raw);
                      setAmountDrafts((prev) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      });
                    }}
                    className="w-full rounded bg-transparent px-2 py-1 text-right font-mono text-sm outline-none focus:bg-accent"
                  />
                  </label>
                ))}
                <div className="flex items-center justify-between sm:contents">
                  <span
                    className={`px-2 text-right font-mono text-sm font-semibold ${row.runningBalance < 0 ? "text-destructive" : ""}`}
                  >
                    {formatCurrency(row.runningBalance)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${row.item}`}
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        transactions: prev.transactions.filter((tx) => tx.id !== row.id),
                      }))
                    }
                    className="inline-flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <form
          className="border-t border-border bg-muted/30 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const item = newItem.trim();
            if (!item) {
              setFormError("Enter an item description.");
              return;
            }
            const deposit = parseAmount(newDeposit);
            const withdrawal = parseAmount(newWithdrawal);
            if (deposit === null || withdrawal === null) {
              setFormError("Amounts must be 0 or greater.");
              return;
            }
            if (deposit === 0 && withdrawal === 0) {
              setFormError("Enter a deposit or a withdrawal.");
              return;
            }
            setFormError(null);
            setState((prev) => ({
              ...prev,
              transactions: [
                ...prev.transactions,
                {
                  id: newId(),
                  item,
                  deposit: deposit > 0 ? deposit : 0,
                  withdrawal: deposit > 0 ? 0 : withdrawal,
                },
              ],
            }));
            setNewItem("");
            setNewDeposit("");
            setNewWithdrawal("");
            itemInputRef.current?.focus();
          }}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7.5rem_7.5rem_auto]">
            <input
              ref={itemInputRef}
              aria-label="New transaction item"
              placeholder="Item"
              value={newItem}
              onChange={(event) => setNewItem(event.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring/30"
            />
            <input
              aria-label="New deposit amount"
              inputMode="decimal"
              placeholder="Deposit"
              value={newDeposit}
              onChange={(event) => {
                setNewDeposit(event.target.value);
                if (event.target.value) setNewWithdrawal("");
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-right font-mono text-sm outline-none focus:ring-2 focus:ring-ring/30"
            />
            <input
              aria-label="New withdrawal amount"
              inputMode="decimal"
              placeholder="Withdrawal"
              value={newWithdrawal}
              onChange={(event) => {
                setNewWithdrawal(event.target.value);
                if (event.target.value) setNewDeposit("");
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-right font-mono text-sm outline-none focus:ring-2 focus:ring-ring/30"
            />
            <Button type="submit" size="sm" className="h-9">
              <Plus className="size-3.5" /> Add
            </Button>
          </div>
          {formError && <p className="mt-2 text-xs text-destructive">{formError}</p>}
        </form>
      </section>
    </div>
  );
}
