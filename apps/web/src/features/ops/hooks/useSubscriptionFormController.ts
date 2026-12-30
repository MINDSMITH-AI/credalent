import { useState } from 'react';
import {
  checkCandidateForm,
  checkWorkspaceForm,
  emptyForm,
  featureRows,
  fieldOf,
  periodsOf,
  sellablePlans,
  type Feature,
  type FirstInvoice,
  type FormErrors,
  membersOf,
  type Plan,
  type SubscriptionErrorCode,
  type SubscriptionFormValues,
  type SubscriptionFormView,
  type WorkspaceRequest,
} from '../domain/subscriptions.ts';
import { searchWorkspaces } from '../services/searchWorkspaces.ts';
import { createSubscription, grantComplimentary, previewSubscription } from '../services/subscriptions.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

/**
 * "Create a subscription" (AIV-P5-028): edit, preview what happens, then create. Nothing is written until "Create
 * subscription". A workspace's first invoice is computed by the server for the preview and again when it creates; the
 * request never carries an amount. `today` is the server's Gulf day, so the form and the server agree on the default start.
 */
export function useSubscriptionFormController(
  plans: Plan[],
  today: string,
  features: Feature[],
  chosen: SubscriptionFormValues['workspace'] = null,
): SubscriptionFormView {
  const [values, setValues] = useState<SubscriptionFormValues>({ ...emptyForm(plans, today), workspace: chosen });
  const [errors, setErrors] = useState<FormErrors>({});
  const [step, setStep] = useState<SubscriptionFormView['step']>('edit');
  const [invoice, setInvoice] = useState<FirstInvoice | null>(null);
  // What the operator was shown: the choice as checked, which is what "Create subscription" sends, never a fresh read of the fields.
  const [request, setRequest] = useState<WorkspaceRequest | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [failure, setFailure] = useState<SubscriptionFormView['failure']>(null);
  // One key per confirm: a second "Create subscription" with the same key creates once. A changed choice is a new request.
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ id: string; name: string }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const { formRef, focusInvalid } = useFocusInvalid();
  // The one place a mistake is shown: the form goes to it.
  const showErrors = (next: FormErrors) => {
    setErrors(next);
    focusInvalid();
  };

  // The preview is of what was typed: changing anything closes it, so a stale card is never the one created.
  const reopen = () => {
    setStep('edit');
    setInvoice(null);
    setRequest(null);
    setFailure(null);
    setRequestKey(crypto.randomUUID());
  };
  const change = (next: SubscriptionFormValues) => {
    setValues(next);
    reopen();
  };
  const refused = (code: SubscriptionErrorCode, featureKey?: string) => {
    const field = fieldOf(code, featureKey);
    if (field) {
      showErrors({ [field]: code });
      setStep('edit');
    } else setFailure(code);
  };

  return {
    formRef,
    values,
    plans: sellablePlans(plans),
    onChange: (field, value) => {
      setErrors(({ [field]: _cleared, ...rest }) => rest);
      change({ ...values, [field]: value });
    },
    onKindChange: (kind) => {
      setErrors({});
      change({ ...values, kind });
    },
    onPlanChange: (planId) => {
      const plan = plans.find((candidate) => candidate.id === planId);
      const periods = periodsOf(plan);
      setErrors({});
      change({
        ...values,
        planId,
        // What was taken on top of the old plan does not carry over.
        addOns: [],
        overrides: {},
        // The new plan's own included members and a period it is sold for: the old ones may not fit.
        members: membersOf(plan) || values.members,
        period: periods.includes(values.period) ? values.period : (periods[0] ?? values.period),
      });
    },
    errors,
    rows: featureRows(
      features,
      plans.find((candidate) => candidate.id === values.planId),
    ),
    onToggleAddOn: (key) => {
      setErrors(({ extras: _cleared, ...rest }) => rest);
      const taken = values.addOns.includes(key);
      change({ ...values, addOns: taken ? values.addOns.filter((other) => other !== key) : [...values.addOns, key] });
    },
    onOverride: (key, draft) => {
      setErrors(({ [`override:${key}` as const]: _cleared, extras: _extras, ...rest }) => rest);
      const { [key]: _old, ...others } = values.overrides;
      change({ ...values, overrides: draft ? { ...others, [key]: draft } : others });
    },
    search: {
      query,
      onQueryChange: setQuery,
      searching,
      results,
      failed: searchFailed,
      onSearch: async () => {
        setSearching(true);
        setSearchFailed(false);
        try {
          const page = await searchWorkspaces({ query, page: 1 });
          setResults(page.rows.slice(0, 8).map((row) => ({ id: row.id, name: row.name })));
        } catch {
          setSearchFailed(true);
        } finally {
          setSearching(false);
        }
      },
      onPick: (workspace) => {
        setResults(null);
        setQuery('');
        setErrors(({ workspace: _cleared, ...rest }) => rest);
        // What was agreed for one workspace is never sent for another; what was set before any was chosen is kept.
        const another = values.workspace !== null && values.workspace.id !== workspace.id;
        change({ ...values, workspace, ...(another && { addOns: [], overrides: {}, reason: '' }) });
        if (another) setErrors({});
      },
    },
    step,
    invoice,
    previewing,
    failure,
    onBack: reopen,
    onPreview: async () => {
      setFailure(null);
      if (values.kind === 'candidate') {
        const checked = checkCandidateForm(values, today);
        if ('errors' in checked) {
          showErrors(checked.errors);
          return;
        }
        setErrors({});
        setStep('preview');
        return;
      }
      const checked = checkWorkspaceForm(values);
      if ('errors' in checked) {
        showErrors(checked.errors);
        return;
      }
      setPreviewing(true);
      try {
        const result = await previewSubscription(checked.request);
        if (!result.ok) {
          refused(result.error, result.featureKey);
          return;
        }
        setErrors({});
        setRequest(checked.request);
        setInvoice(result.value);
        setStep('preview');
      } catch {
        // A 403, a network failure or anything unexpected: nothing was created, and the form says so (never the message).
        setFailure('failed');
      } finally {
        setPreviewing(false);
      }
    },
    // The shared preview banner owns the pending state and the double-click guard. A throw is its "did not go through"
    // message (nothing was created); `false` is a refusal this form already shows, beside its field or as a failure.
    onCreate: async () => {
      setFailure(null);
      const result =
        values.kind === 'candidate'
          ? await grantComplimentary({ accountId: values.accountId, endsOn: values.endsOn, reason: values.reason })
          : request
            ? await createSubscription({ ...request, requestKey })
            : null;
      if (!result) return false;
      if (result.ok) {
        setStep('created');
        return;
      }
      refused(result.error, result.featureKey);
      return false;
    },
  };
}
