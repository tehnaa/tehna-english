import { ArrowLeft, BookmarkPlus, ChevronLeft, ChevronRight, Film, Lightbulb, Repeat, RotateCcw, Turtle, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, IconButton } from '../../app/ui.tsx'
import { db, type MediaItem } from '../../data/db.ts'
import { addNotes } from '../../data/srs.ts'
import { translate } from '../../engines/translate.ts'
import { speak } from '../../engines/tts.ts'
import { dayKey } from '../../lib/format.ts'
import { cueAt, matchingCue, parseSubtitles, type Cue } from '../../lib/subtitles.ts'
import { levelOfStep } from '../path/levels.ts'
import { explainLine, tutorAvailable, type Explanation } from '../tutor/tutor.ts'

/** The series bonus opens at 62 % (620 steps), the start of B1 (section 8.12). */
export const SERIES_FROM_STEPS = 620

const FILE_INPUT =
  'mt-2 block text-ink-2 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-primary-soft file:px-4 file:py-2 file:font-semibold file:text-primary-soft-ink hover:file:bg-line'

type Subs = 'none' | 'en' | 'fr' | 'both'
const SUBS: { id: Subs; label: string }[] = [
  { id: 'none', label: 'Aucun' },
  { id: 'en', label: 'Anglais' },
  { id: 'fr', label: 'Français' },
  { id: 'both', label: 'Les deux' },
]

/** Adds the minutes watched today to the `immersion` table (never to the percentage). */
async function addImmersion(ms: number) {
  if (ms < 5000) return
  const date = dayKey()
  const row = await db.immersion.where('date').equals(date).first()
  if (row) await db.immersion.update(row.id!, { minutes: row.minutes + ms / 60_000 })
  else await db.immersion.add({ date, minutes: ms / 60_000 })
}

function Library({ onOpen }: { onOpen: (item: MediaItem) => void }) {
  const [items, setItems] = useState<MediaItem[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const video = useRef<HTMLInputElement>(null)
  const english = useRef<HTMLInputElement>(null)
  const french = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void db.media.orderBy('id').reverse().toArray().then(setItems)
  }, [])

  const add = async () => {
    const file = video.current?.files?.[0]
    const en = english.current?.files?.[0]
    if (!file || !en) return setProblem('Choisis une vidéo et ses sous-titres anglais.')
    try {
      const id = await window.tehna!.series.register(file)
      const subtitles = { en: await en.text(), fr: (await french.current?.files?.[0]?.text()) ?? undefined }
      if (!parseSubtitles(subtitles.en).length) return setProblem('Je ne trouve aucune réplique dans ces sous-titres (.srt ou .vtt).')
      const existing = await db.media.where('path').equals(id).first()
      const item: MediaItem = { ...existing, path: id, name: file.name, subtitles, lastPosition: existing?.lastPosition ?? 0, addedAt: Date.now() }
      item.id = (await db.media.put(item)) as number
      onOpen(item)
    } catch (error) {
      setProblem(`Impossible d’ajouter cette vidéo : ${String(error)}`)
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4 rounded-3xl bg-surface p-6 shadow-soft">
        <h2 className="font-display text-2xl font-bold">Ajouter un épisode</h2>
        <p className="text-ink-2">Une vidéo de ton ordinateur (mp4 ou webm) et ses sous-titres (.srt ou .vtt). L’appli ne télécharge rien.</p>
        <label className="block">
          <span className="font-semibold">La vidéo</span>
          <input ref={video} type="file" accept=".mp4,.m4v,.webm,video/mp4,video/webm" className={FILE_INPUT} aria-label="La vidéo" />
        </label>
        <label className="block">
          <span className="font-semibold">Sous-titres anglais</span>
          <input ref={english} type="file" accept=".srt,.vtt" className={FILE_INPUT} aria-label="Sous-titres anglais" />
        </label>
        <label className="block">
          <span className="font-semibold">Sous-titres français (facultatif)</span>
          <input ref={french} type="file" accept=".srt,.vtt" className={FILE_INPUT} aria-label="Sous-titres français" />
        </label>
        <Button onClick={() => void add()}>Ajouter et regarder</Button>
        {problem ? <p className="rounded-2xl bg-almost px-4 py-2 text-almost-ink">{problem}</p> : null}
      </section>
      {items.length ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-bold">Tes épisodes</h2>
          {items.map((item) => (
            <button key={item.id} type="button" onClick={() => onOpen(item)} className="flex w-full items-center gap-3 rounded-2xl bg-surface-2 p-4 text-left hover:bg-line">
              <Film className="size-5" aria-hidden /> {item.name}
            </button>
          ))}
        </section>
      ) : null}
    </div>
  )
}

/**
 * The player (section 8.12): line by line (automatic pause at the end of each line), loop, replay
 * (R), 0.75 speed, subtitles none / English / French / both, blurred until hovered, a word's
 * translation and voice, "Explique-moi", and "Garder cette réplique" for the reviews.
 */
