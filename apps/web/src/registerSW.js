import { registerSW as registerPWA } from 'virtual:pwa-register'

export function registerSW() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    registerPWA({ immediate: true })
  }
}
