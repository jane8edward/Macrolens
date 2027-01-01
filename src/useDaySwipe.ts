import { useLayoutEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { shiftDay } from './nutrition'
import { dragOffset, settleTime, velocity, willTurn, type Sample } from './swipeMotion'

type Drag={
  id:number; x:number; y:number; width:number; base:number; locked:boolean; samples:Sample[]
}
type Settle={animation:Animation; end:number; date:string}
const translate=(x:number)=>'translate3d('+x+'px,0,0)'

export function useDaySwipe(day:string,today:string,select:(value:string)=>void,disabled:boolean) {
  const track=useRef<HTMLDivElement>(null)
  const [preview,setPreview]=useState(false)
  const drag=useRef<Drag|null>(null)
  const pending=useRef<Settle|null>(null)
  const blockClick=useRef(false)

  useLayoutEffect(()=>{
    const el=track.current
    function reset() {
      pending.current?.animation.cancel()
      pending.current=null
      drag.current=null
      if(el) {
        el.style.transform=''
        el.style.willChange=''
        el.style.removeProperty('--preview-top')
      }
    }
    function interrupt() { reset();setPreview(false) }
    if(disabled) interrupt()
    window.addEventListener('blur',interrupt)
    window.addEventListener('resize',interrupt)
    return ()=>{
      window.removeEventListener('blur',interrupt)
      window.removeEventListener('resize',interrupt)
      reset()
    }
  },[disabled])

  function allowed(dx:number) {
    return dx>0 ? day>'0001-01-01' : day<today
  }

  function settle(from:Drag,dx:number,speed:number,commit:boolean) {
    const el=track.current!
    const end=commit ? Math.sign(dx)*from.width : 0
    const date=commit ? shiftDay(day,end>0?-1:1) : day
    function finish() {
      pending.current?.animation.cancel()
      pending.current=null
      el.style.transform=''
      el.style.willChange=''
      el.style.removeProperty('--preview-top')
      // Reuse the incoming keyed panel. Recenter it and publish its date in one paint.
      flushSync(()=>{
        setPreview(false)
        if(commit) select(date)
      })
    }
    const distance=Math.abs(end-dx)
    if(distance<1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish()
    const animation=el.animate([{transform:translate(dx)},{transform:translate(end)}],{
      duration:settleTime(distance,from.width,speed),easing:'cubic-bezier(.22,.72,.25,1)',fill:'forwards'
    })
    pending.current={animation,end,date}
    animation.onfinish=()=>{if(pending.current?.animation===animation) finish()}
  }

  function cancel() {
    const from=drag.current
    drag.current=null
    if(!from?.locked || !track.current) return
    settle(from,new DOMMatrixReadOnly(getComputedStyle(track.current).transform).m41,0,false)
  }
  function onPointerDown(e:PointerEvent<HTMLElement>) {
    if(!e.isPrimary) return cancel()
    const el=track.current
    if(!el || disabled || e.button!==0 || (e.target as Element).closest('dialog')) return
    const motion=pending.current
    let base=0
    blockClick.current=!!motion
    // A second swipe can take over the compositor animation without snapping back.
    if(motion) {
      base=new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
      motion.animation.cancel()
      pending.current=null
      if(motion.end && Math.abs(base)>Math.abs(motion.end)/2) {
        base-=motion.end
        el.style.setProperty('--preview-top','0px')
        flushSync(()=>select(motion.date))
      }
      el.style.transform=translate(base)
    }
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,width:el.clientWidth,
      base,locked:!!motion,samples:[{x:e.clientX,t:e.timeStamp}]}
  }

  function onPointerMove(e:PointerEvent<HTMLElement>) {
    const from=drag.current
    const el=track.current
    if(!from || !el || from.id!==e.pointerId) return
    const dx=e.clientX-from.x, dy=e.clientY-from.y
    if(!from.locked) {
      if(Math.max(Math.abs(dx),Math.abs(dy))<6) return
      if(Math.abs(dx)<Math.abs(dy)*1.25) return cancel()
      blockClick.current=from.locked=true
      el.style.setProperty('--preview-top',Math.max(0,window.scrollY)+'px')
      el.style.willChange='transform'
      // Mount adjacent panels once, before the first displaced frame can paint.
      flushSync(()=>setPreview(true))
    }
    if(!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId)
    velocity(from.samples,e.clientX,e.timeStamp)
    const offset=dx+from.base
    // Pointer moves only write a single transform. No state updates or layout reads per frame.
    el.style.transform=translate(dragOffset(offset,from.width,allowed(offset)))
  }

  function onPointerUp(e:PointerEvent<HTMLElement>) {
    const from=drag.current
    if(!from || from.id!==e.pointerId) return
    drag.current=null
    if(!from.locked || !track.current) return
    const dx=e.clientX-from.x+from.base
    const speed=velocity(from.samples,e.clientX,e.timeStamp)
    settle(from,dragOffset(dx,from.width,allowed(dx)),speed,allowed(dx) && willTurn(dx,from.width,speed))
  }

  function onClickCapture(e:MouseEvent<HTMLElement>) {
    if(blockClick.current && e.detail>0) {
      e.preventDefault()
      e.stopPropagation()
    }
    blockClick.current=false
  }
  const targetDay=()=>pending.current?.date ?? day
  return {track,preview,targetDay,handlers:{onPointerDown,onPointerMove,onPointerUp,onPointerCancel:cancel,onClickCapture}}
}
