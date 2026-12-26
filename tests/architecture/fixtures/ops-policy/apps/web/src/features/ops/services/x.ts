'use server';

export async function checked() {
  await platformOperator('console.open');
}

export async function unchecked() {
  return null;
}
