import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react'
import type { AppContext } from '../App'
import type { Account, DeviceCodePayload } from '../types'
import Modal from './Modal'

type Step = 'choose' | 'offline' | 'microsoft' | 'device' | 'success'

/**
 * First-run account chooser. Also used by "Add Another Account" so signing in
 * never starts from a settings page.
 */
export default function AccountSetupModal({ ctx, onClose }: { ctx: AppContext; onClose: () => void }) {
  const [step, setStep] = useState<Step>('choose')
  const [offlineName, setOfflineName] = useState('')
  const [clientId, setClientId] = useState(ctx.settings.microsoftClientId)
  const [device, setDevice] = useState<DeviceCodePayload | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [copied, setCopied] = useState(false)
  const attempt = useRef(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      attempt.current += 1
    }
  }, [])

  useEffect(() => {
    setClientId(ctx.settings.microsoftClientId)
  }, [ctx.settings.microsoftClientId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const finish = async (next: Account) => {
    await Promise.all([ctx.refreshAccounts(), ctx.refreshSettings(), ctx.refreshInfo()])
    await ctx.refreshProfile(true)
    if (!alive.current) return
    setAccount(next)
    setStep('success')
  }

  const createOffline = async () => {
    const name = offlineName.trim()
    if (!name) {
      setError('Choose a username first.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const next = await window.nebula.accounts.offline(name)
      await finish(next)
      ctx.notify(`Playing as ${next.username}`, 'success')
    } catch (err: any) {
      setError(err?.message ?? 'Could not create that profile.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const waitForApproval = async (id: string, code: DeviceCodePayload, run: number) => {
    setBusy(true)
    setError(null)
    try {
      const next = await window.nebula.accounts.microsoftComplete(id, code)
      if (!alive.current || attempt.current !== run) return
      await finish(next)
      ctx.notify(`Signed in as ${next.username}`, 'success')
    } catch (err: any) {
      if (alive.current && attempt.current === run) {
        setError(err?.message ?? 'Microsoft sign-in failed. Try again.')
      }
    } finally {
      if (alive.current && attempt.current === run) setBusy(false)
    }
  }

  const startMicrosoft = async () => {
    const id = clientId.trim()
    if (!id) {
      setError('Paste your Microsoft app client ID to continue.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await window.nebula.settings.set({ microsoftClientId: id })
      await ctx.refreshSettings()
      const code = await window.nebula.accounts.microsoftStart(id)
      if (!alive.current) return
      setDevice(code)
      setStep('device')
      setBusy(false)
      window.nebula.shell.openExternal(code.verification_uri).catch(() => {})
      const run = ++attempt.current
      void waitForApproval(id, code, run)
    } catch (err: any) {
      if (alive.current) {
        setError(err?.message ?? 'Microsoft sign-in could not start.')
        setBusy(false)
      }
    }
  }

  const cancelMicrosoft = () => {
    attempt.current += 1
    setDevice(null)
    setError(null)
    setBusy(false)
    setStep('microsoft')
  }

  const copyCode = async () => {
    if (!device) return
    try {
      await navigator.clipboard.writeText(device.user_code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Could not copy the code — type it into the Microsoft page.')
    }
  }

  const titles: Record<Step, { title: string; subtitle: string }> = {
    choose: {
      title: 'Welcome to Nebula',
      subtitle: 'Choose how you want to play. You can add or switch accounts later from the top-right menu.',
    },
    offline: {
      title: 'Create a free profile',
      subtitle: 'An offline profile is stored on this PC and works for single-player and LAN worlds.',
    },
    microsoft: {
      title: 'Sign in with Microsoft',
      subtitle: 'Play on online servers, keep your real Minecraft profile and wear your own skin.',
    },
    device: {
      title: 'Approve your sign-in',
      subtitle: 'Microsoft is waiting for you to enter the code below. This window will continue automatically.',
    },
    success: {
      title: "You're all set",
      subtitle: 'Your profile is ready and selected for launching Minecraft.',
    },
  }

  return (
    <Modal title={titles[step].title} subtitle={titles[step].subtitle} onClose={onClose} width={620}>
      <div className="auth-body">
        {step === 'choose' && (
          <>
            <div className="auth-choice-grid">
              <button
                className="auth-choice free"
                onClick={() => {
                  setError(null)
                  setStep('offline')
                }}
              >
                <span className="auth-choice-icon">
                  <UserRound size={21} />
                </span>
                <b>Play for free</b>
                <span>Offline profile for single-player and LAN. No account or password needed.</span>
                <span className="badge">Instant</span>
              </button>

              <button
                className="auth-choice microsoft"
                onClick={() => {
                  setError(null)
                  setStep('microsoft')
                }}
              >
                <span className="auth-choice-icon">
                  <ShieldCheck size={21} />
                </span>
                <b>Sign in with Microsoft</b>
                <span>Play on servers, use your real skin and sync your Minecraft ownership.</span>
                <span className="badge microsoft">Recommended</span>
              </button>
            </div>

            <div className="auth-footnote">
              <Sparkles size={13} />
              <span>Your profile stays on this PC. Nebula never sees your Microsoft password.</span>
            </div>
          </>
        )}

        {step === 'offline' && (
          <div className="auth-step">
            <button className="auth-back" onClick={() => setStep('choose')}>
              <ArrowLeft size={13} /> Back
            </button>
            <div className="auth-step-icon">
              <UserRound size={24} />
            </div>
            <h3>Pick your username</h3>
            <p>This name is used in-game and can be anything you like.</p>
            <label className="auth-label" htmlFor="auth-offline-name">
              Username
            </label>
            <input
              id="auth-offline-name"
              className="input auth-input"
              autoFocus
              maxLength={16}
              placeholder="Steve"
              value={offlineName}
              onChange={(event) => {
                setOfflineName(event.target.value)
                setError(null)
              }}
              onKeyDown={(event) => event.key === 'Enter' && createOffline()}
            />
            <div className="auth-note">Offline profiles cannot join online servers or use gallery skins.</div>
            {error && <div className="auth-error">{error}</div>}
            <button className="btn primary auth-submit" onClick={createOffline} disabled={busy || !offlineName.trim()}>
              {busy ? <Loader2 size={15} className="spin" /> : <UserRound size={15} />}
              {busy ? 'Creating profile…' : `Play as ${offlineName.trim() || '…'}`}
            </button>
          </div>
        )}

        {step === 'microsoft' && (
          <div className="auth-step">
            <button className="auth-back" onClick={() => setStep('choose')}>
              <ArrowLeft size={13} /> Back
            </button>
            <div className="auth-step-icon microsoft">
              <ShieldCheck size={24} />
            </div>
            <h3>Continue with Microsoft</h3>
            <p>
              Nebula opens Microsoft’s device-code page. Enter the short code shown next; your password never touches
              the launcher.
            </p>

            <div className="auth-field">
              <label className="auth-label" htmlFor="auth-client-id">
                Azure app client ID
              </label>
              <input
                id="auth-client-id"
                className="input auth-input mono"
                placeholder="00000000-0000-0000-0000-000000000000"
                value={clientId}
                onChange={(event) => {
                  setClientId(event.target.value)
                  setError(null)
                }}
                spellCheck={false}
              />
              <div className="auth-note">
                {ctx.settings.microsoftClientId
                  ? 'Your saved app ID is prefilled — replace it here if needed. '
                  : 'Microsoft requires a free Azure app registration to sign in. Choose personal Microsoft accounts and allow public client flows, then paste its client ID here once. '}
                <button
                  className="link"
                  onClick={() =>
                    window.nebula.shell
                      .openExternal(
                        'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
                      )
                      .catch(() => {})
                  }
                >
                  Open Azure portal <ExternalLink size={11} />
                </button>
              </div>
            </div>

            {error && <div className="auth-error">{error}</div>}
            <button
              className="btn primary auth-submit"
              onClick={startMicrosoft}
              disabled={busy || !clientId.trim()}
            >
              {busy ? <Loader2 size={15} className="spin" /> : <ShieldCheck size={15} />}
              {busy ? 'Starting Microsoft sign-in…' : 'Continue with Microsoft'}
            </button>
            <div className="auth-note centered">You’ll be sent to microsoft.com to approve the sign-in.</div>
          </div>
        )}

        {step === 'device' && device && (
          <div className="auth-step">
            <button className="auth-back" onClick={cancelMicrosoft}>
              <ArrowLeft size={13} /> Start over
            </button>
            <div className="auth-step-icon microsoft">
              <ShieldCheck size={24} />
            </div>
            <h3>Enter this code on Microsoft</h3>
            <p>
              Go to{' '}
              <button
                className="link"
                onClick={() => window.nebula.shell.openExternal(device.verification_uri).catch(() => {})}
              >
                {device.verification_uri}
              </button>{' '}
              and enter:
            </p>
            <div className="auth-code">{device.user_code}</div>
            <div className="auth-code-actions">
              <button className="btn sm" onClick={copyCode}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy code'}
              </button>
              <button
                className="btn primary sm"
                onClick={() => window.nebula.shell.openExternal(device.verification_uri).catch(() => {})}
              >
                <ExternalLink size={13} /> Open Microsoft sign-in
              </button>
            </div>

            {error ? (
              <div className="auth-error">{error}</div>
            ) : (
              <div className="auth-wait">
                {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                {busy ? 'Waiting for you to approve in the browser…' : 'Waiting for Microsoft…'}
              </div>
            )}
          </div>
        )}

        {step === 'success' && account && (
          <div className="auth-success">
            <div className="auth-success-icon">
              <CheckCircle2 size={32} />
            </div>
            <h3>Welcome, {account.username}</h3>
            <p>
              {account.type === 'microsoft'
                ? 'Your Microsoft profile is connected. Online play, skins and ownership are ready.'
                : 'Your free profile is ready. You can jump into single-player or LAN worlds.'}
            </p>
            <button className="btn primary auth-submit" onClick={onClose}>
              Start playing
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
