import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { InstallProgress, OllamaStatus, PackStatus, PullProgress } from '../../../preload/api.ts'
import { useApp } from '../../app/store.ts'
import { Button } from '../../app/ui.tsx'
import { currentProfile, gpuName, needsGpuCheck, packsReady, useEngines } from '../../engines/engines.ts'
import { runGpuCheck, useGpuCheckRunning } from '../../engines/gpuCheck.ts'
import { OLLAMA_SIZES } from '../../engines/models/manifest.ts'
import { packsOf } from '../../engines/profile.ts'

const formatGB = (bytes: number) => `${(bytes / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
// Installer (2.1 GB) + installed Ollama (3.3 GB), December 2026; the installer is deleted afterwards.
const OLLAMA_APP_BYTES = 5.5e9
const INSTALL_STEPS: Record<InstallProgress['phase'], string | undefined> = {
  download: undefined,
  check: 'Je vérifie le fichier…',
  install: 'Installation…',
  start: 'Démarrage…',
}
// "Error invoking remote method 'ollama:install': Error: <message>" → "<message>"
const reason = (error: unknown) => String(error).replace(/^(Error: )?Error invoking remote method '[^']+': (Error: )?/, '')

function Bar({ label, done, total, state, note }: { label: string; done: number; total: number; state: string; note?: string }) {
  const percent = total ? Math.floor((done / total) * 100) : 0
  return (
    <div data-testid={`engine-${label}`} data-state={state}>
      <div className="flex justify-between">
        <span className="font-semibold">{label}</span>
        <span className="text-ink-2">
          {state === 'ready' ? 'Prêt' : state === 'error' ? 'Coupé, on réessaiera' : (note ?? `${percent} %`)}
        </span>
      </div>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={label} aria-valuenow={percent}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${state === 'ready' ? 100 : percent}%` }} />
      </div>
    </div>
  )
}

/**
 * Downloads the models chosen for this PC, tests the graphics card and walks the learner through
 * installing Ollama. `onReady` says when voice, listening and translation are ready and tested (and
 * the tutor too, unless `tutor` is false). `autoStart` downloads the missing models at once.
 */
