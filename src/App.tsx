import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Beef, CalendarDays, Calculator, Check, ChevronDown,
  Droplet, Flame, House, Settings, Wheat, ChevronRight,
} from 'lucide-react'
import { db } from './db'
import { dailyTotal, dateKey, fmt, prettyDate,
  type Meal, type MealType, type Nutrition, type Draft } from './nutrition'
import { Calendar } from './FoodCalendar'
import { MealList } from './MealActions'
import { Entry } from './Entry'
import { VisionSettings } from './VisionSettings'
import { GoalPanel } from './GoalPanel'
import { BackupPanel } from './BackupPanel'
import { difference, fields, labels, units, type Goals, type Target } from './goals'

const tabs = ['首页', '日历', '设置'] as const
type Tab = typeof tabs[number]
const navIcons = [House, CalendarDays, Settings]
const icons = {protein:Beef,carbs:Wheat,fat:Droplet,kcal:Flame}

function Meter({name,value,goal}:{name:Target;value:number;goal:number}) {
  return <div className={'meter meter-'+name} role="progressbar" aria-label={labels[name]+'进度'}
    aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(value,goal)}
    aria-valuetext={fmt(value)+' / '+goal+' '+units[name]}>
    <span style={{width:Math.min(100,value/goal*100)+'%'}}/>
  </div>
}

function Summary({ totals, today, compact, plan, onGoals }: {
  totals:Nutrition; today:boolean; compact:boolean; plan?:Goals; onGoals:()=>void
}) {
  const active = plan?.mode
  const profile = plan?.[plan.mode]
  const main = active==='减脂' ? 'kcal' : 'protein'
  const HeroIcon = icons[main]
  const value = totals[main]
  const target = profile?.[main]
  const hasTargets = fields.some(k=>profile?.[k])
  const others:Target[] = main==='kcal' ? ['protein','carbs','fat'] : ['carbs','fat','kcal']
  return <section className={'summary'+(plan?' daily-summary':'')} aria-label="营养汇总">
    <div className="hero">
      <div className="protein">
        <div className="flex items-center gap-2"><HeroIcon size={19}/>{compact ? '' : today ? '今日' : '当日'}{labels[main]}</div>
        <div className="amount" data-length={fmt(value).length}><strong>{fmt(value)}</strong> {units[main]}</div>
        {target && <>
          <Meter name={main} value={value} goal={target}/>
          <div className="goal-line">目标 {target} {units[main]} · {difference(value,target,main)}</div>
        </>}
        {plan && !target && <button className="goal-shortcut" onClick={onGoals}>设置{labels[main]}目标<ChevronRight size={14}/></button>}
      </div>
      {!compact && <img src="/bowl.png" alt="" width="144" height="144" />}
    </div>
    <div className="metrics">
      {others.map(key => {
        const Icon=icons[key]
        const goal=profile?.[key]
        return <div key={key}>
          <div className={'metric-title ' + key}><Icon size={16}/>{labels[key]}</div>
          <div className={fmt(totals[key]).length > 5 ? 'long-number' : ''}><b>{fmt(totals[key])}</b> {units[key]}</div>
          {goal ? <><Meter name={key} value={totals[key]} goal={goal}/><small>目标 {goal} {units[key]}</small></> :
            hasTargets && <small className="no-target">未设目标</small>}
        </div>
      })}
    </div>
    {plan && <button className="mode-tag" onClick={onGoals} aria-label="调整每日目标">{active}模式<ChevronRight size={13}/></button>}
  </section>
}