function Player({ item }: { item: MediaItem }) {
  const cues = parseSubtitles(item.subtitles.en ?? '')
  const frCues = parseSubtitles(item.subtitles.fr ?? '')
  const video = useRef<HTMLVideoElement>(null)
  const stopAt = useRef<number | null>(null)
  const playedMs = useRef(0)
  const playingSince = useRef<number | null>(null)
  const [index, setIndex] = useState(() => Math.max(0, cueAt(cues, item.lastPosition)))
  const [lineByLine, setLineByLine] = useState(true)
  const [loop, setLoop] = useState(false)
  const [slow, setSlow] = useState(false)
  const [subs, setSubs] = useState<Subs>('en')
  const [blur, setBlur] = useState(false)
  const [word, setWord] = useState<{ en: string; fr: string | null } | null>(null)
  const [explained, setExplained] = useState<Explanation | 'loading' | 'none' | null>(null)
  const [kept, setKept] = useState<Set<number>>(new Set())
  const cue: Cue | undefined = cues[index]
  const fr = cue ? matchingCue(cue, frCues) : null
  const level = levelOfStep(useApp.getState().profile.currentStep).id

  const playCue = (i: number) => {
    const element = video.current
    const target = cues[i]
    if (!element || !target) return
    // Already at the start (the next line follows right after): play on without seeking.
    if (Math.abs(element.currentTime - target.start) > 0.3 && !(element.currentTime > target.start - 1 && element.currentTime < target.start)) element.currentTime = target.start
    stopAt.current = lineByLine ? target.end : null
    setIndex(i)
    setWord(null)
    setExplained(null)
    void element.play().catch(() => {})
  }
  const actions = useRef({ playCue })
  useEffect(() => {
    actions.current.playCue = playCue
  })

  useEffect(() => {
    const element = video.current
    if (element) {
      element.playbackRate = slow ? 0.75 : 1
      element.preservesPitch = true
    }
  }, [slow])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return
      if (event.key === 'r' || event.key === 'R') actions.current.playCue(index)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index])

  useEffect(
    () => () => {
      if (playingSince.current) playedMs.current += Date.now() - playingSince.current
      void addImmersion(playedMs.current)
    },
    [],
  )

  const onTime = () => {
    const element = video.current
    if (!element) return
    const now = element.currentTime
    if (stopAt.current !== null && now >= stopAt.current) {
      if (loop && cue) {
        element.currentTime = cue.start
        return
      }
      element.pause()
      stopAt.current = null
      return
    }
    // Continuous playback: the subtitle follows the video. Line by line, it stays on the line played.
    if (stopAt.current !== null || element.paused) return
    const at = cueAt(cues, now)
    if (at >= 0 && at !== index && now >= cues[at].start) setIndex(at)
  }

  const explain = async (expression: string) => {
    if (!cue) return
    setExplained('loading')
    const result = (await tutorAvailable()) ? await explainLine(cue.text, expression, level) : null
    setExplained(result ?? 'none')
  }

  const keep = async () => {
    if (!cue) return
    let french = fr?.text ?? ''
    if (!french) french = await translate(cue.text, 'en-fr').catch(() => '')
    await addNotes([{ type: 'sentence', en: cue.text, fr: french || '(traduction à venir)', source: `series:${item.path}:${cue.start}:${cue.end}`, tags: ['series'] }])
    setKept(new Set([...kept, index]))
  }

  return (
    <div className="space-y-5" data-testid="player" data-cue={index}>
      <video
        ref={video}
        src={`media://local/series/${item.path}`}
        className="w-full rounded-3xl bg-ink"
        onTimeUpdate={onTime}
        onPlay={() => (playingSince.current = Date.now())}
        onPause={() => {
          if (playingSince.current) playedMs.current += Date.now() - playingSince.current
          playingSince.current = null
          if (video.current && item.id) void db.media.update(item.id, { lastPosition: video.current.currentTime })
        }}
      />
      <div className={`min-h-24 rounded-3xl bg-surface-2 p-5 text-center ${blur ? 'blur-sm transition hover:blur-none' : ''}`} data-testid="subtitles">
        {cue && (subs === 'en' || subs === 'both') ? (
          <p className="font-display text-2xl" lang="en">
            {cue.text.split(/\s+/).map((token, i) => [
              i ? ' ' : null,
              <button
                key={i}
                type="button"
                className="mx-0.5 rounded px-0.5 hover:bg-primary-soft"
                onClick={async () => {
                  const clean = token.replace(/^[^\w']+|[^\w']+$/g, '')
                  setWord({ en: clean, fr: null })
                  void speak(clean)
                  setWord({ en: clean, fr: await translate(clean, 'en-fr').catch(() => '…') })
                }}
              >
                {token}
              </button>,
            ])}
          </p>
        ) : null}
        {fr && (subs === 'fr' || subs === 'both') ? <p className="mt-2 text-lg text-ink-2">{fr.text}</p> : null}
      </div>
      {word ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-primary-soft p-4 text-primary-soft-ink">
          <span className="font-semibold" lang="en">
            {word.en}
          </span>
          <span>{word.fr ?? '…'}</span>
          <button type="button" aria-label="Écouter le mot" onClick={() => void speak(word.en)}>
            <Volume2 className="size-5" aria-hidden />
          </button>
          <Button variant="ghost" onClick={() => void explain(word.en)}>
            <Lightbulb className="size-5" aria-hidden /> Explique-moi
          </Button>
        </div>
      ) : null}
      {explained === 'loading' ? <p className="text-ink-2">Le prof réfléchit…</p> : null}
      {explained === 'none' ? <p className="text-ink-2">Le prof IA n’est pas disponible pour l’instant.</p> : null}
      {explained && typeof explained === 'object' ? (
        <div className="space-y-1 rounded-2xl bg-surface-2 p-4">
          {explained.is_vulgar ? <p className="font-semibold text-miss-ink">Attention : c’est vulgaire ou insultant.</p> : null}
          <p>{explained.meaning_fr}</p>
          <p>{explained.usage_fr}</p>
          <p>
            <span lang="en">{explained.example_en}</span> : {explained.example_fr}
          </p>
          <p className="text-sm text-ink-2">Explication proposée par l’IA, elle peut se tromper.</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <IconButton label="Réplique précédente" onClick={() => playCue(Math.max(0, index - 1))}>
          <ChevronLeft aria-hidden />
        </IconButton>
        <Button onClick={() => playCue(index)}>
          <RotateCcw className="size-5" aria-hidden /> Réécouter (R)
        </Button>
        <IconButton label="Réplique suivante" onClick={() => playCue(Math.min(cues.length - 1, index + 1))}>
          <ChevronRight aria-hidden />
        </IconButton>
        <Button variant={loop ? 'primary' : 'secondary'} aria-pressed={loop} onClick={() => setLoop(!loop)}>
          <Repeat className="size-5" aria-hidden /> Boucle
        </Button>
        <Button variant={slow ? 'primary' : 'secondary'} aria-pressed={slow} onClick={() => setSlow(!slow)}>
          <Turtle className="size-5" aria-hidden /> 0,75
        </Button>
        <Button variant="ghost" onClick={() => cue && void explain(cue.text)}>
          <Lightbulb className="size-5" aria-hidden /> Explique-moi la réplique
        </Button>
        <Button variant="ghost" disabled={kept.has(index)} onClick={() => void keep()}>
          <BookmarkPlus className="size-5" aria-hidden /> {kept.has(index) ? 'Gardée' : 'Garder cette réplique'}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-ink-2">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={lineByLine} onChange={(event) => setLineByLine(event.target.checked)} /> Phrase par phrase
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={blur} onChange={(event) => setBlur(event.target.checked)} /> Flou jusqu’au survol
        </label>
        <span>Sous-titres :</span>
        {SUBS.map((option) => (
          <label key={option.id} className="inline-flex items-center gap-1">
            <input type="radio" name="subs" checked={subs === option.id} onChange={() => setSubs(option.id)} /> {option.label}
          </label>
        ))}
      </div>
      <p className="text-sm text-ink-2">
        Réplique {index + 1} sur {cues.length}. Le bonus ne change pas ton pourcentage, mais ton oreille te dit merci.
      </p>
    </div>
  )
}

