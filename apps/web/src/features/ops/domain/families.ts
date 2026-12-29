// Job families and their roles (AIV-P1-556), as the operator's Families page shows them. Pure (ADR-003).
import { familyStatus, isOffered, type EditorVersion, type EntryStatus } from '@credalent/jobs';
import type { Refusal } from './catalogueEditor.ts';

export { draftFamilySchema, draftRoleFamilySchema } from '@credalent/jobs';

export type FamilyRole = { key: string; label: string };
export type FamilyRow = { key: string; label: string; status: EntryStatus; roles: FamilyRole[] };

/** The live version's families, each with its roles (archived roles left out), and the roles no family holds yet. */
export function familiesModel(published: EditorVersion) {
  const roles = published.jobTypes.filter((t) => t.state !== 'archived');
  const role = (t: (typeof roles)[number]): FamilyRole => ({ key: t.key, label: t.label.en });
  return {
    version: published.version,
    families: published.families.map((f): FamilyRow => ({
      key: f.key,
      label: f.label.en,
      status: familyStatus(published, f),
      roles: roles.filter((t) => t.family === f.key).map(role),
    })),
    unplaced: roles.filter((t) => !published.families.some((f) => f.key === t.family)).map(role),
    /** Every role, and the families a role may move to: published or deprecated. */
    allRoles: roles.map(role),
    targets: published.families.filter(isOffered).map((f) => ({ key: f.key, label: f.label.en })),
  };
}
export type FamiliesModel = ReturnType<typeof familiesModel>;

export type FamilyForm = { adding: boolean; key: string; label: string; duplicateReason: string };
export type MoveForm = { jobTypeKey: string; family: string };

/** What the Families page shows and does; the controller hook builds it and the component renders it. */
export type FamiliesView = {
  model: FamiliesModel;
  form: FamilyForm | null;
  /** The dialog's form, for going to the field a refusal names. */
  formRef: { current: HTMLFormElement | null };
  error: Refusal | null;
  move: MoveForm;
  moveError: Refusal | null;
  pending: boolean;
  onAdd: () => void;
  onRename: (key: string, label: string) => void;
  onFormChange: (patch: Partial<FamilyForm>) => void;
  onClose: () => void;
  onSave: () => Promise<void> | null;
  onMoveChange: (patch: Partial<MoveForm>) => void;
  onMove: () => Promise<void>;
};

/** A key the operator types for a new family: as the catalogue's key rule has it, from the label when left empty. */
export const keyFromLabel = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'f_$1')
    .slice(0, 48);
