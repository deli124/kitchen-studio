import type { SceneOperations } from '@pascal-app/mcp/operations'
import type { SceneStore } from '@pascal-app/mcp/storage'
import { accountsEnabled, shopDataDir } from './accounts'
import { currentDataDir } from './shop-context'

/**
 * Per-process singleton. The factory is async because backend modules are
 * dynamically imported — we cache the in-flight promise so concurrent calls
 * during a cold start share a single instantiation.
 */
let cachedStore: Promise<SceneStore> | null = null
let cachedOperations: Promise<SceneOperations> | null = null

/** With accounts on there is one store per shop, found from the caller's own session. */
const shopOperations = new Map<string, Promise<SceneOperations>>()

async function openStore(env: NodeJS.ProcessEnv): Promise<SceneStore> {
  const mod = (await import('@pascal-app/mcp/storage')) as {
    createSceneStore: (env?: NodeJS.ProcessEnv) => Promise<SceneStore>
  }
  return mod.createSceneStore(env)
}

async function operationsForShop(): Promise<SceneOperations> {
  return operationsAt(await currentDataDir())
}

/**
 * The scenes of one named shop, whoever is asking. Only for a page that has already decided the
 * caller may read one of them (a crew reading the drawings of a job it agreed on).
 */
export function sceneOperationsOfShop(shopId: string): Promise<SceneOperations> {
  return operationsAt(shopDataDir(shopId))
}

async function operationsAt(dir: string): Promise<SceneOperations> {
  let operations = shopOperations.get(dir)
  if (!operations) {
    operations = (async () => {
      const mod = (await import('@pascal-app/mcp/operations')) as {
        createSceneOperations: (options: { store: SceneStore }) => SceneOperations
      }
      const { PASCAL_DB_PATH: _shared, ...env } = process.env
      return mod.createSceneOperations({
        store: await openStore({ ...env, PASCAL_DATA_DIR: dir } as NodeJS.ProcessEnv),
      })
    })()
    shopOperations.set(dir, operations)
    // A store that failed to open must be tried again, not remembered.
    operations.catch(() => shopOperations.delete(dir))
  }
  return operations
}

export function getSceneStore(): Promise<SceneStore> {
  if (accountsEnabled()) throw new Error('Use getSceneOperations with accounts on')
  if (!cachedStore) cachedStore = openStore(process.env)
  return cachedStore
}

export function getSceneOperations(): Promise<SceneOperations> {
  if (accountsEnabled()) return operationsForShop()
  if (!cachedOperations) {
    cachedOperations = (async () => {
      const store = await getSceneStore()
      const mod = (await import('@pascal-app/mcp/operations')) as {
        createSceneOperations: (options: { store: SceneStore }) => SceneOperations
      }
      return mod.createSceneOperations({ store })
    })()
  }
  return cachedOperations
}

/**
 * Test-only helper to reset the cached singleton. Not exported for production
 * callers.
 */
export function __resetSceneStoreForTests(): void {
  cachedStore = null
  cachedOperations = null
}

/**
 * Test-only injection: other test files in the same bun process may have
 * mock.module'd the '@pascal-app/mcp/*' subpaths (the mocks stick for
 * later dynamic imports on some platforms), so route tests inject REAL
 * instances built from relative source imports instead.
 */
export function __setSceneStoreForTests(store: SceneStore, operations: SceneOperations): void {
  cachedStore = Promise.resolve(store)
  cachedOperations = Promise.resolve(operations)
}
