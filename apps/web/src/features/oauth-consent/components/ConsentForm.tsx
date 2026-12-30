import { ButtonRow, Button, RadioGroup } from '@credalent/ui';

// The consent step of Credalent's authorization server (AIV-P1-224). No artboard: it sits in the SignIn artboard's
// shell (AuthPage) with that page's type, 48 px buttons and one primary action. Deviation: no artboard exists for the
// consent page itself, so its body follows the ticket's text and ADR-021's limits. Deviation (AIV-P1-262): "Use
// another account" sits in the "Signed in as" line as an underlined text button, the sign-in page's "Forgot password?"
// pattern, not as a second large button beside Allow: it belongs to the account it changes, and Allow stays the one
// primary action. AIV-P1-417 adds, above the account line, "Only continue if you just started this in {client}." with
// the host of a CIMD client's id, then the one workspace (the active one preselected) and what the client may do
// ("Read only" preselected), as native radio groups (`RadioGroup`).

type ConsentFormProps = {
  /** The checked authorize request, posted back so the action checks it again. */
  fields: Readonly<Record<string, string>>;
  action: (form: FormData) => Promise<void>;
  /** Ends this session and signs in again for the same request ("Use another account"). */
  switchAccount: (form: FormData) => Promise<void>;
  /** The person's workspaces, one of which the grant reaches; none while they belong to none. */
  workspaces: readonly { id: string; name: string }[];
  activeWorkspace: string | null;
  labels: {
    warning: string;
    /** "It says it is client.example", for a client named by its own metadata document; null otherwise. */
    clientHost: string | null;
    signedInAs: string;
    useAnother: string;
    workspace: string;
    scope: string;
    read: string;
    write: string;
    canTitle: string;
    can: readonly string[];
    cannotTitle: string;
    cannot: readonly string[];
    region: string;
    allow: string;
    cancel: string;
  };
};

function List({ id, title, items }: { id: string; title: string; items: readonly string[] }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lead leading-6 font-bold">
        {title}
      </h2>
      <ul className="flex list-disc flex-col gap-2 ps-5 text-body leading-6 text-text-2">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

const SWITCH_FORM = 'consent-switch-account';
const DENY_FORM = 'consent-deny';

function Fields({ fields }: { fields: Readonly<Record<string, string>> }) {
  return Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

export function ConsentForm({
  fields,
  action,
  switchAccount,
  workspaces,
  activeWorkspace,
  labels: l,
}: ConsentFormProps) {
  return (
    <>
      <form action={action} className="flex flex-col gap-6">
        <Fields fields={fields} />
        {/* A phished approval of a flow someone else started is the risk this line names (AIV-P1-417). */}
        <div className="flex flex-col gap-1 text-body leading-6 text-text">
          <p className="font-bold">{l.warning}</p>
          {l.clientHost && <p className="text-text-2">{l.clientHost}</p>}
        </div>
        {/* Which account the client will act as, so a session left in this browser is never granted unseen. */}
        <p className="flex flex-wrap items-center gap-x-2 text-body leading-6 text-text">
          {l.signedInAs}
          <button
            type="submit"
            form={SWITCH_FORM}
            className="inline-flex min-h-11 cursor-pointer items-center underline decoration-1 underline-offset-3 hover:text-brand-hover"
          >
            {l.useAnother}
          </button>
        </p>
        {workspaces.length > 0 && (
          <RadioGroup
            legend={l.workspace}
            name="grant_workspace"
            required
            options={workspaces.map(({ id, name }) => ({ value: id, label: name }))}
            {...(activeWorkspace && { defaultValue: activeWorkspace })}
          />
        )}
        <RadioGroup
          legend={l.scope}
          name="grant_scope"
          defaultValue="read"
          options={[
            { value: 'read', label: l.read },
            { value: 'write', label: l.write },
          ]}
        />
        <List id="consent-can" title={l.canTitle} items={l.can} />
        <List id="consent-cannot" title={l.cannotTitle} items={l.cannot} />
        <p className="text-meta leading-5 text-text-2">{l.region}</p>
        {/* Cancel is drawn first but posts its own form, so Enter in this one still sends Allow (AIV-P2-243). */}
        <ButtonRow
          cancel={
            <Button type="submit" form={DENY_FORM} name="decision" value="deny" size="large">
              {l.cancel}
            </Button>
          }
          main={
            <Button type="submit" name="decision" value="allow" variant="primary" size="large">
              {l.allow}
            </Button>
          }
        />
      </form>
      <form id={DENY_FORM} action={action} hidden>
        <Fields fields={fields} />
      </form>
      {/* Its own form, as forms do not nest: the "Use another account" button above submits it through `form`. */}
      <form id={SWITCH_FORM} action={switchAccount} hidden>
        <Fields fields={fields} />
      </form>
    </>
  );
}
