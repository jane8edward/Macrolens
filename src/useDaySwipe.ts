import { useRef, type PointerEvent, type MouseEvent } from 'react'
import { shiftDay } from './nutrition'

type Start={ id:number; x:number; y:number; day:string }

export function useDaySwipe(day:string, today:string, select:(value:string)=>void) {
  const start=useRef<Start|null>(null)
  const dragged=useRef(false)
  function cancel() { start.current=null }
  function onPointerDown(e:PointerEvent<HTMLElement>) {
    dragged.current=false
    cancel()
    if(!e.isPrimary || e.button!==0 || (e.target as Element).closest('dialog')) return
    start.current={id:e.pointerId,x:e.clientX,y:e.clientY,day}
  }
  function onPointerMove(e:PointerEvent<HTMLElement>) {
    const from=start.current
    if(!from || from.id!==e.pointerId) return
    const dx=Math.abs(e.clientX-from.x), dy=Math.abs(e.clientY-from.y)
    // Give vertical scrolling priority, even if the finger later moves sideways.
    if(dy>10 && dy>=dx) return cancel()
    if(dx>12 && dx>dy*1.5) {
      dragged.current=true
      if(e.pointerType==='mouse' && !e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.setPointerCapture(e.pointerId)
    }
  }
  function onPointerUp(e:PointerEvent<HTMLElement>) {
    const from=start.current
    cancel()
    if(!from || from.id!==e.pointerId || from.day!==day) return
    const dx=e.clientX-from.x
    if(Math.abs(dx)<50 || Math.abs(dx)<Math.abs(e.clientY-from.y)*1.6) return
    dragged.current=true
    if(dx<0 ? day>=today : day<='0001-01-01') return
    select(shiftDay(day,dx<0 ? 1 : -1))
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for(const panel of e.currentTarget.querySelectorAll('.dashboard,.meal-list,.empty-diary'))
        panel.animate([{transform:'translateX('+ (dx<0 ? 14 : -14) +'px)',opacity:0.7},
          {transform:'none',opacity:1}],{duration:180,easing:'ease-out'})
    }
  }
  // Swiping across a date button, a meal or a disclosure must not also activate it.
  function onClickCapture(e:MouseEvent<HTMLElement>) {
    if(dragged.current && e.detail>0) {
      e.preventDefault()
      e.stopPropagation()
    }
    dragged.current=false
  }
  return {onPointerDown,onPointerMove,onPointerUp,onPointerCancel:cancel,onClickCapture}
}
