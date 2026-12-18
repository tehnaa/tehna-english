import { app, ipcMain, Menu, Notification, Tray, type BrowserWindow } from 'electron'
import type { ReminderConfig } from '../preload/api.ts'
import { dueReminder, type LogLevel } from './shared.ts'

// Daily reminders (section 8.13): Windows notifications at 19:00 and 21:30 when the day's session
// is not done, an icon in the notification area, and the start with Windows (hidden in the tray).
// The renderer sends the settings and the day of the last session; the main process keeps time.

/** Started by Windows at login: no window until the learner clicks the tray icon or a reminder. */
export const startedHidden = process.argv.includes('--hidden')

/** Tests keep the normal close: no tray, no hidden window. */
const TESTING = Boolean(process.env.TEHNA_USER_DATA)

export function registerReminders(getWindow: () => BrowserWindow | null, log: (level: LogLevel, scope: string, ...parts: unknown[]) => void) {
  let config: ReminderConfig = { enabled: false, times: [], doneOn: null, startAtLogin: false, goalMin: 10 }
  let tray: Tray | null = null
  let quitting = false
  const shown = new Set<string>()

  const show = () => {
    const win = getWindow()
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  const updateTray = async () => {
    const wanted = !TESTING && (config.enabled || config.startAtLogin)
    if (wanted && !tray) {
      tray = new Tray(await app.getFileIcon(process.execPath, { size: 'small' }))
      tray.setToolTip('Tehna English')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Ouvrir Tehna English', click: show },
          { type: 'separator' },
          {
            label: 'Quitter',
            click: () => {
              quitting = true
              app.quit()
            },
          },
        ]),
      )
      tray.on('click', show)
    } else if (!wanted && tray) {
      tray.destroy()
      tray = null
    }
  }

  ipcMain.handle('reminders:configure', async (_event, next: ReminderConfig) => {
    config = next
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: config.startAtLogin, args: ['--hidden'] })
    await updateTray()
  })

  setInterval(() => {
    const key = dueReminder(config, new Date(), shown)
    if (!key || !Notification.isSupported()) return
    shown.add(key)
    const notification = new Notification({ title: 'Tehna English', body: `Ta séance du jour t’attend. ${config.goalMin} minutes, et c’est fait. On y va ?` })
    notification.on('click', show)
    notification.show()
    log('info', 'reminders', `Rappel ${key}`)
  }, 30_000)

  app.on('before-quit', () => {
    quitting = true
  })

  return {
    /** Closing the window keeps the app in the tray while it has something to do there. */
    attach(win: BrowserWindow) {
      win.on('close', (event) => {
        if (quitting || !tray) return
        event.preventDefault()
        win.hide()
      })
    },
  }
}
