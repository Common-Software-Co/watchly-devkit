'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import watchlyLogoDark from '@/app/images/watchly/watchly-logo-dark.png';
import watchlyLogoLight from '@/app/images/watchly/watchly-logo-light.png';
import { DevKioskSchemaReference } from '@/components/dev-kiosk-schema-reference';
import type { DevKioskAppRoute } from '@/lib/dev-kiosk-routes.generated';
import { defaultWatchlyContext, watchlyFrameSchema, type WatchlyContext } from '@/lib/watchly-schema';

type FrameImageRoute = WatchlyContext['frame']['imageRoute'];

const DEV_KIOSK_IMAGE_ROUTES = watchlyFrameSchema.shape.imageRoute.options;

/**
 * Panel layouts for the device preview. Each layout splits the portrait device vertically into
 * one or more stacked panels (top → bottom). The app iframe is "pinned" into one panel; the others
 * render inert placeholders so you can preview how the app looks when it only owns part of the screen.
 *
 * `panels` are percentage heights and must sum to ~100.
 */
export type DevKioskPanelLayout = {
    id: string;
    label: string;
    panels: readonly number[];
};

export const DEV_KIOSK_PANEL_LAYOUTS = [
    { id: 'full', label: 'Full screen', panels: [100] },
    { id: 'split-20-60-20', label: '20 / 60 / 20', panels: [20, 60, 20] },
    { id: 'split-20-80', label: '20 / 80', panels: [20, 80] },
    { id: 'thirds', label: '33 / 33 / 33', panels: [33.34, 33.33, 33.33] },
] as const satisfies readonly DevKioskPanelLayout[];

const DEV_KIOSK_DEFAULT_LAYOUT_ID = DEV_KIOSK_PANEL_LAYOUTS[0].id;

function getPanelLayout(id: string): DevKioskPanelLayout {
    return DEV_KIOSK_PANEL_LAYOUTS.find((l) => l.id === id) ?? DEV_KIOSK_PANEL_LAYOUTS[0];
}

/**
 * The device renders portrait 9:16. The iframe is mounted at a "virtual" pixel resolution (the
 * width below; height follows the aspect ratio) and then CSS-scaled to fit the on-screen box — the
 * embedded app sees the full virtual viewport, exactly like Chrome DevTools device emulation.
 */
const DEV_KIOSK_DEVICE_ASPECT = 16 / 9; // height / width (portrait)
const DEV_KIOSK_RENDER_WIDTH_PRESETS = [360, 540, 720, 1080] as const;
const DEV_KIOSK_DEFAULT_RENDER_WIDTH = 1080;
const DEV_KIOSK_MIN_RENDER_WIDTH = 120;
const DEV_KIOSK_MAX_RENDER_WIDTH = 4096;

function deviceRenderHeight(width: number): number {
    return Math.round(width * DEV_KIOSK_DEVICE_ASPECT);
}

/** Query marker: Dev Kiosk adds this to iframe URLs so nested /dev-kiosk can detect the embed preview. */
export const DEV_KIOSK_IFRAME_QUERY_KEY = 'i';
export const DEV_KIOSK_IFRAME_QUERY_VALUE = 'frame';

/**
 * Appends `?i=frame` (merging with existing search) for URLs loaded inside the Dev Kiosk preview iframe.
 * Optional `customProps` are appended as query params (same encoding the App Shell uses for Custom Props).
 */
export function appendDevKioskIframeEmbedParam(
    pathOrHref: string,
    customProps: Record<string, string> = {},
): string {
    const raw = pathOrHref.trim() || '/';
    const prefixed = raw.startsWith('/') ? raw : `/${raw}`;
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const u = new URL(prefixed, base);
    u.searchParams.set(DEV_KIOSK_IFRAME_QUERY_KEY, DEV_KIOSK_IFRAME_QUERY_VALUE);
    for (const [key, value] of Object.entries(customProps)) {
        if (key === '' || key === DEV_KIOSK_IFRAME_QUERY_KEY) continue;
        u.searchParams.set(key, value);
    }
    return `${u.pathname}${u.search}${u.hash}`;
}

