'use client';

import { useMemo } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Reads Custom Props from the iframe URL query string.
 *
 * The App Shell encodes each Component's `PropEntry[]` as `?key=value` on the iframe `src`
 * (keys preserved exactly; values are public configuration — never secrets). Partners should
 * call this hook (or wrap the consuming tree in `<Suspense>`) to receive those props as a
 * `Record<string, string>`.
 *
 * Note: `useSearchParams()` requires a Suspense boundary for static generation / `next build`.
 */
export function useWatchlyProps(): Record<string, string> {
    const searchParams = useSearchParams();

    return useMemo(() => {
        const props: Record<string, string> = {};
        searchParams.forEach((value, key) => {
            props[key] = value;
        });
        return props;
    }, [searchParams]);
}