/** A line kept from a series (review card): replays its clip while the video is still on the disk. */
export function SeriesClip({ source }: { source: string }) {
  const [, id = '', start = '0', end = '0'] = source.split(':')
  const [exists, setExists] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    void window.tehna?.series
      .exists(id)
      .then(setExists)
      .catch(() => setExists(false))
  }, [id])
  if (!exists) return null
  return (
    <div className="mb-6 space-y-2" data-testid="series-clip">
      <video
        ref={video}
        src={`media://local/series/${id}`}
        className="max-h-48 rounded-2xl bg-ink"
        onTimeUpdate={(event) => {
          if (event.currentTarget.currentTime >= Number(end)) event.currentTarget.pause()
        }}
      />
      <Button
        variant="secondary"
        onClick={() => {
          if (!video.current) return
          video.current.currentTime = Number(start)
          void video.current.play().catch(() => {})
        }}
      >
        <Film className="size-5" aria-hidden /> Revoir l’extrait de la série
      </Button>
    </div>
  )
}

export function SeriesScreen() {
  const navigate = useNavigate()
  const passedSteps = useApp((state) => state.passedSteps)
  const [open, setOpen] = useState<MediaItem | null>(null)
  if (passedSteps < SERIES_FROM_STEPS) return <Navigate to="/" replace />
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-line bg-bg px-6 py-4">
        <IconButton label={open ? 'Retour à tes épisodes' : 'Retour à l’accueil'} onClick={() => (open ? setOpen(null) : navigate('/'))}>
          <ArrowLeft aria-hidden />
        </IconButton>
        <h1 className="font-display text-3xl font-bold">Bonus séries</h1>
        {open ? <p className="ml-auto truncate text-ink-2">{open.name}</p> : null}
      </header>
      <main className="mx-auto max-w-3xl px-6 py-8">{open ? <Player key={open.id} item={open} /> : <Library onOpen={setOpen} />}</main>
    </div>
  )
}