function Preferences({ basis, setBasis, plan }: {basis: Draft['basis']; setBasis: (value: Draft['basis']) => void;plan?:Goals|null}) {
  return <>
    <header><h1>设置</h1></header>
    {plan && <GoalPanel plan={plan}/>}
    <BackupPanel/>
    <VisionSettings/>
    <section className="panel">
      <h2><Calculator/>营养录入</h2>
      <p>默认按哪种方式填写营养值？每次记餐时也可以切换。</p>
      <div className="switches">
        {(['portion','100g'] as const).map(option => <button key={option}
          aria-pressed={option === basis} onClick={() => setBasis(option)}>
          {option === 'portion' ? '本份合计' : '每 100 克'}
        </button>)}
      </div>
      <p>蛋白质和碳水每克计 4 千卡，脂肪每克计 9 千卡。热量由应用自动换算。</p>
    </section>
    <p className="version">肌食记 · 0.5.0</p>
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
  const [tab, setTab] = useState<Tab>('首页')
  const [date, setDate] = useState(today)
  const [expanded,setExpanded] = useState(true)
  const [entry, setEntry] = useState<{type: MealType; day: string}>()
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
  const day = tab === '首页' ? today : date
  const meals = useLiveQuery(() => db.forDay(day).catch(() => null), [day])
  const plan = useLiveQuery(()=>db.goals().catch(()=>null))
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), notice.deleted ? 6500 : 2200)
    return () => clearTimeout(timeout)
  }, [notice])
  function go(next: Tab) {
    if (next === '日历') {
      if (tab !== '日历') setDate(today)
      setExpanded(true)
    }
    setTab(next)
    window.scrollTo(0, 0)
  }
  function openMeal(type: MealType) {
    setNotice(undefined)
    setEntry({type, day})
  }
  const toast = notice && <div className={'toast' + (notice.deleted ? ' undo' : '')} role="status">
    <Check size={18}/>{notice.text}
    {notice.deleted && <button type="button" onClick={undoDelete}>撤销</button>}
  </div>
  return <div className="shell">
    <main className={tab === '日历' ? 'calendar compact' + (expanded ? ' expanded' : '') : meals?.length ? 'compact' : ''}>
      {plan===null && <p role="alert">无法读取目标，请检查浏览器本地存储权限。</p>}
      {tab === '设置' ? <Preferences plan={plan} basis={basis} setBasis={value => {
        localStorage.setItem('meal-basis', value)
        setBasis(value)
      }}/> : <>
        {tab === '首页' ? <header>
          <h1>今日饮食</h1>
          <button className="date-chip" onClick={() => go('日历')}>
            <CalendarDays size={16}/>{prettyDate(today)}<ChevronDown size={14}/>
          </button>
        </header> : <Calendar day={day} today={today} expanded={expanded} onDay={setDate} onExpand={setExpanded}
          proteinGoal={plan?.[plan.mode].protein}/>}
        {meals === null ? <p role="alert">无法读取本地数据，请允许浏览器存储网站数据后刷新。</p> :
          meals === undefined ? <p role="status">正在读取记录…</p> : <>
            <Summary totals={dailyTotal(meals,day)} today={day === today} compact={tab==='日历' && expanded}
              plan={tab==='首页' ? plan ?? undefined : undefined} onGoals={()=>go('设置')}/>
            <MealList meals={meals.filter(m => m.date === day)} today={day === today} onOpen={openMeal} notify={notify}/>
          </>}
      </>}
    </main>
    <nav aria-label="底部导航">{tabs.map((t,i) => {
      const Icon = navIcons[i]
      return <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)}>
        <Icon size={23} strokeWidth={tab === t ? 2.4 : 1.9}/>{t}
      </button>
    })}</nav>
    {entry && <Entry {...entry} records={meals?.filter(m => m.date===entry.day) ?? []} toast={toast} notify={notify}
      basis={basis} cancel={() => setEntry(undefined)}
      saved={(type,recordDay,updated) => {
        setEntry(undefined)
        if (recordDay !== day) { setTab('日历');setDate(recordDay);setExpanded(false) }
        notify(type + (updated ? '已更新' : '已保存'))
        window.scrollTo(0, 0)
      }}/>}
    {!entry && toast}
  </div>
}
