'use client';

import { Suspense } from 'react';
import { useWatchlyContext } from '@/lib/watchly-provider';
import { useWatchlyProps } from '@/lib/use-watchly-props';

function DevPropsContent() {
    const context = useWatchlyContext();
    const props = useWatchlyProps();

    return (
        <div className="flex flex-1 flex-col gap-6 px-6 py-10">
            <div>
                <h1 className="text-xl font-semibold tracking-tight">Context + Custom Props</h1>
                <p className="mt-1 max-w-lg text-sm text-zinc-600 dark:text-zinc-400">
                    Partner reference: <code className="font-mono text-xs">useWatchlyContext()</code> receives live TV
                    state via postMessage; <code className="font-mono text-xs">useWatchlyProps()</code> reads Custom
                    Props from the iframe URL query string (set by the App Shell or Dev Kiosk).
                </p>
            </div>

            <section>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">useWatchlyContext()</h2>
                <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900">
                    {JSON.stringify(context, null, 2)}
                </pre>
            </section>

            <section>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">useWatchlyProps()</h2>
                {Object.keys(props).length === 0 ? (
                    <p className="text-sm text-zinc-500">
                        No query params. In Dev Kiosk, add Custom Props in the right panel, or open this route with
                        e.g. <code className="font-mono text-xs">?show_spreads=true</code>.
                    </p>
                ) : (
                    <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900">
                        {JSON.stringify(props, null, 2)}
                    </pre>
                )}
            </section>
        </div>
    );
}

export default function DevPropsPage() {
    return (
        <Suspense fallback={<div className="p-6 text-sm text-zinc-500">Loading props…</div>}>
            <DevPropsContent />
        </Suspense>
    );
}
