// Countries and VAT changed outside server/operator.ts (AIV-P5-074).
type Vat = Record<'addCountry' | 'addRate' | 'retireCountry', (input: unknown) => Promise<void>>;
export const change = async (vat: Vat) => {
  await vat.addCountry({});
  await vat.addRate({});
  await vat.retireCountry({});
};
