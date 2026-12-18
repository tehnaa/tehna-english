import { ArrowLeft } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, Choice, Field, IconButton, inputClass } from '../../app/ui.tsx'
import { BackupError, exportDatabase, importDatabase, parseBackup } from '../../data/backup.ts'
import { db } from '../../data/db.ts'
import { currentProfile, gpuCheckFor, pcInfoText, useEngines } from '../../engines/engines.ts'
import { runGpuCheck } from '../../engines/gpuCheck.ts'
import { packsOf } from '../../engines/profile.ts'
import { speak } from '../../engines/tts.ts'
import { EnginesSetup } from '../onboarding/EnginesSetup.tsx'
import { MicPicker } from '../onboarding/MicPicker.tsx'
import { GENDER_OPTIONS } from '../onboarding/OnboardingScreen.tsx'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 rounded-3xl bg-surface-2 p-6">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {children}
    </section>
  )
}

export function SettingsScreen() {
  const navigate = useNavigate()
  const profile = useApp((state) => state.profile)
  const settings = useApp((state) => state.settings)
  const updateProfile = useApp((state) => state.updateProfile)
  const updateSettings = useApp((state) => state.updateSettings)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-line bg-bg px-6 py-4">
        <IconButton label="Retour à l’accueil" onClick={() => navigate('/')}>
          <ArrowLeft aria-hidden />
        </IconButton>
        <h1 className="font-display text-3xl font-bold">Réglages</h1>
      </header>

      <main className="mx-auto max-w-2xl space-y-8 px-6 py-8">
        <Section title="Toi">
          <Field label="Prénom">
            <input
              className={inputClass}
              defaultValue={profile.firstName}
              maxLength={30}
              onBlur={(event) => {
                const firstName = event.target.value.trim()
                // An emptied field keeps the name it had: lessons and dialogues need one.
                if (firstName) void updateProfile({ firstName })
                else event.target.value = profile.firstName
              }}
            />
          </Field>
          <div>
            <p className="font-semibold">On te parle au masculin ou au féminin ?</p>
            <p className="mb-2 text-ink-2">Les leçons et le prof s’adaptent : « Tu es prêt ? » ou « Tu es prête ? »</p>
            <Choice label="Masculin ou féminin" value={profile.gender} options={GENDER_OPTIONS} onChange={(gender) => void updateProfile({ gender })} />
          </div>
          <div>
            <p className="mb-2 font-semibold">Objectif par jour</p>
            <Choice
              label="Objectif par jour"
              value={profile.dailyGoalMin}
              options={[10, 15, 20, 30].map((minutes) => ({ value: minutes, label: `${minutes} min` }))}
              onChange={(minutes) => void updateProfile({ dailyGoalMin: minutes })}
            />
          </div>
        </Section>

        <Section title="Aide en français">
          <p className="text-ink-2">
            Auto : beaucoup de français au début, puis de moins en moins quand ton niveau monte.
          </p>
          <Choice
            label="Aide en français"
            value={profile.frenchHelp}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'plus', label: 'Plus d’aide' },
              { value: 'moins', label: 'Moins d’aide' },
            ]}
            onChange={(frenchHelp) => void updateProfile({ frenchHelp })}
          />
        </Section>

        <Section title="Apparence">
          <div>
            <p className="mb-2 font-semibold">Thème</p>
            <Choice
              label="Thème"
              value={settings.theme}
              options={[
                { value: 'light', label: 'Clair' },
                { value: 'dark', label: 'Sombre' },
              ]}
              onChange={(theme) => void updateSettings({ theme })}
            />
          </div>
          <div>
            <p className="mb-2 font-semibold">Taille du texte</p>
            <Choice
              label="Taille du texte"
              value={settings.textSize}
              options={[
                { value: 'normal', label: 'Normale' },
                { value: 'large', label: 'Grande' },
                { value: 'xlarge', label: 'Très grande' },
              ]}
              onChange={(textSize) => void updateSettings({ textSize })}
            />
          </div>
        </Section>

        <Section title="Ton micro">
          <MicPicker />
        </Section>

        <Section title="Les voix">
          <div>
            <p className="mb-2 font-semibold">Accent de la voix qui lit</p>
            <Choice
              label="Accent de la voix"
              value={settings.voiceAccent}
              options={[
                { value: 'us', label: 'Nord-américain' },
                { value: 'gb', label: 'Britannique' },
              ]}
              onChange={(voiceAccent) => void updateSettings({ voiceAccent })}
            />
          </div>
          <div>
            <p className="mb-2 font-semibold">Voix</p>
            <Choice
              label="Voix"
              value={settings.voiceGender}
              options={[
                { value: 'f', label: 'Femme' },
                { value: 'm', label: 'Homme' },
              ]}
              onChange={(voiceGender) => void updateSettings({ voiceGender })}
            />
          </div>
          <div>
            <p className="mb-2 font-semibold">Vitesse par défaut</p>
            <Choice
              label="Vitesse par défaut"
              value={settings.voiceSpeed}
              options={[
                { value: 0.8, label: 'Lente' },
                { value: 0.9, label: 'Un peu lente' },
                { value: 1, label: 'Normale' },
                { value: 1.1, label: 'Rapide' },
              ]}
              onChange={(voiceSpeed) => void updateSettings({ voiceSpeed })}
            />
          </div>
          <p className="text-ink-2">Les personnages gardent leur propre voix. Kokoro a des accents américains et britanniques. Les vrais accents arrivent avec les podcasts, à partir du niveau A2.</p>
        </Section>

        <Section title="Rappels">
          <Choice
            label="Rappels quotidiens"
            value={settings.remindersEnabled ? 'on' : 'off'}
            options={[
              { value: 'on', label: 'Oui, rappelle-moi' },
              { value: 'off', label: 'Non merci' },
            ]}
            onChange={(value) => void updateSettings({ remindersEnabled: value === 'on' })}
          />
          {settings.remindersEnabled ? (
            <div className="flex flex-wrap gap-6">
              <Field label="Premier rappel">
                <input type="time" className={inputClass} defaultValue={settings.reminderFirst} onChange={(event) => event.target.value && void updateSettings({ reminderFirst: event.target.value })} />
              </Field>
              <Field label="Deuxième rappel">
                <input type="time" className={inputClass} defaultValue={settings.reminderSecond} onChange={(event) => event.target.value && void updateSettings({ reminderSecond: event.target.value })} />
              </Field>
            </div>
          ) : null}
          <p className="text-ink-2">Un rappel ne s’affiche que si ta séance du jour n’est pas encore faite.</p>
          <div>
            <p className="mb-2 font-semibold">Lancer l’appli au démarrage de Windows</p>
            <Choice
              label="Lancement au démarrage"
              value={settings.launchAtStartup ? 'on' : 'off'}
              options={[
                { value: 'on', label: 'Oui, discrètement' },
                { value: 'off', label: 'Non' },
              ]}
              onChange={(value) => void updateSettings({ launchAtStartup: value === 'on' })}
            />
            <p className="mt-2 text-ink-2">L’appli attend alors en bas à droite, près de l’heure, pour pouvoir te rappeler ta séance.</p>
          </div>
        </Section>

        <Section title="Les moteurs">
          <p className="text-ink-2">
            Auto choisit selon ton PC. Léger va plus vite sur un petit PC, Puissant comprend mieux mais demande plus.
          </p>
          <Choice
            label="Puissance des moteurs"
            value={settings.engineTier}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'low', label: 'Léger' },
              { value: 'mid', label: 'Moyen' },
              { value: 'high', label: 'Puissant' },
            ]}
            onChange={(engineTier) => void updateSettings({ engineTier }).then(() => useEngines.getState().init())}
          />
          <div>
            <p className="mb-2 font-semibold">Mode mains libres en conversation</p>
            <Choice
              label="Mode mains libres"
              value={settings.handsFree ? 'on' : 'off'}
              options={[
                { value: 'off', label: 'Non, j’appuie pour parler' },
                { value: 'on', label: 'Oui, l’appli m’écoute' },
              ]}
              onChange={(value) => void updateSettings({ handsFree: value === 'on' })}
            />
          </div>
          <EngineDevice />
          <TutorModel />
          <EnginesSetup repair />
          <Button variant="secondary" onClick={() => navigate('/diagnostic')}>
            Tout marche ?
          </Button>
          <CopyPcInfo />
        </Section>

        <BackupSection />
        <ResetSection />
        <CreditsSection />
      </main>
    </div>
  )
}

