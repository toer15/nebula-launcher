import {
  Blocks,
  Boxes,
  Compass,
  Download,
  Flame,
  Gamepad2,
  Home,
  Layers,
  Puzzle,
  Settings,
  Shirt,
  Users,
} from 'lucide-react'
import type { AppContext } from '../App'
import MinecraftAvatar from './MinecraftAvatar'

export default function Sidebar({ ctx }: { ctx: AppContext }) {
  const { route, navigate, instances, accounts, activeAccount, accountProfile, downloads } = ctx
  const active = route.name
  const installed = instances.filter((i) => i.installed).length
  const activeDownloads = downloads.filter((d) => d.status === 'active').length

  const groups: {
    label: string
    items: { key: string; label: string; icon: typeof Home; onClick: () => void; count?: number }[]
  }[  ] = [
    {
      label: 'Free play',
      items: [
        {
          key: 'luanti',
          label: 'Luanti',
          icon: Gamepad2,
          onClick: () => navigate({ name: 'luanti' }),
        },
      ],
    },
    {
      label: 'Library',
      items: [
        { key: 'home', label: 'Home', icon: Home, onClick: () => navigate({ name: 'home' }) },
        { key: 'versions', label: 'Versions', icon: Layers, onClick: () => navigate({ name: 'versions' }), count: installed },
        { key: 'mods', label: 'Mods', icon: Puzzle, onClick: () => navigate({ name: 'mods' }) },
        { key: 'downloads', label: 'Downloads', icon: Download, onClick: () => navigate({ name: 'downloads' }), count: activeDownloads },
      ],
    },
    {
      label: 'Discover',
      items: [
        { key: 'modrinth', label: 'Modrinth', icon: Compass, onClick: () => navigate({ name: 'modrinth', kind: 'mod' }) },
        { key: 'curseforge', label: 'CurseForge', icon: Flame, onClick: () => navigate({ name: 'curseforge', kind: 'mod' }) },
        { key: 'skins', label: 'Skins', icon: Shirt, onClick: () => navigate({ name: 'skins' }) },
        { key: 'modpacks', label: 'Modpacks', icon: Boxes, onClick: () => navigate({ name: 'modpacks' }) },
      ],
    },
  ]

  const isActive = (key: string) =>
    active === key ||
    (key === 'versions' && (active === 'version' || active === 'instance')) ||
    (key === 'modrinth' && (active === 'modrinth' || active === 'project')) ||
    (key === 'curseforge' && (active === 'curseforge' || active === 'curseforgeProject'))

  return (
    <aside className="sidebar">
      <div className="logo">
        <div className="logo-mark">
          <Blocks size={20} strokeWidth={2.2} />
        </div>
        <div className="logo-text">
          <b>Nebula</b>
          <span>Launcher</span>
        </div>
      </div>

      <div className="sidebar-scroll">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.key}
                  className={`nav-item${isActive(item.key) ? ' active' : ''}`}
                  onClick={item.onClick}
                >
                  <span className="nav-icon">
                    <Icon size={17} strokeWidth={2} />
                  </span>
                  {item.label}
                  {Boolean(item.count) && <span className="count">{item.count}</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <button
          className={`nav-item${active === 'accounts' ? ' active' : ''}`}
          onClick={() => navigate({ name: 'accounts' })}
        >
          <span className="nav-icon">
            <Users size={17} strokeWidth={2} />
          </span>
          Accounts
          {accounts.length > 1 && <span className="count">{accounts.length}</span>}
        </button>
        <button className={`nav-item${active === 'settings' ? ' active' : ''}`} onClick={() => navigate({ name: 'settings' })}>
          <span className="nav-icon">
            <Settings size={17} strokeWidth={2} />
          </span>
          Settings
        </button>
        <button className="account" onClick={() => navigate({ name: 'accounts' })}>
          <div className="avatar">
            <MinecraftAvatar
              dataUrl={accountProfile?.skinDataUrl}
              url={activeAccount?.skinUrl ?? accountProfile?.skinUrl}
              size={30}
              rounded={9}
            />
          </div>
          <div className="who">
            <b>{activeAccount?.username ?? 'Player'}</b>
            <span>{activeAccount?.type === 'microsoft' ? 'Java account' : 'Offline account'}</span>
          </div>
        </button>
      </div>
    </aside>
  )
}
