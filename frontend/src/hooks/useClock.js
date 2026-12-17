import { useSyncExternalStore } from 'react'

const listeners = new Set()
let currentTime = 0
let intervalId = null

function subscribe(listener) {
  listeners.add(listener)
  currentTime = Date.now()

  if (intervalId === null) {
    intervalId = window.setInterval(() => {
      currentTime = Date.now()
      for (const subscriber of listeners) subscriber()
    }, 1000)
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && intervalId !== null) {
      window.clearInterval(intervalId)
      intervalId = null
    }
  }
}

function getSnapshot() {
  return currentTime
}

export default function useClock() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
