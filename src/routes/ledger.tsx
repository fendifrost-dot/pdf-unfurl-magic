import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { RunningLedger } from "@/components/running-ledger";

export const Route = createFileRoute("/ledger")({
  head: () => ({
    meta: [
      { title: "Running balance ledger — PDF Relief" },
      {
        name: "description",
        content:
          "Bank-style running balance. Starting balance, deposits, withdrawals, and ending balance update as you edit. Files stay on this device.",
      },
    ],
  }),
  component: LedgerPage,
});

function LedgerPage() {
  return (
    <AppShell hideFooter>
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Ledger · On this device
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold">Running balance</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Add lines by hand, upload a CSV, or open a statement in{" "}
          <Link to="/edit" className="underline underline-offset-2">
            Edit
          </Link>{" "}
          and choose Running ledger. Nothing is uploaded.
        </p>
        <div className="mt-6">
          <RunningLedger />
        </div>
      </main>
    </AppShell>
  );
}