function stripDevKioskIframeEmbedParam(pathOrHref: string): string {
    const raw = pathOrHref.trim() || '/';
    const prefixed = raw.startsWith('/') ? raw : `/${raw}`;
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const u = new URL(prefixed, base);
    u.searchParams.delete(DEV_KIOSK_IFRAME_QUERY_KEY);
    const q = u.searchParams.toString();
    return `${u.pathname}${q ? `?${q}` : ''}${u.hash}`;
}

function pickDefaultIframePath(routes: readonly string[]): string {
    if (routes.includes('/example')) {
        return '/example';
    }
    return routes[0] ?? '/';
}

export type DevKioskProps = {
    routes: readonly DevKioskAppRoute[];
};

function parseParticipants(text: string): string[] | null {
    const t = text.trim();
    if (!t) return null;
    return t
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

function DevKioskNestedSimulatorMessage() {
    return (
        <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-zinc-100 px-6 text-center text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
            <h1 className="text-sm font-semibold tracking-tight">Dev Kiosk</h1>
            <p className="max-w-md text-sm text-zinc-600 dark:text-zinc-400">
                Technically, you can load another dev-kiosk inside this existing dev-kiosk... but we found it to be too
                dev-kiosk-y.
            </p>
            <p className="max-w-md text-sm text-zinc-600 dark:text-zinc-400">
                👈 Try one of your routes in the left nav instead.
            </p>
            <Link
                href="/?i=frame"
                className="text-sm font-medium text-emerald-700 underline underline-offset-4 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
                Or go back
            </Link>
        </div>
    );
}

export function DevKiosk({ routes }: DevKioskProps) {
    const searchParams = useSearchParams();
    // The dev-kiosk appends a query string param to URLs that it loads inside the iframe: ?i=frame
    // We use this to determine if the dev-kiosk is trying to load itself inside its own iframe.
    const isInsideDevKioskIframe = searchParams.get(DEV_KIOSK_IFRAME_QUERY_KEY) === DEV_KIOSK_IFRAME_QUERY_VALUE;

    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [iframeReady, setIframeReady] = useState(false);

    const [leftCollapsed, setLeftCollapsed] = useState(false);
    const [rightCollapsed, setRightCollapsed] = useState(false);

    const [iframePath, setIframePath] = useState(() => pickDefaultIframePath(routes));
    const [manualPath, setManualPath] = useState(() => pickDefaultIframePath(routes));

    const [layoutId, setLayoutId] = useState<string>(DEV_KIOSK_DEFAULT_LAYOUT_ID);
    const [pinnedPanel, setPinnedPanel] = useState(0);
    const activeLayout = getPanelLayout(layoutId);

    // Virtual render resolution for the embedded app (decoupled from the on-screen preview size).
    const [renderWidth, setRenderWidth] = useState<number>(DEV_KIOSK_DEFAULT_RENDER_WIDTH);
    const [renderWidthText, setRenderWidthText] = useState<string>(String(DEV_KIOSK_DEFAULT_RENDER_WIDTH));
    const renderHeight = deviceRenderHeight(renderWidth);

    // Measured on-screen width of the device's content box; used to scale the virtual iframe to fit.
    const frameContentRef = useRef<HTMLDivElement>(null);
    const [frameContentWidth, setFrameContentWidth] = useState(0);
    const displayScale = frameContentWidth > 0 ? frameContentWidth / renderWidth : 0;

    const [nextFrameSequence, setNextFrameSequence] = useState(1);

    const [isSport, setIsSport] = useState(false);
    const [nonSportFrameCount, setNonSportFrameCount] = useState(0);
    const [imageRoute, setImageRoute] = useState<FrameImageRoute>('unknown');
    const [isCommercial, setIsCommercial] = useState(false);
    const [currentSport, setCurrentSport] = useState('');
    const [participantsText, setParticipantsText] = useState('');

    /** Custom Props injected into the iframe URL (mirrors App Shell PropEntry[] → query string). */
    const [customProps, setCustomProps] = useState<Array<{ key: string; value: string }>>([]);
    const [draftPropKey, setDraftPropKey] = useState('');
    const [draftPropValue, setDraftPropValue] = useState('');

    const customPropsRecord = customProps.reduce<Record<string, string>>((acc, { key, value }) => {
        if (key !== '') acc[key] = value;
        return acc;
    }, {});

    const iframeSrc = appendDevKioskIframeEmbedParam(iframePath, customPropsRecord);

    const sendToIframe = useCallback(() => {
        const win = iframeRef.current?.contentWindow;
        if (!win || typeof window === 'undefined') return;

        const targetOrigin = window.location.origin;

        const seq = nextFrameSequence;
        const payload: WatchlyContext = {
            frame: {
                frameSequence: seq,
                isSport,
                nonSportFrameCount,
                imageRoute,
                isCommercial,
                currentSport: currentSport.trim() === '' ? null : currentSport.trim(),
                currentEventParticipants: parseParticipants(participantsText),
            },
            device: defaultWatchlyContext.device,
        };

        const message = {
            type: 'watchly:context' as const,
            payload,
        };

        win.postMessage(message, targetOrigin);
        setNextFrameSequence((n) => n + 1);
    }, [nextFrameSequence, isSport, nonSportFrameCount, imageRoute, isCommercial, currentSport, participantsText]);

    const applyManualPath = useCallback(() => {
        const p = manualPath.trim() || '/';
        const normalized = p.startsWith('/') ? p : `/${p}`;
        setIframeReady(false);
        setIframePath(stripDevKioskIframeEmbedParam(normalized));
    }, [manualPath]);

    // Moving the iframe between panels remounts it (the browser reloads the document), so reset the
    // ready flag until the new mount fires onLoad again.
    const selectLayout = useCallback((nextId: string) => {
        const next = getPanelLayout(nextId);
        setLayoutId(next.id);
        setPinnedPanel((p) => Math.min(p, next.panels.length - 1));
        setIframeReady(false);
    }, []);

    const pinPanel = useCallback(
        (index: number) => {
            if (index === pinnedPanel) return;
            setIframeReady(false);
            setPinnedPanel(index);
        },
        [pinnedPanel],
    );

    const applyRenderWidth = useCallback((raw: number) => {
        if (!Number.isFinite(raw)) return;
        const clamped = Math.round(Math.min(DEV_KIOSK_MAX_RENDER_WIDTH, Math.max(DEV_KIOSK_MIN_RENDER_WIDTH, raw)));
        setRenderWidth(clamped);
        setRenderWidthText(String(clamped));
    }, []);

    // Track the device's on-screen content width so the virtual iframe can be scaled to fit it.
    useEffect(() => {
        const el = frameContentRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver((entries) => {
            const width = entries[entries.length - 1]?.contentRect.width;
            if (typeof width === 'number') setFrameContentWidth(width);
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    // Re-send context when the child announces readiness (postMessage does not queue).
    useEffect(() => {
        const onChildReady = (event: MessageEvent) => {
            if (
                event.source === iframeRef.current?.contentWindow &&
                (event.data as { type?: unknown } | null)?.type === 'watchly:ready'
            ) {
                sendToIframe();
            }
        };
        window.addEventListener('message', onChildReady);
        return () => window.removeEventListener('message', onChildReady);
    }, [sendToIframe]);

    // Prevent loading the dev-kiosk inside itself.
    if (isInsideDevKioskIframe) {
        return <DevKioskNestedSimulatorMessage />;
    }

    return (
        <div className="flex h-[100dvh] min-h-0 flex-col bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
            <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
                <div className="flex items-center gap-2.5">
                    <Image
                        src={watchlyLogoLight}
                        alt="Watchly"
                        priority
                        className="block h-5 w-auto dark:hidden"
                    />
                    <Image
                        src={watchlyLogoDark}
                        alt="Watchly"
                        priority
                        className="hidden h-5 w-auto dark:block"
                    />
                    <span aria-hidden className="text-base font-light text-zinc-300 dark:text-zinc-700">
                        |
                    </span>
                    <h1 className="text-sm font-semibold tracking-tight">DevKiosk</h1>
                </div>
                <p className="max-w-xl text-xs text-zinc-500 dark:text-zinc-400">
                    Parent simulator (dev only). Iframe loads Watchly Devkit routes; postMessage uses{' '}
                    <code className="font-mono" suppressHydrationWarning title="Origin is only known in the browser">
                        {typeof window !== 'undefined' ? window.location.origin : '…'}
                    </code>
                    as the origin.
                </p>
            </header>

            <div className="flex min-h-0 min-w-0 flex-1">
                {/* Left: routes */}
                <aside
                    className={`flex shrink-0 flex-col border-r border-zinc-200 bg-white transition-[width] duration-200 ease-out dark:border-zinc-800 dark:bg-zinc-900 ${
                        leftCollapsed ? 'w-10' : 'w-56'
                    }`}
                >
                    <button
                        type="button"
                        onClick={() => setLeftCollapsed((c) => !c)}
                        className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-2 py-2 text-left text-xs font-medium uppercase tracking-wide text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
                        aria-expanded={!leftCollapsed}
                    >
                        <span className={leftCollapsed ? 'sr-only' : ''}>Routes</span>
                        <span aria-hidden>{leftCollapsed ? '»' : '«'}</span>
                    </button>
                    {!leftCollapsed && (
                        <nav className="min-h-0 flex-1 overflow-y-auto p-2">
                            <ul className="space-y-1">
                                {routes.map((route) => (
                                    <li key={route}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIframeReady(false);
                                                setIframePath(route);
                                                setManualPath(route);
                                            }}
                                            className={`w-full rounded-md px-2 py-1.5 text-left font-mono text-xs ${
                                                iframePath === route
                                                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                                                    : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                            }`}
                                        >
                                            {route}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    )}
                </aside>

                {/* Center: portrait TV frame + iframe (1080×1920 / 9:16) */}
                <div className="flex min-w-0 flex-1 flex-col bg-zinc-200/80 dark:bg-zinc-950">
                    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
                            <span className="shrink-0 text-zinc-500">Manual path</span>
                            <input
                                value={manualPath}
                                onChange={(e) => setManualPath(e.target.value)}
                                className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                                placeholder="/example"
                            />
                        </label>
                        <button
                            type="button"
                            onClick={applyManualPath}
                            className="shrink-0 rounded bg-zinc-200 px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                        >
                            Apply
                        </button>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
                        <label className="flex items-center gap-2 text-xs">
                            <span className="shrink-0 text-zinc-500">Layout</span>
                            <select
                                value={layoutId}
                                onChange={(e) => selectLayout(e.target.value)}
                                className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                            >
                                {DEV_KIOSK_PANEL_LAYOUTS.map((layout) => (
                                    <option key={layout.id} value={layout.id}>
                                        {layout.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {activeLayout.panels.length > 1 && (
                            <div className="flex items-center gap-2 text-xs">
                                <span className="shrink-0 text-zinc-500">Pin app to</span>
                                <div className="flex flex-wrap gap-1">
                                    {activeLayout.panels.map((fraction, i) => (
                                        <button
                                            key={i}
                                            type="button"
                                            onClick={() => pinPanel(i)}
                                            className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                                                pinnedPanel === i
                                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                                    : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                            }`}
                                            title={`Panel ${i + 1} · ${fraction}% tall`}
                                        >
                                            {i + 1} · {fraction}%
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="flex items-center gap-2 text-xs">
                            <span className="shrink-0 text-zinc-500">Render width</span>
                            <input
                                type="number"
                                value={renderWidthText}
                                min={DEV_KIOSK_MIN_RENDER_WIDTH}
                                max={DEV_KIOSK_MAX_RENDER_WIDTH}
                                onChange={(e) => setRenderWidthText(e.target.value)}
                                onBlur={() => applyRenderWidth(Number(renderWidthText))}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') applyRenderWidth(Number(renderWidthText));
                                }}
                                className="w-20 rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                            />
                            <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                                × {renderHeight}px
                                {displayScale > 0 ? ` · ${Math.round(displayScale * 100)}%` : ''}
                            </span>
                            <div className="flex flex-wrap gap-1">
                                {DEV_KIOSK_RENDER_WIDTH_PRESETS.map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => applyRenderWidth(preset)}
                                        className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                                            renderWidth === preset
                                                ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                                                : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                        }`}
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-gray-300">
                        <div className="flex min-h-full flex-1 items-center justify-center p-4">
                            <div
                                className="relative box-border shrink-0 overflow-hidden rounded-md border-[10px] border-zinc-950 bg-zinc-950 shadow-[0_24px_64px_rgba(0,0,0,0.38)] dark:border-black dark:bg-black dark:shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
                                style={{
                                    aspectRatio: '9 / 16',
                                    width: 'min(100%, calc((100dvh - 7.5rem) * 9 / 16), calc(100vw * 0.92))',
                                }}
                            >
                                <div ref={frameContentRef} className="absolute inset-0 flex flex-col">
                                    {activeLayout.panels.map((fraction, i) => {
                                        const isPinned = i === pinnedPanel;
                                        // Virtual pixel height of this panel at the chosen render width.
                                        const panelRenderHeight = (renderHeight * fraction) / 100;
                                        return (
                                            <div
                                                key={`${layoutId}:${i}`}
                                                className={`relative min-h-0 w-full overflow-hidden ${
                                                    i > 0 ? 'border-t border-dashed border-white/15' : ''
                                                }`}
                                                style={{ height: `${fraction}%` }}
                                            >
                                                {isPinned ? (
                                                    <iframe
                                                        ref={iframeRef}
                                                        title="Watchly Devkit embed"
                                                        className="absolute left-0 top-0 border-0 bg-zinc-950 dark:bg-black"
                                                        src={iframeSrc}
                                                        onLoad={() => setIframeReady(true)}
                                                        style={{
                                                            width: `${renderWidth}px`,
                                                            height: `${panelRenderHeight}px`,
                                                            transform: `scale(${displayScale})`,
                                                            transformOrigin: 'top left',
                                                            visibility: displayScale > 0 ? 'visible' : 'hidden',
                                                        }}
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => pinPanel(i)}
                                                        className="group flex size-full flex-col items-center justify-center gap-1 bg-zinc-900/95 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                                                    >
                                                        <span className="font-mono text-[11px] uppercase tracking-wide">
                                                            Panel {i + 1} · {fraction}%
                                                        </span>
                                                        <span className="text-[10px] opacity-0 transition-opacity group-hover:opacity-100">
                                                            Click to pin app here
                                                        </span>
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right: schema reference + simulator */}
                <aside
                    className={`flex shrink-0 flex-col border-l border-zinc-200 bg-white transition-[width] duration-200 ease-out dark:border-zinc-800 dark:bg-zinc-900 ${
                        rightCollapsed ? 'w-10' : 'min-w-[18rem] w-[26rem]'
                    }`}
                >
                    <button
                        type="button"
                        onClick={() => setRightCollapsed((c) => !c)}
                        className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-2 py-2 text-left text-xs font-medium uppercase tracking-wide text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
                        aria-expanded={!rightCollapsed}
                    >
                        <span className={rightCollapsed ? 'sr-only' : ''}>Message simulator</span>
                        <span aria-hidden>{rightCollapsed ? '«' : '»'}</span>
                    </button>
                    {!rightCollapsed && (
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            <div className="p-3 pt-4">
                                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                                    Simulator payload
                                </p>
                                <p className="mb-3 font-mono text-xs text-zinc-500">
                                    Next <code className="text-zinc-800 dark:text-zinc-200">frameSequence</code>:{' '}
                                    <strong className="text-zinc-900 dark:text-zinc-100">{nextFrameSequence}</strong>
                                </p>

                                <div className="space-y-3 text-xs">
                                    <label className="flex items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={isSport}
                                            onChange={(e) => setIsSport(e.target.checked)}
                                        />
                                        isSport
                                    </label>
                                    <label className="flex flex-col gap-1">
                                        <span className="text-zinc-500">nonSportFrameCount</span>
                                        <input
                                            type="number"
                                            value={nonSportFrameCount}
                                            onChange={(e) => setNonSportFrameCount(Number(e.target.value) || 0)}
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                                        />
                                    </label>
                                    <label className="flex flex-col gap-1">
                                        <span className="text-zinc-500">imageRoute</span>
                                        <select
                                            value={imageRoute}
                                            onChange={(e) => setImageRoute(e.target.value as FrameImageRoute)}
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                                        >
                                            {DEV_KIOSK_IMAGE_ROUTES.map((route) => (
                                                <option key={route} value={route}>
                                                    {route}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="flex items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={isCommercial}
                                            onChange={(e) => setIsCommercial(e.target.checked)}
                                        />
                                        isCommercial
                                    </label>
                                    <label className="flex flex-col gap-1">
                                        <span className="text-zinc-500">currentSport (empty → null)</span>
                                        <input
                                            value={currentSport}
                                            onChange={(e) => setCurrentSport(e.target.value)}
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                                        />
                                    </label>
                                    <label className="flex flex-col gap-1">
                                        <span className="text-zinc-500">
                                            currentEventParticipants (comma-separated, empty → null)
                                        </span>
                                        <textarea
                                            value={participantsText}
                                            onChange={(e) => setParticipantsText(e.target.value)}
                                            rows={3}
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                                        />
                                    </label>
                                </div>

                                <button
                                    type="button"
                                    disabled={!iframeReady}
                                    onClick={sendToIframe}
                                    className="mt-4 w-full rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    Send to iframe
                                </button>

                                <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                                        Custom Props
                                    </p>
                                    <p className="mb-3 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                                        Appended to the iframe URL as query params (same as App Shell). Read them with{' '}
                                        <code className="font-mono text-[10px]">useWatchlyProps()</code>.
                                    </p>
                                    {customProps.length > 0 && (
                                        <ul className="mb-3 space-y-1">
                                            {customProps.map((prop, index) => (
                                                <li
                                                    key={`${prop.key}:${index}`}
                                                    className="flex items-center gap-2 rounded border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                                                >
                                                    <span className="min-w-0 flex-1 truncate">
                                                        {prop.key}={prop.value}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setIframeReady(false);
                                                            setCustomProps((rows) =>
                                                                rows.filter((_, i) => i !== index),
                                                            );
                                                        }}
                                                        className="shrink-0 text-zinc-500 hover:text-red-600"
                                                    >
                                                        Remove
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    <div className="flex flex-col gap-2">
                                        <input
                                            value={draftPropKey}
                                            onChange={(e) => setDraftPropKey(e.target.value)}
                                            placeholder="key"
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                                        />
                                        <input
                                            value={draftPropValue}
                                            onChange={(e) => setDraftPropValue(e.target.value)}
                                            placeholder="value"
                                            className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                                        />
                                        <button
                                            type="button"
                                            disabled={draftPropKey.trim() === ''}
                                            onClick={() => {
                                                const key = draftPropKey.trim();
                                                if (key === '' || key === DEV_KIOSK_IFRAME_QUERY_KEY) return;
                                                setIframeReady(false);
                                                setCustomProps((rows) => {
                                                    const existing = rows.findIndex((r) => r.key === key);
                                                    if (existing >= 0) {
                                                        const next = [...rows];
                                                        next[existing] = { key, value: draftPropValue };
                                                        return next;
                                                    }
                                                    return [...rows, { key, value: draftPropValue }];
                                                });
                                                setDraftPropKey('');
                                                setDraftPropValue('');
                                            }}
                                            className="rounded bg-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                                        >
                                            Add prop
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div
                                role="presentation"
                                className="mx-3 h-px bg-gradient-to-r from-transparent via-zinc-200 to-transparent dark:via-zinc-700"
                            />
                            <div className="p-3 pb-1">
                                <DevKioskSchemaReference />
                            </div>
                        </div>
                    )}
                </aside>
            </div>
        </div>
    );
}
