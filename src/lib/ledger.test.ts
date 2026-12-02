import { describe, expect, it } from "vitest";
import { computeLedger, parseLedgerLine, transactionsFromLines } from "./ledger";
import { parseCsvStatement } from "./statement-parser";

describe("computeLedger", () => {
  it("updates deposits, withdrawals, running balance, and ending balance", () => {
    const result = computeLedger(1000, [
      { id: "1", item: "Paycheck", deposit: 500, withdrawal: 0 },
      { id: "2", item: "Rent", deposit: 0, withdrawal: 350.25 },
      { id: "3", item: "Refund", deposit: 45.5, withdrawal: 0 },
    ]);
    expect(result.depositsTotal).toBe(545.5);
    expect(result.withdrawalsTotal).toBe(350.25);
    expect(result.endingBalance).toBe(1195.25);
    expect(result.rows.map((row) => row.runningBalance)).toEqual([1500, 1149.75, 1195.25]);
  });
});

describe("transactionsFromLines", () => {
  it("reads a statement row and keeps the balance column out of the transaction", () => {
    const result = transactionsFromLines([
      { text: "Beginning balance", x: 40, y: 700 },
      { text: "2,500.00", x: 400, y: 700 },
      { text: "Payroll", x: 40, y: 680 },
      { text: "1,850.00", x: 280, y: 680 },
      { text: "4,350.00", x: 400, y: 680 },
      { text: "Rent", x: 40, y: 660 },
      { text: "1,250.00", x: 280, y: 660 },
      { text: "3,100.00", x: 400, y: 660 },
    ]);
    expect(result.startingBalance).toBe(2500);
    expect(result.transactions).toEqual([
      { item: "Payroll", deposit: 1850, withdrawal: 0 },
      { item: "Rent", deposit: 0, withdrawal: 1250 },
    ]);
  });

  it("parses a single description-and-amount line", () => {
    expect(parseLedgerLine("Client invoice 420.00")).toEqual({
      item: "Client invoice",
      deposit: 420,
      withdrawal: 0,
    });
    expect(parseLedgerLine("Electric (82.40)")).toEqual({
      item: "Electric",
      deposit: 0,
      withdrawal: 82.4,
    });
  });
});

describe("parseCsvStatement", () => {
  it("imports deposit and withdrawal columns", () => {
    const csv = [
      "Date,Description,Deposit,Withdrawal,Balance",
      "2026-03-01,Payroll,2000.00,,4500.00",
      "2026-03-02,Rent,,1200.00,3300.00",
    ].join("\n");
    const result = parseCsvStatement(csv);
    expect(result.startingBalance).toBe(2500);
    expect(result.transactions.map((row) => row.item)).toEqual(["Payroll", "Rent"]);
  });
});
