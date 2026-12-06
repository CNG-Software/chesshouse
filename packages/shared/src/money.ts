// Money is ALWAYS integer cents. This is the only place cents become a display string.
// Never do arithmetic on dollars, never use floats for amounts.

export type Cents = number;

export function assertCents(value: number): Cents {
    if (!Number.isSafeInteger(value)) {
        throw new Error(`Not an integer cents amount: ${value}`);
    }
    return value;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatCents(cents: Cents): string {
    return usd.format(assertCents(cents) / 100);
}

// Display-only. The authoritative rake is computed by settle_match in Postgres.
export function rakeFor(entryFeeCents: Cents, prizeCents: Cents): Cents {
    return assertCents(entryFeeCents) * 2 - assertCents(prizeCents);
}
