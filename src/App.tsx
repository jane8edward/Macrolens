import { version } from '../package.json'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, Settings } from 'lucide-react'
import { useBackHandler } from './backNav'
import { db } from './db'
import { dailyTotal, dateKey, shiftDay,
  type Meal, type MealType, type Draft } from './nutrition'
import { useDaySwipe } from './useDaySwipe'
import { Calendar } from './FoodCalendar'
import { MealDock, MealList } from './MealActions'
import { Entry } from './Entry'
import { VisionSettings } from './VisionSettings'
import { GoalPanel } from './GoalPanel'
import { BackupPanel } from './BackupPanel'
import type { Goals } from './goals'
import { Summary } from './Summary'

function Preferences({ basis, setBasis, plan, demo }: {demo:()=>void;basis: Draft['basis']; setBasis: (value: Draft['basis']) => void;plan?:Goals|null}) {
  return <>
    {plan && <GoalPanel plan={plan}/>}
    <BackupPanel/>
    <VisionSettings demo={demo}/>
    <section className="panel">
      <h2>营养录入</h2>
      <p>默认按哪种方式填写营养值？</p>
      <div className="switches">
        {(['portion','100g'] as const).map(option => <button key={option}
          aria-pressed={option === basis} onClick={() => setBasis(option)}>
          {option === 'portion' ? '本份合计' : '每 100 克'}
        </button>)}
      </div>
      <p>蛋白质和碳水每克计 4 千卡，脂肪每克计 9 千卡。热量由应用自动换算。</p>
    </section>
    <p className="version"><img src="/icon.png" width="40" height="40" alt=""/>餐记 · {version}</p>
  </>
}

function useToday() {
  const [today, setToday] = useState(dateKey())
  useEffect(() => {
    const update = () => setToday(dateKey())
    const timer = setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update) }
  }, [])
  return today
}

export function App() {
  const today = useToday()
  const [settings,setSettings] = useState(false)
  // Follow local midnight while on today, but keep a deliberately selected past date.
  const [historyDay,setHistoryDay] = useState<string>()
  const day = historyDay && historyDay < today ? historyDay : today
  function selectDay(value:string) {
    setHistoryDay(value === today ? undefined : value)
    window.scrollTo(0,0)
  }
  const [entry, setEntry] = useState<{type: MealType; day: string; demo?:boolean}>()
  const [notice, setNotice] = useState<{text:string; deleted?:Meal}>()
  function notify(text:string,deleted?:Meal) { setNotice({text,deleted}) }
  async function undoDelete() {
    if (!notice?.deleted) return
    const removed = notice.deleted
    setNotice(undefined)
    try {
      await db.restore(removed)
      notify('记录已恢复')
    } catch { notify('恢复失败，请重试',removed) }
  }
  const [basis, setBasis] = useState<Draft['basis']>(() =>
    localStorage.getItem('meal-basis') === '100g' ? '100g' : 'portion')
  // The last live result already contains the next page during a one-day turn.
  // A calendar jump outside this window must never show another day's meals.
  const days = useLiveQuery(() => db.aroundDay(day,today).catch(() => null), [day,today])
  const meals = days===null ? null : days?.get(day)
  const {track,preview,targetDay,handlers}=useDaySwipe(day,today,selectDay,!!entry || settings)
  const plan = useLiveQuery(()=>db.goals().catch(()=>null))
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), notice.deleted ? 6500 : 2200)
    return () => clearTimeout(timeout)
  }, [notice])
  function showSettings(open:boolean) {
    setSettings(open)
    window.scrollTo(0,0)
  }
  useBackHandler(settings, () => showSettings(false))
  function openMeal(type: MealType) {
    const selected=targetDay()
    if(selected!==day) selectDay(selected)
    setNotice(undefined)
    setEntry({type,day:selected})
  }
  const toast = notice && <div className={'toast' + (notice.deleted ? ' undo' : '')} role="status">
    <Check size={18}/>{notice.text}
    {notice.deleted && <button type="button" onClick={undoDelete}>撤销</button>}
  </div>
  return <div className="shell">
    <main className={settings ? 'preferences' : 'diary'} {...(settings ? {} : handlers)}>
      <header className="topbar">
        {settings && <button aria-label="返回首页" onClick={()=>showSettings(false)}><ChevronLeft size={20}/></button>}
        <h1>{settings ? '设置' : '我的饮食'}</h1>
        {!settings && <button aria-label="设置" onClick={()=>showSettings(true)}><Settings size={17} strokeWidth={1.8}/></button>}
      </header>
      {plan===null && <p role="alert">无法读取目标，请检查浏览器本地存储权限。</p>}
      {settings ? <Preferences demo={()=>setEntry({type:'午餐',day,demo:true})} plan={plan} basis={basis} setBasis={value => {
        localStorage.setItem('meal-basis', value)
        setBasis(value)
      }}/> : <div className="day-window">
        <div className="day-track" ref={track}>
          {(preview ? [-1,0,1] : [0]).map(offset=>{
            if((offset<0 && day==='0001-01-01') || (offset>0 && day===today)) return null
            const date=offset ? shiftDay(day,offset) : day
            const records=days?.get(date)
            return <div key={date} className="day-panel" inert={!!offset} aria-hidden={offset ? true : undefined} data-offset={offset}>
              <div className="dashboard">
                <Calendar day={date} today={today} onDay={selectDay} proteinGoal={plan?.[plan.mode].protein}/>
                {days===null ? <p role="alert">无法读取本地数据，请允许浏览器存储网站数据后刷新。</p> :
                  !records ? <p role="status">正在读取记录…</p> :
                    <Summary totals={dailyTotal(records,date)} plan={plan ?? undefined} onGoals={()=>showSettings(true)}/>}
              </div>
              {records && <MealList meals={records} onOpen={openMeal}/>}
            </div>
          })}
        </div>
      </div>}
    </main>
    {!settings && meals && <MealDock onOpen={openMeal}/>}
    {entry && <Entry {...entry} records={meals?.filter(m => m.date===entry.day) ?? []} toast={toast} notify={notify}
      basis={basis} cancel={() => setEntry(undefined)}
      saved={(type,recordDay,updated) => {
        setEntry(undefined)
        if (recordDay !== day) selectDay(recordDay)
        notify(type + (updated ? '已更新' : '已保存'))
        window.scrollTo(0, 0)
      }}/>}
    {!entry && toast}
  </div>
}
