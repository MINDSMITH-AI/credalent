export const read = (people: { listPeople(id: string): unknown }) => people.listPeople('w');
