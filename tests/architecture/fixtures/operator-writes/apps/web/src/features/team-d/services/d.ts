// Fixture: more places and a company's owner (AIV-P2-205) asked for outside server/operator.ts.
export const run = (s: {
  replaceOwner(i: unknown): void;
  ownerChangeFacts(id: string): void;
  givePlaces(i: unknown): void;
  previewPlaces(id: string, n: number): void;
  checkPlaces(i: unknown): void;
}) => {
  s.ownerChangeFacts('w');
  s.replaceOwner({});
  s.previewPlaces('w', 12);
  s.checkPlaces({});
  s.givePlaces({});
};
