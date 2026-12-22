/** As `API_KEY_NAME_MAX` in @credalent/identity, whose entry a client bundle cannot import (apiKeys.test.ts). */
export const API_KEY_NAME_MAX = 80;

/** A live key as Settings lists it, its times already in the workspace's zone. Never the key or its hash. */
export type ApiKeyRow = {
  id: string;
  name: string;
  createdBy: string | null;
  createdOn: string;
  lastUsedOn: string | null;
};

/** What the API keys row shows and does; the controller hook builds it and the component renders it. */
export type ApiKeysView = {
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (name: string) => void;
  nameError: boolean;
  pending: boolean;
  failed: boolean;
  onCreate: () => void;
  /** The new key, held only until the dialog closes. */
  created: string | null;
  copied: boolean | null;
  onCopy: () => void;
  revoking: ApiKeyRow | null;
  onRevoke: (key: ApiKeyRow) => void;
  onRevokeClose: () => void;
  onConfirmRevoke: () => Promise<unknown>;
};
