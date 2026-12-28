'use client';

import { CompanyOwnerCard } from '@/features/ops/components/CompanyOwnerCard.tsx';
import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';
import { CompanyPlacesCard } from '@/features/ops/components/CompanyPlacesCard.tsx';
import type { CompanyOwnerCard as OwnerCard, CompanyPlaces } from '@/features/ops/domain/company.ts';
import type { CompanyPeopleView, CompanyPersonRow } from '@/features/ops/domain/companyPeople.ts';
import { useCompanyOwnerController } from '@/features/ops/hooks/useCompanyOwnerController.ts';
import { useCompanyPeopleController } from '@/features/ops/hooks/useCompanyPeopleController.ts';
import { useCompanyPlacesController } from '@/features/ops/hooks/useCompanyPlacesController.ts';

/** "Places" (AIV-P2-205): null reads "Not available for this workspace." */
function Places({ workspaceId, places }: { workspaceId: string; places: CompanyPlaces | null }) {
  return <CompanyPlacesCard {...useCompanyPlacesController(workspaceId, places)} />;
}

/** "Change the owner" (AIV-P2-205). */
function Owner({ workspaceId, card }: { workspaceId: string; card: OwnerCard }) {
  return <CompanyOwnerCard {...useCompanyOwnerController(workspaceId, card)} />;
}

/**
 * A company's people with their filter and pages, "Help to sign in" and an invitation's "Send again" (AIV-P2-204), and
 * beside them the cards the viewer's role may use (AIV-P2-205): `places` and `owner` are undefined for a role that may
 * not, which was then given no figures either.
 */
export function CompanyPeopleClient({
  workspaceId,
  rows,
  now,
  help,
  places,
  owner,
}: {
  workspaceId: string;
  rows: CompanyPersonRow[];
  now: Date;
  help: CompanyPeopleView['help'];
  places?: CompanyPlaces | null;
  owner?: OwnerCard | null;
}) {
  return (
    <CompanyPeople
      view={useCompanyPeopleController(workspaceId, rows, now, help)}
      can={{ places: places !== undefined, owner: !!owner }}
      cards={
        (places !== undefined || owner) && (
          <>
            {places !== undefined && <Places workspaceId={workspaceId} places={places} />}
            {owner && <Owner workspaceId={workspaceId} card={owner} />}
          </>
        )
      }
    />
  );
}
