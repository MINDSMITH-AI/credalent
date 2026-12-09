import { useRef, useState } from 'react';
import type { LinkCodeModel } from '../domain/linkCode.ts';
import { confirmLinkCode } from '../services/answerRequest.ts';

/** The link code form (AIV-P1-409): one try at a time; the server counts and limits the tries. */
export function useLinkCodeController(services = { confirmLinkCode }): LinkCodeModel {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<LinkCodeModel['result']>(null);
  const busy = useRef(false);
  return {
    code,
    onCode: setCode,
    result,
    async onSubmit() {
      if (busy.current) return;
      busy.current = true;
      setResult('checking');
      setResult(await services.confirmLinkCode({ code }).catch(() => 'failed' as const));
      busy.current = false;
    },
  };
}
