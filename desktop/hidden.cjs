// Entry point of the TEST build only (`pnpm app:mac --test`): the same main.cjs
// with its windows never shown, so the tests do not disturb whoever is using the
// Mac. The normal app does not contain this file.
const electron = require('electron')
const Module = require('node:module')

const BrowserWindow = new Proxy(electron.BrowserWindow, {
  construct: (Window, [options]) =>
    new Window({
      ...options,
      show: false,
      webPreferences: { ...options.webPreferences, backgroundThrottling: false },
    }),
})
const quiet = Object.create(electron, { BrowserWindow: { value: BrowserWindow } })
const load = Module._load
Module._load = (name, ...rest) => (name === 'electron' ? quiet : load(name, ...rest))

// Electron would open an error dialog.
process.on('uncaughtException', (error) => {
  console.error(error)
  process.exit(1)
})
require('./main.cjs')
