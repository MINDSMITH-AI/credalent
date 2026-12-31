import 'server-only';
import { CandidateError, likelyReasons } from '@credalent/candidates';
import { IntakeError, type SheetImportView as IntakeView } from '@credalent/intake';
import type { WorkspaceContext } from '@credalent/workspaces';
import { mergeSides } from '@/features/ranking/server.ts';
import { getAssessment } from '@/server/assessment';
import { getIntake } from '@/server/intake';
import { getCandidates } from '@/server/people';
import { inActiveWorkspace } from '@/server/workspace';
import { sheetImportIdSchema, type SheetImportView } from '../domain/sheetImport.ts';

/**
 * The merge preview of each row whose two people may be joined (AIV-P1-789), as the ranking shows a possible duplicate's:
 * `previewMerge` authorises both records whole, so one a recruiter in a group sees only part of has none.
 */
// shortcut: a few reads per such row; read them together if a sheet ever matches dozens of pairs.
async function joinsOf(ctx: WorkspaceContext, view: IntakeView): Promise<NonNullable<SheetImportView['joins']>> {
  const joins: NonNullable<SheetImportView['joins']> = {};
  const rows = view.rows.flatMap((r) => (r.problem === null && r.match?.joinInto ? [{ row: r.row, ...r.match }] : []));
  if (!rows.length) return joins;
  const side = mergeSides(ctx, await getAssessment().listRanking(ctx, view.jobId));
  for (const { row, email, phone, joinInto } of rows) {
    const merged = joinInto === email.id ? phone.id : email.id;
    try {
      const { survivor: a, merged: b } = await getCandidates().previewMerge(ctx, joinInto ?? '', merged);
      joins[row] = {
        reasons: likelyReasons(a, b),
        survivor: await side(a),
        merged: await side(b, a),
      };
    } catch (error) {
      // Merged or taken off their reach since the check read them: the confirm asks again.
      if (!(error instanceof CandidateError)) throw error;
    }
  }
  return joins;
}

/**
 * The member's own sheet import on this job (AIV-P1-103), for the page, or null: a malformed id, another member's or
 * another workspace's import, or one of another job. Intake authorises `candidate.create`.
 */
export async function loadSheetImport(id: unknown, jobId: string): Promise<SheetImportView | null> {
  const parsed = sheetImportIdSchema.safeParse(id);
  if (!parsed.success) return null;
  try {
    const view = await inActiveWorkspace(async (ctx) => {
      const found = await getIntake().getSheetImport(ctx, parsed.data);
      return found.jobId === jobId ? { ...found, joins: await joinsOf(ctx, found) } : null;
    });
    return view?.value ?? null;
  } catch (error) {
    if (error instanceof IntakeError && error.code === 'sheet_not_found') return null;
    throw error;
  }
}