export function EnginesSetup({
  repair = false,
  tutor = true,
  autoStart = false,
  onReady,
}: {
  repair?: boolean
  tutor?: boolean
  autoStart?: boolean
  onReady?: (ready: boolean) => void
}) {
  const api = window.tehna
  const profile = useEngines((state) => state.profile)
  const hardware = useEngines((state) => state.hardware)
  // Read here so the screen follows the test and the learner's choice of card or processor.
  const probe = useEngines((state) => state.probe)
  const savedCheck = useApp((state) => state.settings.gpuCheck)
  const gpuCheck = savedCheck && savedCheck.gpu === gpuName(probe) ? savedCheck : null
  useApp((state) => state.settings.engineDevice)
  const [packs, setPacks] = useState<PackStatus[]>([])
  const checking = useGpuCheckRunning((state) => state.running)
  // A test that crashes never blocks the learner: the engines simply stay as they were.
  const [checkDone, setCheckDone] = useState(false)
  const [ollama, setOllama] = useState<OllamaStatus | null>(null)
  const [pull, setPull] = useState<PullProgress | null>(null)
  const [pullError, setPullError] = useState<string | null>(null)
  const [pulling, setPulling] = useState(false)
  // The learner asked for the tutor ("Tout installer", "C'est installé"): its model downloads by itself.
  const [wantTutor, setWantTutor] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [install, setInstall] = useState<InstallProgress | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)
  // « Je préfère l'installer moi-même »: the old way, from Ollama's website.
  const [manual, setManual] = useState(false)

  useEffect(() => {
    if (!api) return
    void currentProfile()
    void api.models.status().then(setPacks)
    void api.ollama.status().then(setOllama)
    const offModels = api.models.onProgress((status) =>
      setPacks((list) => list.map((pack) => (pack.id === status.id ? status : pack))),
    )
    const offPull = api.ollama.onPullProgress(setPull)
    const offInstall = api.ollama.onInstallProgress(setInstall)
    return () => {
      offModels()
      offPull()
      offInstall()
    }
  }, [api])

  // While Ollama is not running, look again every 5 seconds: the learner may be installing it now.
  const ollamaRunning = ollama?.running ?? true
  useEffect(() => {
    if (!api || ollamaRunning) return
    const timer = window.setInterval(() => void api.ollama.status().then(setOllama), 5000)
    return () => window.clearInterval(timer)
  }, [api, ollamaRunning])

  const hasModel = Boolean(profile && ollama?.models.some((name) => name === profile.llm || name === `${profile.llm}:latest`))
  const tutorMissing = Boolean(profile && ollama?.running && !hasModel)
  const tutorReady = Boolean(ollama?.running && hasModel)

  // The graphics test runs once the models are on the disk, before the first lesson.
  const filesReady = Boolean(profile && packs.length && packsReady(profile, packs))
  const checkNeeded = filesReady && needsGpuCheck()
  useEffect(() => {
    if (!checkNeeded || checkDone) return
    runGpuCheck()
      .then(() => api?.models.status().then(setPacks))
      .catch((error: unknown) => api?.log('warn', 'gpu-check', String(error)))
      .finally(() => setCheckDone(true))
  }, [api, checkNeeded, checkDone])
  const ready = filesReady && (!checkNeeded || checkDone) && !checking && (!tutor || tutorReady)
  useEffect(() => onReady?.(ready), [onReady, ready])

  const autoStarted = useRef(false)
  useEffect(() => {
    if (!api || !autoStart || !profile || !packs.length || autoStarted.current || packsReady(profile, packs)) return
    autoStarted.current = true
    void api.models.download(packsOf(profile))
  }, [api, autoStart, profile, packs])
  const autoPull = useRef(async () => {})
  useLayoutEffect(() => {
    autoPull.current = pullModel
  })
  useEffect(() => {
    if (wantTutor && tutorMissing && !pulling && !pullError) void autoPull.current()
  }, [wantTutor, tutorMissing, pulling, pullError])

  if (!api || !profile) return <p className="text-ink-2">Je regarde ton PC…</p>

  const wanted = packsOf(profile)
  const needed = packs.filter((pack) => wanted.includes(pack.id))
  const rows = Object.values(
    needed.reduce<Record<string, { label: string; done: number; total: number; state: string }>>((acc, pack) => {
      const row = (acc[pack.label] ??= { label: pack.label, done: 0, total: 0, state: 'ready' })
      row.done += pack.done
      row.total += pack.total
      if (pack.state !== 'ready') row.state = row.state === 'error' ? 'error' : pack.state
      return acc
    }, {}),
  )
  const modelReady = ollama?.models.some((name) => name === profile.llm || name === `${profile.llm}:latest`) ?? false
  const filesLeft = needed.reduce((sum, pack) => sum + (pack.total - pack.done), 0)
  const bytesLeft = filesLeft + (modelReady || !tutor ? 0 : (OLLAMA_SIZES[profile.llm] ?? 5e9))
  const spaceNeeded = bytesLeft + (tutor && ollama && !ollama.installed ? OLLAMA_APP_BYTES : 0)
  const downloading = needed.some((pack) => pack.state === 'downloading' || pack.state === 'queued')

  async function pullModel() {
    if (!api || !profile) return
    setPulling(true)
    setPullError(null)
    try {
      await api.ollama.pull(profile.llm)
      setOllama(await api.ollama.status())
    } catch (error) {
      setPullError(String(error))
    } finally {
      setPulling(false)
    }
  }

  async function installAll() {
    if (!api || !profile) return
    if (tutor) setWantTutor(true)
    setPacks(await api.models.status())
    await api.models.download(wanted)
    if (tutor && ollama?.running && !modelReady && !pulling) void pullModel()
  }

  // Downloads, checks and installs Ollama; then the tutor's model downloads by itself (wantTutor).
  async function installOllama() {
    if (!api) return
    setWantTutor(true)
    setInstalling(true)
    setInstallError(null)
    try {
      await api.ollama.install()
      setOllama(await api.ollama.status())
    } catch (error) {
      setInstallError(reason(error))
    } finally {
      setInstalling(false)
    }
  }

  async function recheckOllama() {
    if (!api) return
    setWantTutor(true)
    let status = await api.ollama.status()
    if (status.installed && !status.running && (await api.ollama.start())) {
      for (let i = 0; i < 10 && !status.running; i++) {
        await wait(1000)
        status = await api.ollama.status()
      }
    }
    setOllama(status)
  }

  return (
    <div className="space-y-6">
      {spaceNeeded > 0 ? (
        <p className="text-lg">
          Il faut environ <strong>{formatGB(spaceNeeded)}</strong> d’espace.
          {hardware ? ` Tu as ${formatGB(hardware.freeDiskBytes)} de libre.` : ''}
        </p>
      ) : null}

      <div className="space-y-4">
        {rows.map((row) => (
          <Bar key={row.label} {...row} />
        ))}
        {checking ? <Bar label="Test de la voix" done={0} total={1} state="downloading" note="Je vérifie que la voix sort bien…" /> : null}
        {tutor && ollama?.running && !modelReady ? (
          <Bar
            label="Le prof"
            done={pull?.completed ?? 0}
            total={pull?.total ?? 1}
            state={pullError ? 'error' : pulling ? 'downloading' : 'missing'}
          />
        ) : null}
        {tutor && modelReady ? <Bar label="Le prof" done={1} total={1} state="ready" /> : null}
      </div>

      {gpuCheck && (!gpuCheck.tts || gpuCheck.stt === false) ? (
        <p data-testid="gpu-fallback">
          Ta carte graphique déforme {!gpuCheck.tts && gpuCheck.stt === false ? 'la voix et l’écoute' : !gpuCheck.tts ? 'la voix' : 'l’écoute'} sur ce
          PC. Pas de souci : {!gpuCheck.tts && gpuCheck.stt === false ? 'elles passent' : 'elle passe'} par le processeur, c’est sûr.
        </p>
      ) : null}

      {filesLeft > 0 || (tutor && ollama?.running && !modelReady) ? (
        <Button size="lg" onClick={() => void installAll()} disabled={downloading && (pulling || !ollama?.running)}>
          {downloading || pulling ? 'Installation en cours…' : `Tout installer (${formatGB(bytesLeft)})`}
        </Button>
      ) : null}

      {repair && filesLeft === 0 ? (
        <div className="space-y-2">
          <Button
            variant="secondary"
            disabled={repairing || downloading}
            onClick={async () => {
              setRepairing(true)
              await api.models.redownload(wanted)
              setPacks(await api.models.status())
              setRepairing(false)
            }}
          >
            Retélécharger les moteurs
          </Button>
          <p className="text-ink-2">Seulement si la voix ou l’écoute ne marchent plus : l’appli remet les modèles à neuf.</p>
        </div>
      ) : null}

      {tutor && ollama && !ollama.running ? (
        <div className="space-y-4 rounded-3xl bg-surface-2 p-6">
          <h2 className="font-display text-2xl font-bold">
            {ollama.installed ? 'Ollama est installé mais éteint' : 'Le prof a besoin d’Ollama'}
          </h2>
          {ollama.installed ? (
            <>
              <p>Clique sur le bouton, je le démarre pour toi.</p>
              <Button onClick={() => void recheckOllama()}>Démarrer Ollama</Button>
            </>
          ) : (
            <>
              <p>
                Ollama est le programme gratuit qui fait tourner le prof sur ton PC. Je le télécharge sur son site officiel
                (environ 2 Go), je vérifie qu’il vient bien d’Ollama et je l’installe. Une petite fenêtre d’installation
                s’ouvre : laisse-la finir. À la fin, la fenêtre d’Ollama peut apparaître une seconde, je la referme.
              </p>
              {install && (installing || installError) ? (
                <Bar
                  label="Ollama"
                  done={install.done}
                  total={install.total}
                  state={installError ? 'error' : 'downloading'}
                  note={INSTALL_STEPS[install.phase]}
                />
              ) : null}
              {installError ? <p role="alert">{installError}</p> : null}
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void installOllama()} disabled={installing}>
                  {installing ? 'Installation en cours…' : installError ? 'Réessayer' : 'Installer Ollama'}
                </Button>
                {!manual && !installing ? (
                  <Button variant="ghost" onClick={() => setManual(true)}>
                    Je préfère l’installer moi-même
                  </Button>
                ) : null}
              </div>
              {manual ? (
                <>
                  <ol className="list-decimal space-y-1 pl-6">
                    <li>Clique sur « Ouvrir la page d’Ollama » et télécharge la version Windows.</li>
                    <li>Ouvre le fichier téléchargé : l’installation se fait toute seule.</li>
                    <li>Reviens ici et clique sur « C’est installé ».</li>
                  </ol>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="secondary" onClick={() => void api.ollama.openDownloadPage()}>
                      Ouvrir la page d’Ollama
                    </Button>
                    <Button variant="secondary" onClick={() => void recheckOllama()}>
                      C’est installé
                    </Button>
                  </div>
                </>
              ) : null}
            </>
          )}
          {repair ? (
            <p className="text-ink-2">Rien ne presse : les premières étapes n’en ont pas besoin, et le prof a une version de secours.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// Once everything was ready in this session, lessons open straight away.
let gateOpen = false

/**
 * Lessons and reviews need the voice, the listening and the translation, tested on this PC. Until
 * then, this screen shows them downloading (it starts on its own) and opens the lesson when ready.
 */
export function EnginesGate({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const testMode = useApp((state) => state.testMode)
  const [state, setState] = useState<'checking' | 'wait' | 'open'>(gateOpen || testMode ? 'open' : 'checking')

  useEffect(() => {
    if (state !== 'checking') return
    void (async () => {
      const profile = await currentProfile()
      const packs = (await window.tehna?.models.status()) ?? []
      const ok = packsReady(profile, packs) && !needsGpuCheck()
      if (ok) gateOpen = true
      setState(ok ? 'open' : 'wait')
    })()
  }, [state])

  const onReady = useCallback((ready: boolean) => {
    if (!ready) return
    gateOpen = true
    setState('open')
  }, [])

  if (state === 'open') return children
  if (state === 'checking') return null
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-10" data-testid="engines-gate">
      <div>
        <h1 className="font-display text-4xl font-bold">Encore un instant</h1>
        <p className="mt-3 text-xl text-ink-2">
          La voix, l’écoute et la traduction doivent être prêtes avant la leçon. Ça avance tout seul : la leçon s’ouvre dès
          que tout est « Prêt ».
        </p>
      </div>
      <EnginesSetup tutor={false} autoStart onReady={onReady} />
      <Button variant="ghost" onClick={() => navigate('/')}>
        Retour à l’accueil
      </Button>
    </main>
  )
}
