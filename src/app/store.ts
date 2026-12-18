import { create } from 'zustand'
import { db, defaultProfile, type Profile } from '../data/db.ts'
import { defaultSettings, settingsSchema, type Settings } from '../data/settings.ts'
import { isActiveDay } from '../features/progress/stats.ts'
import { dayKey } from '../lib/format.ts'
import { setLearner } from '../content/learner.ts'

/** The content, the answer checking and the tutor use the name and gender of the profile. */
const syncLearner = (profile: Profile) => setLearner({ name: profile.firstName, gender: profile.gender ?? 'm' })

/** Tells the main process the reminder settings and whether today's session is done. */
async function syncReminders(settings: Settings, goalMin: number) {
  const today = await db.sessions.where('date').equals(dayKey()).first()
  await window.tehna?.reminders.configure({
    enabled: settings.remindersEnabled,
    times: [settings.reminderFirst, settings.reminderSecond],
    doneOn: today && isActiveDay(today) ? today.date : null,
    startAtLogin: settings.launchAtStartup,
    goalMin,
  })
}

type AppState = {
  ready: boolean
  loadError: string | null
  profile: Profile
  settings: Settings
  passedSteps: number
  testMode: boolean
  load(): Promise<void>
  refreshProgress(): Promise<void>
  updateProfile(patch: Partial<Omit<Profile, 'id'>>): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<void>
}

export const useApp = create<AppState>()((set, get) => ({
  ready: false,
  loadError: null,
  profile: defaultProfile(),
  settings: defaultSettings,
  passedSteps: 0,
  testMode: false,

  async load() {
    try {
      const info = await window.tehna?.info()
      if (info?.testMode) set({ testMode: true })
      const stored = await db.profile.get('me')
      const profile = stored ?? defaultProfile()
      if (!stored) await db.profile.put(profile)
      const rows = await db.settings.toArray()
      const settings = settingsSchema.parse(Object.fromEntries(rows.map((row) => [row.key, row.value])))
      syncLearner(profile)
      set({ profile, settings, loadError: null })
      await get().refreshProgress()
      void syncReminders(settings, profile.dailyGoalMin).catch(() => {})
      set({ ready: true })
    } catch (error) {
      window.tehna?.log('error', 'store', String(error))
      set({ loadError: String(error) })
    }
  },

  async refreshProgress() {
    const passedSteps = await db.stepProgress.where('status').equals('passed').count()
    set({ passedSteps })
  },

  async updateProfile(patch) {
    const profile = { ...get().profile, ...patch }
    await db.profile.put(profile)
    syncLearner(profile)
    set({ profile })
    if (patch.dailyGoalMin !== undefined) void syncReminders(get().settings, profile.dailyGoalMin).catch(() => {})
  },

  async updateSettings(patch) {
    const settings = settingsSchema.parse({ ...get().settings, ...patch })
    await db.settings.bulkPut(
      Object.keys(patch).map((key) => ({ key, value: settings[key as keyof Settings] })),
    )
    set({ settings })
    void syncReminders(settings, get().profile.dailyGoalMin).catch(() => {})
  },
}))
