import 'server-only';
import type { DefinitionKind, DefinitionView, Library, RoleTemplate } from '@credalent/jobs';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { getLibrary } from '@/server/jobs';
import { isAdmin } from '@credalent/workspaces';
import { libraryPages, type LibraryPages, type LibraryQuery } from '../domain/libraryPages.ts';

// The library pages' reads (AIV-P1-559). Each runs in the member's workspace transaction and the jobs module authorises
// it: `library.read` for the overview (admins and recruiters), and `library.manage` before a form opens, since only an
// admin changes the library. The pages sit behind `requireScreen('settings')`, so a hiring owner or interviewer gets the not-found page before any read; called directly, the read refuses them (403).

/** The overview: the asked page of each list and whether this member may change it. Null with no active workspace. */
export async function loadLibrary(query: LibraryQuery): Promise<{ library: LibraryPages; canManage: boolean } | null> {
  const result = await inActiveWorkspace(async (ctx) => ({
    library: libraryPages(await getLibrary().getLibrary(ctx), query),
    canManage: isAdmin(ctx.role),
  }));
  return result?.value ?? null;
}

type Opened = { view: DefinitionView | null; library: Library };

/**
 * What the definition form opens with: a stored definition by id (null `view`: not in this workspace, a 404), or the
 * platform entry an override or an extension names. With `ref` null it is a new private definition.
 */
export async function loadDefinition(
  target: { id: string } | { kind: DefinitionKind; packKey: string; key: string } | null,
): Promise<Opened | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    await getWorkspaces().authorize(ctx, 'library.manage');
    const library = await getLibrary().getLibrary(ctx);
    return { view: target ? await getLibrary().getDefinition(ctx, target) : null, library };
  });
  return result?.value ?? null;
}

/** The template form's data: the template (null: none such here, or a new one) and the library to choose from. */
export async function loadTemplate(
  id: string | null,
): Promise<{ template: RoleTemplate | null; library: Library } | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    await getWorkspaces().authorize(ctx, 'library.manage');
    return {
      template: id ? await getLibrary().getTemplate(ctx, id) : null,
      library: await getLibrary().getLibrary(ctx),
    };
  });
  return result?.value ?? null;
}
