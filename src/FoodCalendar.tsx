import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useBackHandler } from './backNav'
import { db } from './db'
import { monthDays, shiftMonth } from './calendarDates'
import { fmt, shiftDay } from './nutrition'
import { reached } from './goals'

type Props = {
  proteinGoal?:number
  today:string
  day:string
  onDay:(value:string)=>void
}

function Month({today,day,onDay,proteinGoal,close}:Props & {close:()=>void}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [cursor,setCursor] = useState(day)
  useEffect(()=>{
    const el = modal.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useBackHandler(true, close)
  const month = cursor.slice(0,7)
  const {leading,days} = monthDays(month)
  const protein = useLiveQuery(()=>db.monthProtein(month).catch(()=>null),[month])
  return <dialog ref={modal} className="calendar-sheet" aria-label="饮食日历"
    onCancel={e=>{ e.preventDefault(); close() }}
    onClick={e=>{ if(e.target===modal.current)close() }}>
    <section className="month" aria-label="月历">
      <div className="month-head">
        <button aria-label="上个月" disabled={month==='0001-01'} onClick={()=>setCursor(shiftMonth(cursor,-1,today))}><ChevronLeft size={18}/></button>
        <h2 aria-live="polite">{month.slice(0,4)}年{Number(month.slice(5))}月</h2>
        <button aria-label="下个月" disabled={month>=today.slice(0,7)} onClick={()=>setCursor(shiftMonth(cursor,1,today))}><ChevronRight size={18}/></button>
        <button className="dismiss" aria-label="关闭日历" onClick={close}><X size={18}/></button>
      </div>
      <div className="week" aria-hidden="true">
        {Array.from('一二三四五六日').map(d=><span key={d}>{d}</span>)}
      </div>
      <div className="month-grid">
        {days.map((date,i)=>{
          const value = protein?.get(date)
          const grams = value === undefined ? '' : fmt(value)
          const hit = value!==undefined && reached(value,proteinGoal)
          return <button key={date} style={i === 0 ? {gridColumnStart:leading+1} : undefined}
            disabled={date > today} aria-pressed={date===day}
            aria-current={date===today ? 'date' : undefined}
            aria-label={date + (grams ? ' 蛋白质 ' + grams + ' 克' : '') + (hit?' 已达标':'')}
            className={hit?'recorded hit':grams ? 'recorded' : ''}
            onClick={()=>onDay(date)}>
            <b>{i+1}</b>
            <small className={grams.length>5?'dense':''}>{grams}</small>
          </button>
        })}
      </div>
      <div className="month-footer">
        {protein===null ? <p role="alert">无法读取本月记录，请稍后重试。</p> :
          <div className="month-key">
            <span>蛋白质 (g)</span>
            {proteinGoal && <span className="hit-key">达标 ≥ {proteinGoal} g</span>}
            <small>本月已记录 {protein?.size ?? '…'} 天</small>
          </div>}
        <button className="today" onClick={()=>onDay(today)}>回到今天</button>
      </div>
    </section>
  </dialog>
}

export function Calendar(props:Props) {
  const {day,today,onDay} = props
  const [open,setOpen] = useState(false)
  const year = day.slice(0,4)
  const label = day===today ? '今日' :
    (year===today.slice(0,4) ? '' : year+'年') + Number(day.slice(5,7))+'月'+Number(day.slice(8))+'日'
  return <div className="date-bar">
    <button aria-label="前一天" disabled={day==='0001-01-01'} onClick={()=>onDay(shiftDay(day,-1))}><ChevronLeft size={18}/></button>
    <button className="date-picker" aria-haspopup="dialog" aria-expanded={open} aria-label="日历" onClick={()=>setOpen(true)}>
      <time dateTime={day} aria-live="polite">{label}</time>
    </button>
    <button aria-label="后一天" disabled={day>=today} onClick={()=>onDay(shiftDay(day,1))}><ChevronRight size={18}/></button>
    {open && <Month {...props} close={()=>setOpen(false)} onDay={date=>{setOpen(false);onDay(date)}}/>}
  </div>
}
