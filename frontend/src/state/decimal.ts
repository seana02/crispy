import Big from 'big.js';

export function addDecimals(a: string, b: string): string {
  const result = new Big(a).plus(b);
  return result.toFixed();
}

export function isZero(a: string): boolean {
  if (!a || a.trim() === '') return true;
  return new Big(a).eq(0);
}

const CRYPTO_DECIMALS: Record<string, number> = { BTC: 8, ETH: 18 };

export function formatCurrency(amount: string, currency: string): string {
  const amountBig = new Big(amount);
  const amountNum = amountBig.toNumber();

  const crypto = CRYPTO_DECIMALS[currency];
  if (crypto !== undefined) {
    return `${new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: crypto,
    }).format(amountNum)} ${currency}`;
  }

  const formatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency,
  });

  return formatter.format(amountNum);
}

