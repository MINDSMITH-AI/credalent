it('charges the amount shown after a currency switch', () => {
  cy.startCheckout({ currency: 'SAR' }).switchCurrency('AED');
  cy.get('[data-total]').invoke('text').then((shown) => cy.pay().its('charged').should('eq', toMinor(shown)));
});