/** Card or processor for the voice and the listening, and « Tester la voix ». */
function EngineDevice() {
  const engineDevice = useApp((state) => state.settings.engineDevice)
  const updateSettings = useApp((state) => state.updateSettings)
  const [testing, setTesting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function change(value: typeof engineDevice) {
    const before = await currentProfile()
    await updateSettings({ engineDevice: value })
    const after = await useEngines.getState().init()
    if (after.tts.device !== before.tts.device) await window.tehna?.audioCache.clear()
    await window.tehna?.models.download(packsOf(after))
    setMessage(null)
  }

  async function test() {
    setTesting(true)
    setMessage(null)
    try {
      const report = await runGpuCheck()
      const { settings } = useApp.getState()
      const check = gpuCheckFor(settings, useEngines.getState().probe)
      const profile = await currentProfile()
      const garbled = check && (!check.tts || check.stt === false)
      const engines = check && !check.tts && check.stt === false ? 'la voix et l’écoute' : check && !check.tts ? 'la voix' : 'l’écoute'
      setMessage(
        !report
          ? `Ta voix passe par ${profile.tts.device === 'webgpu' ? 'la carte graphique' : 'le processeur'}. Écoute la phrase.`
          : !garbled
            ? 'Ta carte graphique fait bien parler la voix. Écoute la phrase.'
            : settings.engineDevice === 'webgpu'
              ? `Ta carte graphique déforme ${engines}. Choisis « Auto » ou « Processeur ».`
              : `Ta carte graphique déforme ${engines} : l’appli passe par le processeur. Écoute la phrase.`,
      )
      await speak('Hello! This is your English voice. Can you hear me well?')
    } catch (error) {
      setMessage(`Le test n’a pas pu se faire : ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold">Voix et écoute : carte graphique ou processeur</p>
        <p className="mb-2 text-ink-2">Auto teste ta carte graphique et choisit seul. Si la voix fait du bruit, choisis « Processeur ».</p>
        <Choice
          label="Carte graphique ou processeur"
          value={engineDevice}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'webgpu', label: 'Carte graphique' },
            { value: 'wasm', label: 'Processeur' },
          ]}
          onChange={(value) => void change(value)}
        />
      </div>
      <Button variant="secondary" onClick={() => void test()} disabled={testing}>
        {testing ? 'Test en cours (une minute au plus)…' : 'Tester la voix'}
      </Button>
      {message ? (
        <p role="status" data-testid="voice-test">
          {message}
        </p>
      ) : null}
    </div>
  )
}

/** What a tester sends when something goes wrong: the PC and the engines, nothing personal. */
function CopyPcInfo() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        onClick={async () => {
          await window.tehna?.system.copyText(await pcInfoText())
          setCopied(true)
        }}
      >
        {copied ? 'Infos copiées' : 'Copier les infos de mon PC'}
      </Button>
      <p className="text-ink-2">Pour signaler un souci : colle ce texte dans ton message. Il ne contient ni ton nom, ni tes fichiers.</p>
    </div>
  )
}

function BackupSection() {
  const load = useApp((state) => state.load)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState<{ text: string; date: string } | null>(null)

  async function exportNow() {
    const path = await window.tehna?.backup.exportTo(JSON.stringify(await exportDatabase()))
    setMessage(path ? `C’est sauvegardé dans ${path}` : null)
  }

  async function pickFile() {
    const text = await window.tehna?.backup.importFrom()
    if (!text) return
    try {
      const backup = parseBackup(text)
      setPending({ text, date: new Date(backup.exportedAt).toLocaleDateString('fr-FR') })
      setMessage(null)
    } catch (error) {
      setMessage(error instanceof BackupError ? error.message : 'Ce fichier ne se lit pas.')
    }
  }

  async function confirmImport() {
    if (!pending) return
    await importDatabase(parseBackup(pending.text))
    setPending(null)
    await load()
    setMessage('C’est fait : tes progrès de la sauvegarde sont de retour.')
  }

  return (
    <Section title="Sauvegarde">
      <p className="text-ink-2">L’appli fait une sauvegarde toute seule chaque semaine. Tu peux aussi en faire une maintenant.</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => void exportNow()}>
          Exporter mes progrès
        </Button>
        <Button variant="secondary" onClick={() => void pickFile()}>
          Importer une sauvegarde
        </Button>
      </div>
      {pending ? (
        <div className="space-y-3 rounded-2xl bg-almost p-4 text-almost-ink">
          <p>Cette sauvegarde date du {pending.date}. Elle va remplacer tes progrès actuels.</p>
          <div className="flex gap-3">
            <Button onClick={() => void confirmImport()}>Remplacer mes progrès</Button>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </Section>
  )
}

function ResetSection() {
  const [stage, setStage] = useState<0 | 1 | 2>(0)

  async function resetEverything() {
    // Safety net first: a fresh backup, in case the click was a mistake.
    await window.tehna?.backup.writeAuto(JSON.stringify(await exportDatabase()))
    await db.delete()
    window.location.hash = '#/'
    window.location.reload()
  }

  return (
    <Section title="Tout recommencer">
      {stage === 0 ? (
        <Button variant="ghost" onClick={() => setStage(1)}>
          Remettre à zéro
        </Button>
      ) : null}
      {stage === 1 ? (
        <div className="space-y-3">
          <p>Ça efface tout ton parcours. Une sauvegarde est faite juste avant, au cas où.</p>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => setStage(2)}>
              Continuer
            </Button>
            <Button variant="ghost" onClick={() => setStage(0)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : null}
      {stage === 2 ? (
        <div className="space-y-3">
          <p className="font-semibold">Dernière question : on efface vraiment tout ?</p>
          <div className="flex gap-3">
            <Button onClick={() => void resetEverything()}>Oui, tout effacer</Button>
            <Button variant="ghost" onClick={() => setStage(0)}>
              Non, je garde tout
            </Button>
          </div>
        </div>
      ) : null}
    </Section>
  )
}

/** What the app is built with, and under which licence (section 12, phase 12). */
const CREDITS: { name: string; what: string; licence: string }[] = [
  { name: 'New General Service List 1.2, par Browne, C., Culligan, B. et Phillips, J.', what: 'les mots les plus utiles', licence: 'CC BY-SA 4.0' },
  { name: 'New General Service List-Spoken 1.2, par Browne, C. et Culligan, B.', what: 'les mots les plus entendus à l’oral', licence: 'CC BY-SA 4.0' },
  { name: 'Kokoro-82M (hexgrad) et kokoro-js', what: 'les voix', licence: 'Apache 2.0' },
  { name: 'eSpeak NG, par le paquet phonemizer', what: 'la prononciation que lisent les voix', licence: 'GPL-3.0' },
  { name: 'Whisper (OpenAI), version ONNX de onnx-community', what: 'la reconnaissance de ta voix', licence: 'Apache 2.0' },
  { name: 'Opus-MT (Helsinki-NLP)', what: 'la traduction', licence: 'Apache 2.0' },
  { name: 'Silero VAD et @ricky0123/vad-web', what: 'le mode mains libres', licence: 'MIT et ISC' },
  { name: 'Ollama et Qwen3 (Alibaba)', what: 'le prof IA, sur ton PC', licence: 'MIT et Apache 2.0' },
  { name: 'Transformers.js (Hugging Face) et ONNX Runtime (Microsoft)', what: 'les modèles dans l’appli', licence: 'Apache 2.0 et MIT' },
  { name: 'ts-fsrs', what: 'la répétition espacée', licence: 'MIT' },
  { name: 'Dictionnaire de prononciation CMU', what: 'les indices de prononciation', licence: 'BSD (paquet ISC)' },
  { name: 'Electron, React, React Router, Zustand, Zod, Motion, Recharts', what: 'l’appli elle-même', licence: 'MIT' },
  { name: 'Dexie', what: 'tes progrès, gardés sur ton PC', licence: 'Apache 2.0' },
  { name: 'Lucide', what: 'les icônes', licence: 'ISC' },
  { name: 'Inter et Sora', what: 'les polices', licence: 'SIL Open Font License 1.1' },
  { name: 'Podcasts (All Ears English, Culips, Real English Conversations, VOA, BBC, NPR)', what: 'les vrais accents, écoutés depuis leurs flux publics', licence: 'droits de leurs auteurs, usage personnel' },
]

/** The tutor's model: automatic (by the PC's power) or one already downloaded in Ollama. */
function TutorModel() {
  const llmModel = useApp((state) => state.settings.llmModel)
  const updateSettings = useApp((state) => state.updateSettings)
  const [installed, setInstalled] = useState<string[]>([])
  useEffect(() => {
    void window.tehna?.ollama.status().then((status) => setInstalled(status.models.filter((name) => !name.includes('embed'))))
  }, [])
  if (!installed.length) return null
  return (
    <div>
      <p className="mb-2 font-semibold">Modèle du prof</p>
      <Choice
        label="Modèle du prof"
        value={llmModel ?? 'auto'}
        options={[{ value: 'auto', label: 'Auto' }, ...installed.map((name) => ({ value: name, label: name }))]}
        onChange={(value) => void updateSettings({ llmModel: value === 'auto' ? null : value }).then(() => useEngines.getState().init())}
      />
      <p className="mt-2 text-ink-2">Auto prend le modèle prévu pour ton PC. Un modèle plus petit répond plus vite, un plus gros parle mieux.</p>
    </div>
  )
}

function CreditsSection() {
  return (
    <Section title="Crédits et licences">
      <p className="text-ink-2">Tehna English est fait pour toi, avec ces outils libres. Merci à leurs auteurs. Les textes complets des licences sont dans le dossier de l’appli, avec NOTICE.md et le dossier « licenses ».</p>
      <ul className="space-y-2" data-testid="credits">
        {CREDITS.map((credit) => (
          <li key={credit.name}>
            <span className="font-semibold">{credit.name}</span> : {credit.what} <span className="text-ink-2">({credit.licence})</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
