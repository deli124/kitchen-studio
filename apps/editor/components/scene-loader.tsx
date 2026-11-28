'use client'

// Node registry bootstrap is loaded once at the root via
// `<ClientBootstrap>` in `app/(studio)/layout.tsx` — no per-page side-effect
// import here.
import type { SceneGraphLike } from '@kitchen/quote'
import { type AssetInput, type MessageDescriptor, usePascalI18n, useScene } from '@pascal-app/core'
import {
  applySceneGraphToEditor,
  CATALOG_ITEMS,
  Editor,
  ItemsPanel,
  type SceneGraph,
  type SidebarTab,
  type SnapshotCameraData,
  setSelectionToolbar,
  showSidebarPanel,
  useEditor,
  useInspectorExpanded,
  useSidebarStore,
  useSimpleMode,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import {
  DoorOpen,
  Hammer,
  Layers,
  type LucideIcon,
  Package,
  Palette,
  ReceiptText,
  Refrigerator,
  Settings,
  Zap,
} from 'lucide-react'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { countGraphNodes, isEmptyGraphOverwrite } from '@/lib/empty-graph-guard'
import { gpuLost, subscribeGpuLost } from '@/lib/gpu-watch'
import { useLocalArtifactStore } from '@/lib/local-artifact-store'
import {
  isPendingSceneGraphEcho,
  type PersistedSceneGraph,
  sceneGraphSignature,
} from '@/lib/scene-signature'
import { downloadSnapshot } from '@/lib/snapshot-download'
import { useThumbnailAutosave } from '@/lib/use-thumbnail-autosave'
import { BuildTab } from './build-tab'
import { EditorNavbar } from './editor-navbar'
import { CabinetCard, CabinetRunCard, CabinetsPanel, kindLabel } from './kitchen/cabinet-panel'
import { EditorLoading, setEditorLoading } from './kitchen/editor-loading'
import { HousePanel } from './kitchen/house-panel'
import { interiorView, overviewPose } from './kitchen/interior-camera'
import { PickedItems, PickStar, type PickView, PickViews, usePicks } from './kitchen/item-picks'
import { ReplacePanel, useReplaceSession } from './kitchen/item-replace'
import { ItemToolbar, replaceKey } from './kitchen/item-toolbar'
import { useT } from './kitchen/lang'
import { LiveQuoteProvider } from './kitchen/live-quote'
import { MepPanel } from './kitchen/mep'
import { MepPlan2D, MepPlan3D } from './kitchen/mep-layers'
import {
  installPlacementGuide,
  PlacementGuide2D,
  PlacementGuide3D,
  ScreenProbe,
} from './kitchen/placement-guide'
import { QuotePanel } from './kitchen/quote-panel'
import { KitchenCommands } from './kitchen-browser'
import { useSupplierCatalog } from './market/supplier-catalog'
import { SupplierSurfaces } from './market/supplier-surfaces'
import { PaintPanel } from './paint-panel'
import { EditorViewerToolbarLeft, EditorViewerToolbarRight } from './viewer-toolbar'

export interface SceneMeta {
  id: string
  name: string
  projectId: string | null
  thumbnailUrl: string | null
  version: number
  createdAt: string
  updatedAt: string
  ownerId: string | null
  sizeBytes: number
  nodeCount: number
}

// The open-source editor only ships the built-in catalog (no uploaded items),
// so the item source chips and tag filters add nothing — drop them and keep
// the panel to plain categories.
function EditorItemsPanel() {
  const supplied = useSupplierCatalog()
  // What suppliers sell stands in the same list as the built-in furniture, named after who sells it.
  const items = useMemo(
    () =>
      supplied.length === 0
        ? undefined
        : [
            ...CATALOG_ITEMS,
            ...supplied
              .filter((product) => product.modelUrl && product.shape === 'object')
              .map(
                (product): AssetInput => ({
                  id: `market-${product.id}`,
                  category:
                    product.category === 'sanitary'
                      ? 'bathroom'
                      : product.category === 'hardware' || product.category === 'worktop'
                        ? 'kitchen'
                        : 'furniture',
                  name: product.own ? product.name : `${product.name} · ${product.supplier.name}`,
                  thumbnail: product.photoUrl ?? '/icons/couch.webp',
                  src: product.modelUrl!,
                  dimensions: [product.width / 1000, product.height / 1000, product.depth / 1000],
                  tags: [product.own ? 'mine' : 'supplier'],
                }),
              ),
          ],
    [supplied],
  )
  const { lang, t } = useT()
  const replacing = useReplaceSession()
  // The person's favourites and what they put in a room last, beside the whole library.
  const [view, setView] = useState<PickView>('all')
  usePicks()
  // Replacing a piece: the list becomes things of its kind.
  if (replacing) return <ReplacePanel catalog={items ?? CATALOG_ITEMS} lang={lang} t={t} />
  return (
    <div className="flex h-full flex-col">
      <p className="shrink-0 px-3 pt-2 text-muted-foreground text-xs">{t('i_notPriced')}</p>
      <div className="shrink-0 px-2 pt-2">
        <PickViews onView={setView} t={t} view={view} />
      </div>
      <div className="min-h-0 flex-1">
        {view === 'all' ? (
          <ItemsPanel
            items={items}
            showSourceFilter={false}
            showTagFilters={false}
            tileAccessory={(item) => <PickStar id={item.id} t={t} />}
          />
        ) : (
          <PickedItems catalog={items ?? CATALOG_ITEMS} lang={lang} t={t} view={view} />
        )}
      </div>
    </div>
  )
}

const SIDEBAR_TABS: (Omit<SidebarTab, 'label'> & {
  label: MessageDescriptor
  component: React.ComponentType
})[] = [
  {
    id: 'site',
    label: /* i18n */ { id: 'app.sceneLoader.scene', message: 'Scene' },
    component: () => null, // Built-in SitePanel handles this
    mobileDefaultSnap: 0.5,
    mobileIcon: <Layers className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/scene.webp"
        width={32}
      />
    ),
  },
  {
    id: 'build',
    label: /* i18n */ { id: 'app.sceneLoader.build', message: 'Build' },
    component: BuildTab,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Hammer className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/build.webp"
        width={32}
      />
    ),
  },
  {
    id: 'paint',
    label: /* i18n */ { id: 'app.sceneLoader.paint', message: 'Paint' },
    component: PaintPanel,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Palette className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/paint.webp"
        width={32}
      />
    ),
  },
  {
    id: 'items',
    label: /* i18n */ { id: 'app.sceneLoader.items', message: 'Items' },
    component: EditorItemsPanel,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Package className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/couch.webp"
        width={32}
      />
    ),
  },
  {
    id: 'settings',
    label: /* i18n */ { id: 'app.sceneLoader.settings', message: 'Settings' },
    component: () => null,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Settings className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/settings.webp"
        width={32}
      />
    ),
  },
]

