import { ArrowLeft, Check, CircleAlert, Copy } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, IconButton } from '../../app/ui.tsx'
import { decodeWav, resample } from '../../engines/audio/wav.ts'
import { currentProfile, pcInfoText, useEngines } from '../../engines/engines.ts'
import { chatJson, chatStream } from '../../engines/llm.ts'
import { transcribe } from '../../engines/stt.ts'
import { translate } from '../../engines/translate.ts'
import { voiceUrl } from '../../engines/tts.ts'
import { startHandsFree } from '../../engines/vad.ts'
import { MicTest, playChime } from '../onboarding/MicTest.tsx'
import { chapterNumbers } from '../../content/load.ts'
import { prepareClips, readyClips } from '../podcasts/clips.ts'
import { z } from 'zod'

type Result = { ok: boolean; detail: string }

const seconds = (ms: number) => `${(ms / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z' ]/g, '').replace(/\s+/g, ' ').trim()
// No first name here: Whisper may spell it another way and this check compares word for word.
const SENTENCE = 'Hello, how are you today?'

async function playUrl(url: string) {
  const audio = new Audio(url)
  await new Promise<void>((resolve) => {
    audio.onended = () => resolve()
    audio.onerror = () => resolve()
    audio.play().catch(() => resolve())
  })
}

const CHECKS: { id: string; title: string; hint: string; run: () => Promise<Result> }[] = [
  {
    id: 'voix',
    title: 'La voix',
    hint: 'Trois voix disent la même phrase.',
    async run() {
      const parts: string[] = []
      for (const voice of ['af_heart', 'am_michael', 'bm_george']) {
        const started = performance.now()
        const url = await voiceUrl(SENTENCE, voice, 1, { fresh: true })
        parts.push(`${voice} ${seconds(performance.now() - started)}`)
        await playUrl(url)
      }
      return { ok: true, detail: parts.join(', ') }
    },
  },
  {
    id: 'ecoute',
    title: 'L’écoute',
    hint: 'La voix dit une phrase, la reconnaissance doit la retrouver.',
    async run() {
      const url = await voiceUrl(SENTENCE, 'af_heart')
      const { samples, sampleRate } = decodeWav(await (await fetch(url)).arrayBuffer())
      const started = performance.now()
      const text = await transcribe(resample(samples, sampleRate, 16_000))
      return { ok: normalize(text) === normalize(SENTENCE), detail: `« ${text} » en ${seconds(performance.now() - started)}` }
    },
  },
  {
    id: 'traduction',
    title: 'La traduction',
    hint: 'Une phrase anglaise passe en français.',
    async run() {
      const started = performance.now()
      const text = await translate('Where is the washroom, please?', 'en-fr')
      return { ok: text.length > 0, detail: `« ${text} » en ${seconds(performance.now() - started)}` }
    },
  },
  {
    id: 'prof',
    title: 'Le prof',
    hint: 'Ollama doit répondre en moins de 10 secondes, et savoir écrire du JSON.',
    async run() {
      const profile = await currentProfile()
      // First call loads the model into memory (slow once); the second measures the real reply time.
      const loading = performance.now()
      await chatStream([{ role: 'user', content: 'Hi' }])
      const loadMs = performance.now() - loading
      const reply = await chatStream([{ role: 'user', content: 'Say hello to a new English learner in one short, friendly sentence.' }])
      const json = await chatJson(
        [{ role: 'user', content: 'Give one short English greeting and its French translation.' }],
        z.object({ en: z.string(), fr: z.string() }),
      )
      const firstWords = reply.firstTokenMs ?? reply.totalMs
      return {
        ok: firstWords < 10_000 && json !== null,
        detail: `${profile.llm} : chargé en ${seconds(loadMs)}, premiers mots en ${seconds(firstWords)}, « ${reply.text.trim()} »${json ? '' : ', JSON raté'}`,
      }
    },
  },
  {
    id: 'mains-libres',
    title: 'Les mains libres',
    hint: 'Après « Tester », dis une phrase sans toucher à rien : l’appli doit la repérer toute seule.',
    async run() {
      const samples = await new Promise<Float32Array>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('aucune phrase entendue en 10 secondes')), 10_000)
        void startHandsFree({
          onSpeech: (audio) => {
            window.clearTimeout(timeout)
            resolve(audio)
          },
        })
          .then((session) => {
            const stop = () => session.stop()
            window.setTimeout(stop, 10_500)
          })
          .catch(reject)
      })
      const text = await transcribe(samples)
      return { ok: text.trim().length > 0, detail: `phrase repérée (${seconds((samples.length / 16_000) * 1000)}) : « ${text} »` }
    },
  },
  {
    id: 'accents',
    title: 'Les vrais accents',
    hint: 'Télécharge le début d’un épisode de podcast, le transcrit et garde les phrases faciles (internet nécessaire).',
    async run() {
      const started = performance.now()
      const { source, title, added } = await prepareClips('A2', Math.max(...chapterNumbers))
      const ready = (await readyClips(100)).length
      return { ok: added > 0, detail: `${source}, « ${title} » : ${added} phrases gardées (${ready} prêtes) en ${seconds(performance.now() - started)}` }
    },
  },
]

function Row({ title, hint, result, children }: { title: string; hint: string; result?: Result | null; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-4 rounded-3xl bg-surface-2 p-5">
      <div className="min-w-60 flex-1">
        <p className="font-display text-xl font-bold">{title}</p>
        <p className="text-ink-2">{hint}</p>
        {result ? (
          <p className={`mt-2 inline-flex items-center gap-2 rounded-2xl px-3 py-1 ${result.ok ? 'bg-ok text-ok-ink' : 'bg-almost text-almost-ink'}`}>
            {result.ok ? <Check className="size-4" aria-hidden /> : <CircleAlert className="size-4" aria-hidden />}
            {result.detail}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  )
}

export function DiagnosticsScreen() {
  const navigate = useNavigate()
  const profile = useEngines((state) => state.profile)
  const hardware = useEngines((state) => state.hardware)
  const probe = useEngines((state) => state.probe)
  const settings = useApp((state) => state.settings)
  const [results, setResults] = useState<Record<string, Result>>({})
  const [running, setRunning] = useState<string | null>(null)
  const [info, setInfo] = useState('')
  const [copied, setCopied] = useState(false)

  const [ollamaLine, setOllamaLine] = useState('Prof (Ollama) : …')
  useEffect(() => {
    void currentProfile()
    void window.tehna?.info().then((app) => setInfo(`Tehna English ${app.version}, Electron ${app.electron}, Chrome ${app.chrome}`))
    void window.tehna?.ollama.status().then((status) =>
      setOllamaLine(
        !status.installed && !status.running
          ? 'Prof (Ollama) : pas installé'
          : !status.running
            ? 'Prof (Ollama) : installé mais éteint'
            : `Prof (Ollama ${status.version}) : lancé, modèles ${status.models.join(', ') || 'aucun'}`,
      ),
    )
  }, [])

  async function run(check: (typeof CHECKS)[number]) {
    setRunning(check.id)
    try {
      const result = await check.run()
      setResults((all) => ({ ...all, [check.id]: result }))
    } catch (error) {
      setResults((all) => ({ ...all, [check.id]: { ok: false, detail: `Ne marche pas : ${error instanceof Error ? error.message : String(error)}` } }))
    } finally {
      setRunning(null)
    }
  }

  const pcLine = hardware
    ? `${Math.round(hardware.ramGB)} Go de RAM${hardware.vramGB ? `, ${Math.round(hardware.vramGB)} Go de mémoire vidéo` : ''}, ${hardware.cpu} (${hardware.threads} threads), ${(hardware.freeDiskBytes / 1e9).toFixed(0)} Go libres`
    : '…'
  const gpuLine = probe?.webgpu ? `WebGPU : ${probe.webgpu.description || probe.webgpu.vendor}` : 'WebGPU : non disponible, calcul sur le processeur'
  const profileLine = profile
    ? `Catégorie ${profile.tier} (${settings.engineTier}), voix ${profile.tts.pack} sur ${profile.tts.device}, écoute ${profile.stt.pack} sur ${profile.stt.device}, prof ${profile.llm}`
    : '…'

  async function copyReport() {
    const lines = [
      await pcInfoText(),
      ...Object.entries(results).map(([id, result]) => `${id} : ${result.ok ? 'OK' : 'PROBLÈME'}, ${result.detail}`),
    ]
    await window.tehna?.system.copyText(lines.join('\n'))
    setCopied(true)
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-line bg-bg px-6 py-4">
        <IconButton label="Retour" onClick={() => navigate(-1)}>
          <ArrowLeft aria-hidden />
        </IconButton>
        <h1 className="font-display text-3xl font-bold">Tout marche ?</h1>
        <Button variant="secondary" className="ml-auto" onClick={() => void copyReport()}>
          <Copy className="size-5" aria-hidden /> {copied ? 'Rapport copié' : 'Copier le rapport'}
        </Button>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-6 py-8">
        <Row title="Ton micro" hint="Enregistre-toi : l’appli rejoue ta voix et écrit ce qu’elle a compris.">
          <div className="w-full">
            <MicTest withTranscript />
          </div>
        </Row>
        <Row title="Le son" hint="Tu dois entendre deux petites notes.">
          <Button variant="secondary" onClick={playChime}>
            Tester
          </Button>
        </Row>
        {CHECKS.map((check) => (
          <div key={check.id} data-testid={`check-${check.id}`} data-ok={results[check.id]?.ok}>
            <Row title={check.title} hint={check.hint} result={results[check.id]}>
              <Button variant="secondary" onClick={() => void run(check)} disabled={running !== null}>
                {running === check.id ? 'Test…' : 'Tester'}
              </Button>
            </Row>
          </div>
        ))}
        <Row title="Ton PC" hint={pcLine}>
          <div className="w-full space-y-1 text-ink-2">
            <p>{gpuLine}</p>
            <p>Isolation (calcul sur plusieurs cœurs) : {probe?.isolated ? 'oui' : 'non'}</p>
            <p>{profileLine}</p>
            <p>{ollamaLine}</p>
            <p>{info}</p>
          </div>
        </Row>
      </main>
    </div>
  )
}
