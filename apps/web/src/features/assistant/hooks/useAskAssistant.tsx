'use client';

import { createContext, useContext } from 'react';

const AskAssistant = createContext<((question: string) => void) | null>(null);

/** The shell provides it for members who may ask; a page's assistant strip opens the drawer with a question through it. */
export const AskAssistantProvider = AskAssistant.Provider;

/** Null where the member may not ask (hiring owners, interviewers): the page then draws no assistant strip. */
export const useAskAssistant = () => useContext(AskAssistant);
