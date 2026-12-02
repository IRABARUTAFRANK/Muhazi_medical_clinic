import { useEffect, useState } from 'react'

/** Seconds as "0:42" or "12:05": how long an operation has run. */
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The seconds an operation has run, counted while it is running; 0 otherwise. */
export function useElapsed(running: boolean) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return
    const start = Date.now()
    const id = window.setInterval(() => setSeconds(Math.round((Date.now() - start) / 1000)), 1000)
    return () => {
      window.clearInterval(id)
      setSeconds(0)
    }
  }, [running])
  return running ? seconds : 0
}
