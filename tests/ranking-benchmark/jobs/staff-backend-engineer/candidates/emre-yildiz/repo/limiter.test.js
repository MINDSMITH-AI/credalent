it('refuses the 11th call in a burst of 10', async () => {
  for (let i = 0; i < 10; i++) expect(await take('k')).toBe(true);
  expect(await take('k')).toBe(false);
});