const SIMPLE_PANELS = { cabinet: CabinetRunCard, 'cabinet-module': CabinetCard }

interface SceneLoaderProps {
  initialScene: SceneGraph
  meta: SceneMeta
}

interface LiveSceneEvent {
  eventId: number
  sceneId: string
  version: number
  kind: string
  createdAt: string
  graph: PersistedSceneGraph
}

/**
 * `?disable=postFx` is read at post-processing module load, so it only takes
 * effect on a full page load. Reading it here as well lets the flag survive a
 * client-side navigation, since `disablePostFx` is a live prop.
 */
function isLightPreviewQuery(searchParams: URLSearchParams): boolean {
  const disable = searchParams.get('disable') ?? ''
  return disable.split(',').some((p) => p.trim() === 'postFx')
}

export function SceneLoader(props: SceneLoaderProps) {
  // The editor follows its host's `.dark` class, and this app keeps the editor
  // dark: the page root carries it from the first paint, and <body> for the
  // menus and dialogs the editor portals there.
  useEffect(() => {
    document.body.classList.add('dark')
    return () => document.body.classList.remove('dark')
  }, [])
  // Before the editor mounts, so its first frame already has the right tools.
  useState(() => {
    if (typeof window === 'undefined') return
    let all = false
    try {
      all = localStorage.getItem('ks-all-tools') === '1'
      if (localStorage.getItem('pascal-editor:inspector-expanded') === null)
        useInspectorExpanded.getState().setExpanded(true)
    } catch {}
    useSimpleMode.setState({ simple: !all })
  })
  useEffect(() => {
    // On a tablet the menu and the panel together would leave little of the kitchen. The panel's
    // own button brings the menu back, and what the person chooses is remembered.
    const chosen = localStorage.getItem('sidebar-preferences')?.includes('"isMenuHidden"')
    if (!chosen && window.innerWidth < 1100) useSidebarStore.getState().setIsMenuHidden(true)
  }, [])
  return <SceneEditor {...props} />
}

