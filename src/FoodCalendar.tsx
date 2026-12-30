import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { db } from './db'
import { monthDays, shiftMonth, validDay } from './calendarDates'
import { fmt, prettyDate, shiftDay } from './nutrition'
import { reached } from './goals'

type Props = {
  proteinGoal?:number
  today:string
  day:string
  expanded:boolean
  onDay:(value:string)=>void
  onExpand:(value:boolean)=>void
}

function Month({today,day,onDay,onExpand,proteinGoal}:Props) {
  const month = day.slice(0,7)
  const {leading,days} = monthDays(month)
  const protein = useLiveQuery(()=>db.monthProtein(month).catch(()=>null),[month])
  return <section className="month" aria-label="月历">
    <div className="month-head">
      <h2>{month.slice(0,4)}年{Number(month.slice(5))}月</h2>
      <button aria-label="上个月" disabled={month === '0001-01'} onClick={()=>onDay(shiftMonth(day,-1,today))}><ChevronLeft size={20}/></button>
      <button aria-label="下个月" disabled={month >= today.slice(0,7)} onClick={()=>onDay(shiftMonth(day,1,today))}><ChevronRight size={20}/></button>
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
          onClick={()=>{onDay(date);onExpand(false);window.scrollTo(0,0)}}>
          <b>{i+1}</b>
          <small className={grams.length>5?'dense':''}>{grams}</small>
        </button>
      })}
    </div>
    {protein===null ? <p role="alert">无法读取本月记录，请稍后重试。</p> :
      <div className="month-key"><span>蛋白质 (g)</span>
        {proteinGoal && <span className="hit-key">达标 ≥ {proteinGoal} g</span>}
        <span>本月已记录 {protein?.size ?? '…'} 天</span></div>}
  </section>
}

export function Calendar(props:Props) {
  const {day,today,expanded,onDay,onExpand} = props
  return <>
    <header>
      {expanded ? <h1>饮食日历</h1> :
        <button className="back-month" onClick={()=>{onExpand(true);window.scrollTo(0,0)}}><ChevronLeft size={21}/>返回月历</button>}
      <button className="today" onClick={()=>onDay(today)} disabled={day===today}>回到今天</button>
    </header>
    {expanded && <Month {...props}/>}
    <div className="date-bar">
      <button aria-label="前一天" disabled={day==='0001-01-01'} onClick={()=>onDay(shiftDay(day,-1))}><ChevronLeft size={19}/></button>
      <label><CalendarDays size={17}/>{day.slice(0,4)}年{prettyDate(day)}<ChevronDown size={14}/>
        <input type="date" aria-label="选择日期" value={day} min="0001-01-01" max={today} onChange={e=>{
          if (validDay(e.target.value,today)) onDay(e.target.value)
        }}/>
      </label>
      <button aria-label="后一天" disabled={day>=today} onClick={()=>onDay(shiftDay(day,1))}><ChevronRight size={19}/></button>
    </div>
  </>
}
