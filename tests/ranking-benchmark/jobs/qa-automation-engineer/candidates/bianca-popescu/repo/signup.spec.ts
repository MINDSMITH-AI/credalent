test('one phone number makes one account under parallel sign-up', async ({ api }) => {
  const phone = uniquePhone();
  const results = await Promise.all([api.signUp({ phone }), api.signUp({ phone })]);
  expect(results.map((r) => r.status).toSorted()).toEqual([201, 409]);
});
