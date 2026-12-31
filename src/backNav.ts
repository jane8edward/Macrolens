import { useEffect, useRef } from 'react'

type Handler = () => void
type Entry = { id: number; run: Handler }

let nextId = 1
const stack: Entry[] = []

export function registerBackHandler(run: Handler): () => void {
  const id = nextId++
  stack.push({ id, run })
  return () => {
    const idx = stack.findIndex(item => item.id === id)
    if (idx !== -1) stack.splice(idx, 1)
  }
}

export function handleNativeBack(): boolean {
  const top = stack[stack.length - 1]
  if (!top) return false
  top.run()
  return true
}

declare global {
  interface Window {
    __handleNativeBack?: () => boolean
  }
}

if (typeof window !== 'undefined') {
  window.__handleNativeBack = handleNativeBack
}

export function useBackHandler(active: boolean, onBack: Handler) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => {
    if (!active) return
    return registerBackHandler(() => latest.current())
  }, [active])
}
