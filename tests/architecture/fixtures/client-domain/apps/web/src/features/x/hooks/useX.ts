'use client';

import { x } from '../domain/a';
import '../domain/allowed/exportType';
import '../domain/allowed/typeImport';
import '../domain/allowed/ui';
import '../domain/reported/inlineType';
import '../domain/reported/mixed';
import '../domain/reported/reexport';
import '../domain/reported/sideEffect';
import type { Typed } from '../domain/typeOnlyClient';
import { save } from '../services/actions';

export const useX = (typed: Typed) => [x, save, typed, () => import('../domain/lazy')];
