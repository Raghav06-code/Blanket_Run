import { useCallback, useEffect, useRef, useState } from 'react'

export default function usePolling(load, intervalMs = 10_000) {
  const loadRef = useRef(load)
  const inFlightRef = useRef(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  useEffect(() => {
    loadRef.current = load
  }, [load])

  const refresh = useCallback(async () => {
    if (document.visibilityState === 'hidden') return null
    if (inFlightRef.current) return inFlightRef.current

    const pending = Promise.resolve()
      .then(() => loadRef.current())
      .then((nextData) => {
        setData(nextData)
        setError(null)
        setLastUpdated(Date.now())
        return nextData
      })
      .catch((nextError) => {
        setError(nextError)
        return null
      })
      .finally(() => {
        setLoading(false)
        inFlightRef.current = null
      })

    inFlightRef.current = pending
    return pending
  }, [])

  useEffect(() => {
    void refresh()

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') void refresh()
    }

    function refreshOnFocus() {
      if (document.visibilityState === 'visible') void refresh()
    }

    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshOnFocus)

    const timerId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, intervalMs)

    return () => {
      window.clearInterval(timerId)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshOnFocus)
    }
  }, [intervalMs, refresh])

  return { data, error, loading, lastUpdated, refresh }
}