function SceneEditor({ initialScene, meta: initialMeta }: SceneLoaderProps) {
  // Floors and walls laid with a supplier's tile need that tile known whenever a project is open.
  const surfaces = useSupplierCatalog()
  const simple = useSimpleMode((s) => s.simple)
  const i18n = usePascalI18n()
  const { t } = useT()
  const catalogVersion = i18n.getVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: labels re-translate on a locale switch or a late registerMessages
  const sidebarTabs = useMemo(() => {
    const own = (id: string, label: string, component: React.ComponentType, Icon: LucideIcon) => ({
      id,
      label,
      component,
      mobileDefaultSnap: 0.5,
      mobileIcon: <Icon className="h-5 w-5" />,
      icon: <Icon className="h-7 w-7 text-amber-400" />,
    })
    const quote = own('quote', t('quote'), QuotePanel, ReceiptText)
    const cabinets = own('cabinets', t('c_cabinets'), CabinetsPanel, Refrigerator)
    const mep = own('mep', t('mep_tab'), MepPanel, Zap)
    // Tracing a plan, importing a drawing and the automatic design are in both modes: a project
    // opened with `?panel=house` would otherwise fall back to the cabinets without a word.
    const house = own('house', t('h_house'), HousePanel, DoorOpen)
    const tabs = SIDEBAR_TABS.map((tab) => ({ ...tab, label: i18n._(tab.label) }))
    if (!simple) return [cabinets, house, ...tabs.slice(0, -1), mep, quote, ...tabs.slice(-1)]
    return [cabinets, ...tabs.filter((tab) => tab.id === 'items'), house, mep, quote]
  }, [i18n, catalogVersion, t, simple])
  // biome-ignore lint/correctness/useExhaustiveDependencies: named again when the language's words arrive
  useEffect(() => {
    useSimpleMode.setState({
      nodeName: (node) =>
        node.type === 'cabinet'
          ? t('c_row')
          : node.type === 'cabinet-module'
            ? kindLabel(useScene.getState().nodes, node, t, i18n)
            : null,
    })
    return () => useSimpleMode.setState({ nodeName: null })
  }, [i18n, catalogVersion, t])
  // Furniture: wall rules while it is carried, our bar over it once it is down, Q to replace.
  useEffect(() => {
    const removeGuide = installPlacementGuide()
    const removeToolbar = setSelectionToolbar((node) =>
      node.type === 'item' ? <ItemToolbar node={node} t={t} /> : null,
    )
    window.addEventListener('keydown', replaceKey)
    return () => {
      removeGuide()
      removeToolbar()
      window.removeEventListener('keydown', replaceKey)
    }
  }, [t])
  // A tab that the other mode does not have would leave the panel empty.
  useEffect(() => {
    const { activeSidebarPanel, setActiveSidebarPanel } = useEditor.getState()
    if (!sidebarTabs.some((tab) => tab.id === activeSidebarPanel)) setActiveSidebarPanel('cabinets')
  }, [sidebarTabs])
  // First visit on this computer: open on the price, with the near walls cut away.
  useEffect(() => {
    try {
      if (localStorage.getItem('ks-first-view')) return
      localStorage.setItem('ks-first-view', '1')
    } catch {
      return
    }
    useViewer.getState().setWallMode('cutaway')
    useEditor.getState().setActiveSidebarPanel('cabinets')
  }, [])
  // A rename must reach the autosave body, which sends `meta.name`.
  const [renamedTo, setRenamedTo] = useState<string | null>(null)
  const meta = useMemo(
    () => (renamedTo === null ? initialMeta : { ...initialMeta, name: renamedTo }),
    [initialMeta, renamedTo],
  )
  useLocalArtifactStore()
  useThumbnailAutosave({ sceneId: meta.id, enabled: true })
  const router = useRouter()
  const searchParams = useSearchParams()
  const versionRef = useRef(meta.version)
  // Node count of the graph the server is known to hold. Guards against the
  // autosave wipe class: a save fired from a not-yet-hydrated (empty) editor
  // store must never overwrite a populated server copy.
  const serverNodeCountRef = useRef(meta.nodeCount)
  const lastRemoteGraphJsonRef = useRef<string | null>(null)
  const pendingGraphSignaturesRef = useRef(new Set<string>())
  const suppressRemoteSaveUntilRef = useRef(0)
  const [conflict, setConflict] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const lightPreview = isLightPreviewQuery(searchParams)
  // A project made for one purpose (tracing a floor plan) opens on the panel for it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the project opens
  useEffect(() => {
    const panel = searchParams.get('panel')
    if (panel && sidebarTabs.some((tab) => tab.id === panel)) showSidebarPanel(panel)
  }, [])

  // The editor opens on the site's saved view; a project without one opens on its rooms instead of
  // the whole building site.
  const handleLoad = useCallback(async () => {
    const nodes = initialScene.nodes as unknown as SceneGraphLike['nodes']
    const site = Object.values(nodes).find((node) => node.type === 'site')
    const view = site && !site.camera ? interiorView({ nodes }) : null
    if (!site || !view) return initialScene
    const { pose } = overviewPose(view)
    return {
      ...initialScene,
      nodes: {
        ...initialScene.nodes,
        [site.id]: { ...site, camera: { mode: 'perspective', ...pose } },
      },
    } as typeof initialScene
  }, [initialScene])

  const handleRename = useCallback(
    async (name: string) => {
      try {
        const response = await fetch(`/api/scenes/${meta.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': String(versionRef.current),
          },
          body: JSON.stringify({ name }),
        })
        if (response.status === 409) {
          setConflict(true)
          return
        }
        if (!response.ok) {
          setSaveError(`Rename failed (${response.status})`)
          return
        }
        const next = (await response.json()) as SceneMeta
        versionRef.current = next.version
        setRenamedTo(next.name)
        setSaveError(null)
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Rename failed')
      }
    },
    [meta.id],
  )

  const handleSave = useCallback(
    async (graph: SceneGraph, options?: { keepalive?: boolean }) => {
      const graphJson = sceneGraphSignature(graph)
      const isRecentRemoteApply = Date.now() < suppressRemoteSaveUntilRef.current
      if (lastRemoteGraphJsonRef.current === graphJson) {
        lastRemoteGraphJsonRef.current = null
        suppressRemoteSaveUntilRef.current = 0
        return
      }
      if (isRecentRemoteApply) return

      // Wipe guard: never PUT an empty graph over a populated server copy.
      // An empty serialization here means the editor store was not hydrated
      // (load in flight or failed), not that the user deleted everything.
      const outgoingNodeCount = countGraphNodes(graph)
      if (isEmptyGraphOverwrite(outgoingNodeCount, serverNodeCountRef.current)) {
        console.error(
          `[scene-loader] Blocked autosave: refusing to overwrite scene ${meta.id} ` +
            `(${serverNodeCountRef.current} nodes on the server) with an empty graph.`,
        )
        setSaveError('Autosave blocked: the editor tried to save an empty scene')
        return
      }

      pendingGraphSignaturesRef.current.add(graphJson)
      try {
        const response = await fetch(`/api/scenes/${meta.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': String(versionRef.current),
          },
          body: JSON.stringify({ name: meta.name, graph }),
          // `keepalive` lets the request outlive a page unload (the autosave
          // flush on refresh/close). Browsers cap keepalive bodies at 64KB, so
          // only the unload flush opts in — normal debounced saves omit it and
          // can carry arbitrarily large scenes.
          keepalive: options?.keepalive,
        })

        if (response.status === 409) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null
          if (body?.error === 'empty_graph_rejected') {
            // Server-side wipe guard (defense in depth behind the client-side
            // check above) — not a concurrent-session conflict.
            console.error(
              `[scene-loader] Server rejected an empty-graph save for scene ${meta.id}.`,
            )
            setSaveError('Autosave blocked: the editor tried to save an empty scene')
            return
          }
          setConflict(true)
          return
        }

        if (!response.ok) {
          // A shop whose trial has ended may look but not change: say so, not just "failed".
          const body = (await response.json().catch(() => null)) as { error?: string } | null
          setSaveError(
            body?.error === 'trial_ended'
              ? t('b_trialSaveBlocked')
              : `Save failed (${response.status})`,
          )
          return
        }

        const next = (await response.json()) as SceneMeta
        if (next.version >= versionRef.current) {
          versionRef.current = next.version
          serverNodeCountRef.current = next.nodeCount
        }
        setSaveError(null)
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Save failed')
      } finally {
        pendingGraphSignaturesRef.current.delete(graphJson)
      }
    },
    [meta.id, meta.name, t],
  )

  useEffect(() => {
    const source = new EventSource(`/api/scenes/${meta.id}/events`)

    source.addEventListener('scene', (event) => {
      let payload: LiveSceneEvent
      try {
        payload = JSON.parse((event as MessageEvent<string>).data) as LiveSceneEvent
      } catch {
        return
      }
      if (payload.sceneId !== meta.id) return
      if (payload.version <= versionRef.current) return

      versionRef.current = payload.version
      serverNodeCountRef.current = countGraphNodes(payload.graph)
      const signature = sceneGraphSignature(payload.graph)
      // SSE can deliver our save before its HTTP response. Reapplying that
      // graph would reset tools and selection while the user keeps editing.
      if (isPendingSceneGraphEcho(payload.graph, pendingGraphSignaturesRef.current)) return
      lastRemoteGraphJsonRef.current = signature
      suppressRemoteSaveUntilRef.current = Date.now() + 2500
      applySceneGraphToEditor(payload.graph)
      setConflict(false)
      setSaveError(null)
    })

    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) {
        setSaveError('Live scene connection closed')
      }
    })

    return () => source.close()
  }, [meta.id])

  const handleThumb = useCallback(
    async (blob: Blob, cameraData: SnapshotCameraData) => {
      if (cameraData.captureMode) {
        await downloadSnapshot(meta.projectId ?? 'default', meta.name, blob, cameraData)
        return
      }
      if (cameraData.requestId) return
      await fetch(`/api/scenes/${meta.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/webp' },
        body: blob,
      }).catch(() => {})
    },
    [meta.id, meta.name, meta.projectId],
  )

  return (
    <div className="dark relative h-screen w-screen">
      {conflict && (
        <div className="dark pointer-events-auto absolute top-14 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-border bg-background p-4 text-foreground shadow-xl">
          <h2 className="font-semibold text-sm">
            {i18n._({
              id: 'app.sceneLoader.anotherSessionSavedFirstRefresh',
              message: 'Another session saved first — refresh?',
            })}
          </h2>
          <p className="mt-1 text-muted-foreground text-xs">
            {i18n._({
              id: 'app.sceneLoader.yourChangesHavenTBeenSaved',
              message: "Your changes haven't been saved. Reload to pick up the latest version.",
            })}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:bg-primary/90"
              onClick={() => router.refresh()}
              type="button"
            >
              {i18n._({ id: 'app.sceneLoader.reload', message: 'Reload' })}
            </button>
            <button
              className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
              onClick={() => setConflict(false)}
              type="button"
            >
              {i18n._({ id: 'app.sceneLoader.dismiss', message: 'Dismiss' })}
            </button>
          </div>
        </div>
      )}
      {saveError && !conflict && (
        <div className="dark pointer-events-auto absolute top-14 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-destructive/50 bg-background px-4 py-2 text-center shadow-xl">
          <p className="font-medium text-destructive text-xs">{saveError}</p>
        </div>
      )}
      <GpuLostNotice />
      <KitchenCommands />
      <LiveQuoteProvider projectId={meta.id}>
        <SupplierSurfaces products={surfaces} />
        <Editor
          disablePostFx={lightPreview}
          floorplanSceneSlot={
            <>
              <MepPlan2D />
              <PlacementGuide2D t={t} />
            </>
          }
          layoutVersion="v2"
          loadingSlot={<EditorLoading t={t} />}
          onLoaderChange={setEditorLoading}
          nodePanels={simple ? SIMPLE_PANELS : undefined}
          navbarSlot={<EditorNavbar name={meta.name} onRename={handleRename} sceneId={meta.id} />}
          onLoad={handleLoad}
          onSave={handleSave}
          onThumbnailCapture={handleThumb}
          projectId={meta.projectId ?? 'default'}
          projectName={meta.name}
          sidebarTabs={sidebarTabs}
          viewerSceneSlot={
            <>
              <PlacementGuide3D t={t} />
              <MepPlan3D />
              <ScreenProbe />
            </>
          }
          viewerToolbarLeft={<EditorViewerToolbarLeft />}
          viewerToolbarRight={<EditorViewerToolbarRight />}
        />
      </LiveQuoteProvider>
    </div>
  )
}

const notLost = () => false

/** The 3D view has stopped with the graphics card: said, with the one thing that helps. */
function GpuLostNotice() {
  const { t } = useT()
  const lost = useSyncExternalStore(subscribeGpuLost, gpuLost, notLost)
  if (!lost) return null
  return (
    <div
      // Low on the view: the top holds the 2D/3D switch the person may want to read past it.
      className="dark pointer-events-auto absolute bottom-28 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 items-center gap-3 rounded-lg border border-destructive/50 bg-background px-4 py-3 shadow-xl"
      data-testid="gpu-lost"
      role="alert"
    >
      <p className="flex-1 text-sm">{t('gpuLost')}</p>
      <button
        className="shrink-0 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:bg-primary/90"
        onClick={() => window.location.reload()}
        type="button"
      >
        {t('gpuReload')}
      </button>
    </div>
  )
}
