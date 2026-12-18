import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, Choice, Field, inputClass } from '../../app/ui.tsx'
import type { Gender } from '../../content/learner.ts'
import { ensurePath } from '../../data/db.ts'
import { EnginesSetup } from './EnginesSetup.tsx'
import { MicTest } from './MicTest.tsx'
import { MicPicker } from './MicPicker.tsx'

/** Shared with the settings, where both answers can be changed. */
export const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: 'm', label: 'Au masculin' },
  { value: 'f', label: 'Au féminin' },
]

const STAGES = ['welcome', 'mic', 'engines', 'go'] as const
type Stage = (typeof STAGES)[number]

export function OnboardingScreen() {
  const [stage, setStage] = useState<Stage>('welcome')
  const index = STAGES.indexOf(stage)
  const next = () => setStage(STAGES[Math.min(index + 1, STAGES.length - 1)])

  return (
    <div className="flex min-h-screen flex-col px-8 py-8">
      <ol className="flex justify-center gap-2" aria-label={`Écran ${index + 1} sur ${STAGES.length}`}>
        {STAGES.map((s, i) => (
          <li key={s} className={`h-2 w-10 rounded-full ${i <= index ? 'bg-primary' : 'bg-line'}`} />
        ))}
      </ol>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-8">
        {stage === 'welcome' ? <Welcome onNext={next} /> : null}
        {stage === 'mic' ? <MicStage onNext={next} /> : null}
        {stage === 'engines' ? <EnginesStage onNext={next} /> : null}
        {stage === 'go' ? <GoStage /> : null}
      </main>
    </div>
  )
}

function Welcome({ onNext }: { onNext: () => void }) {
  const profile = useApp((state) => state.profile)
  const updateProfile = useApp((state) => state.updateProfile)
  const [firstName, setFirstName] = useState(profile.firstName)
  const [gender, setGender] = useState<Gender | null>(profile.gender)
  const [goal, setGoal] = useState(profile.dailyGoalMin)
  const name = firstName.trim()
  const ready = name !== '' && gender !== null

  async function submit() {
    if (!ready) return
    await updateProfile({ firstName: name, gender, dailyGoalMin: goal })
    onNext()
  }

  return (
    <form
      className="space-y-8"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div>
        <h1 className="font-display text-5xl font-bold">{name ? `Salut ${name} !` : 'Bienvenue !'}</h1>
        <p className="mt-4 max-w-xl text-xl text-balance text-ink-2">
          Ici, on apprend l’anglais étape par étape. <span className="whitespace-nowrap">10 minutes</span> par jour
          suffisent.
        </p>
      </div>
      <Field label="Comment tu t’appelles ?">
        <input
          className={inputClass}
          value={firstName}
          maxLength={30}
          autoComplete="given-name"
          onChange={(event) => setFirstName(event.target.value)}
        />
      </Field>
      <div>
        <p className="font-semibold">Tu préfères qu’on te parle au masculin ou au féminin ?</p>
        <p className="mb-2 text-ink-2">Par exemple : « Tu es prêt ? » ou « Tu es prête ? »</p>
        <Choice label="Masculin ou féminin" value={gender} options={GENDER_OPTIONS} onChange={setGender} />
      </div>
      <div>
        <p className="mb-2 font-semibold">Combien de temps par jour ?</p>
        <Choice
          label="Objectif par jour"
          value={goal}
          options={[10, 15, 20, 30].map((minutes) => ({ value: minutes, label: `${minutes} min` }))}
          onChange={setGoal}
        />
      </div>
      <Button type="submit" size="lg" disabled={!ready}>
        Suivant
      </Button>
    </form>
  )
}

function MicStage({ onNext }: { onNext: () => void }) {
  const [recorded, setRecorded] = useState(false)
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-4xl font-bold">On teste ton micro</h1>
        <p className="mt-3 text-xl text-ink-2">Appuie sur le micro, dis la phrase, puis appuie encore pour t’écouter.</p>
      </div>
      <MicPicker />
      <MicTest withTranscript onRecorded={() => setRecorded(true)} />
      <div className="flex flex-wrap items-center gap-4">
        <Button size="lg" onClick={onNext} disabled={!recorded}>
          Suivant
        </Button>
        {!recorded ? (
          <Button variant="ghost" onClick={onNext}>
            Je règle ça plus tard
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function EnginesStage({ onNext }: { onNext: () => void }) {
  const [ready, setReady] = useState(false)
  // Voice, listening, translation (tested on this PC) and the tutor are all required. Only the
  // automated tests (no Ollama, fake engines) go on without them.
  const testMode = useApp((state) => state.testMode)
  const canGoOn = ready || testMode
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-bold">On installe les moteurs</h1>
        <p className="mt-3 text-xl text-ink-2">
          La voix, l’écoute, la traduction et le prof tournent sur ton PC, sans internet ensuite.
        </p>
      </div>
      <EnginesSetup onReady={setReady} />
      <div className="flex flex-wrap items-center gap-4">
        <Button size="lg" onClick={onNext} disabled={!canGoOn}>
          Suivant
        </Button>
        <p className="text-ink-2">
          {canGoOn ? 'Tout est prêt.' : '« Suivant » s’active quand tout est « Prêt ». Garde l’appli ouverte.'}
        </p>
      </div>
    </div>
  )
}

function GoStage() {
  const navigate = useNavigate()
  const updateProfile = useApp((state) => state.updateProfile)
  const refreshProgress = useApp((state) => state.refreshProgress)

  async function start() {
    await ensurePath()
    await updateProfile({ onboardedAt: Date.now() })
    await refreshProgress()
    navigate('/etape')
  }

  return (
    <div className="space-y-6 text-center">
      <h1 className="font-display text-6xl font-extrabold text-primary">C’est parti !</h1>
      <p className="text-xl text-ink-2">Première étape : écouter, répéter, réussir. Ça prend trois minutes.</p>
      <Button size="lg" className="min-w-80" onClick={() => void start()}>
        Commencer l’étape 1
      </Button>
    </div>
  )
}
