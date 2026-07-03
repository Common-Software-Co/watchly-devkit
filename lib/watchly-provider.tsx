'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseAllowedParentOrigins } from './allowed-parent-origins';
import { watchlyContextMessageSchema } from './watchly-post-message';
import { defaultWatchlyContext, type WatchlyContext } from './watchly-schema';

const WatchlyContextReact = createContext<WatchlyContext | undefined>(undefined);

/** Ignore dev tooling and other same-origin postMessage traffic (HMR, etc.). */
function isWatchlyContextEnvelope(data: unknown): data is { type: 'watchly:context'; payload: unknown } {
    return (
        typeof data === 'object' &&
        data !== null &&
        'type' in data &&
        (data as { type: unknown }).type === 'watchly:context'
    );
}

export function WatchlyProvider({ children }: { children: ReactNode }) {
    const [context, setContext] = useState<WatchlyContext>(defaultWatchlyContext);

    const allowedOrigins = useMemo(() => {
        return new Set(parseAllowedParentOrigins(process.env.NEXT_PUBLIC_ALLOWED_PARENT_ORIGINS));
    }, []);

    const onMessage = useCallback(
        (event: MessageEvent) => {
            /** Same-origin dev traffic (Next/Turbopack HMR) can attach huge payloads; gate before heavier work per AGENTS.md. */
            if (!isWatchlyContextEnvelope(event.data)) {
                return;
            }

            if (!allowedOrigins.has(event.origin)) {
                return;
            }

            const inIframe = typeof window !== 'undefined' && window.parent !== window;
            if (inIframe && event.source !== window.parent) {
                return;
            }

            const parsed = watchlyContextMessageSchema.safeParse(event.data);
            if (!parsed.success) {
                if (process.env.NODE_ENV === 'development') {
                    console.warn('[watchlyDevkit] Ignoring invalid watchly:context payload', parsed.error.flatten());
                }
                return;
            }

            setContext(parsed.data.payload);
        },
        [allowedOrigins],
    );

    useEffect(() => {
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [onMessage]);

    // Announce readiness to the parent so it can re-send the latest WatchlyContext.
    // postMessage does not queue; if the parent posts before this listener is attached, that
    // message is lost. The App Shell (and machine cloud-ui-v1) listen for `watchly:ready` and
    // re-send context on receipt (with onLoad as a fallback).
    useEffect(() => {
        if (typeof window === 'undefined' || window.parent === window) {
            return;
        }
        window.parent.postMessage({ type: 'watchly:ready' as const }, '*');
    }, []);

    return <WatchlyContextReact.Provider value={context}>{children}</WatchlyContextReact.Provider>;
}

export function useWatchlyContext(): WatchlyContext {
    const value = useContext(WatchlyContextReact);
    if (value === undefined) {
        throw new Error('useWatchlyContext must be used within a WatchlyProvider');
    }
    return value;
}
