import { Plus, Search } from 'lucide-react'
import type { AppContext } from '../App'
import AccountMenu from './AccountMenu'

export default function TopBar({
  ctx,
  query,
  setQuery,
}: {
  ctx: AppContext
  query: string
  setQuery: (value: string) => void
}) {
  const { route, navigate } = ctx

  const placeholder =
    route.name === 'luanti'
      ? 'Search Luanti servers…'
      : route.name === 'modrinth'
        ? 'Search Modrinth…'
        : route.name === 'versions'
          ? 'Search Minecraft versions…'
          : route.name === 'modpacks'
            ? 'Search modpacks…'
            : 'Search versions, mods, modpacks…'

  return (
    <header className="topbar">
      <div className="search">
        <Search size={15} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
        />
      </div>
      <div className="spacer" />
      {route.name !== 'luanti' && (
        <button
          className="btn primary"
          onClick={() => {
            if (route.name === 'modrinth' || route.name === 'modpacks') navigate({ name: 'modrinth', kind: 'mod' })
            else ctx.openCreate()
          }}
        >
          <Plus size={15} />
          New Version
        </button>
      )}
      {route.name !== 'luanti' && <AccountMenu ctx={ctx} />}
    </header>
  )
}
