import { useEffect, useRef, useState } from 'react'
import { Apple, ArrowRightLeft, ChevronDown, MoonStar, PenLine, Sun, Sunrise, X } from 'lucide-react'
import { db, StaleMeal } from './db'
import { fmt, mealTypes, prettyDate, sum, type Meal, type MealType } from './nutrition'

const mealIcons = [Sunrise, Sun, MoonStar, Apple]
type Action = 'move'|'delete'
type Choice = {entry:Meal; action:Action}
type Done = (message:string, deleted?:Meal)=>void
const names = (entry:Meal) => entry.foods.map(f=>f.name + ' ' + fmt(f.grams) + 'g').join('、')

export function ActionSheet({entry,action,cancel,done}: Choice & {cancel:()=>void; done:Done}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const deleting = action === 'delete'
  useEffect(()=>{
    const el=modal.current!
    el.showModal()
    return ()=>el.close()
  },[])
  async function act(type?:MealType) {
    if (busy) return
    setBusy(true)
    try {
      if (type) {
        await db.move(entry,type)
        done('已移至' + type)
      } else {
        await db.remove(entry)
        done('记录已删除',entry)
      }
    } catch(e) {
      setError(e instanceof StaleMeal ? e.message : '更改失败，请稍后重试。')
      setBusy(false)
    }
  }
  return <dialog ref={modal} className="meal-sheet" aria-labelledby="sheet-title"
    onCancel={e=>{e.preventDefault(); if(!busy) cancel()}}
    onClick={e=>{if(e.target===modal.current && !busy) cancel()}}>
    <div>
      <div className="sheet-title">
        <h2 id="sheet-title">{deleting ? '删除这条记录？' : '更改餐次'}</h2>
        <button aria-label="关闭" onClick={cancel} disabled={busy}><X size={20}/></button>
      </div>
      <div className="sheet-preview">
        {entry.thumbnail && <img src={entry.thumbnail} alt="餐食照片"/>}
        <div><strong>{prettyDate(entry.date)} · {entry.type}</strong><p>{names(entry)}</p></div>
      </div>
      {error && <p role="alert">{error}</p>}
      {deleting ? <>
        <p className="sheet-hint">这条记录里的食物和照片会一起删除，其他记录不受影响。</p>
        <div className="delete-options">
          <button className="secondary" disabled={busy} onClick={cancel}>取消</button>
          <button className="primary" disabled={busy} onClick={()=>void act()}>确认删除</button>
        </div>
      </> : <>
        <p className="sheet-hint">选择要移到的餐次。已有记录会保留。</p>
        <div className="move-options">
          {mealTypes.map((type,i)=>{
            const Icon=mealIcons[i]
            const current=entry.type===type
            return <button key={type} aria-pressed={current} disabled={busy||current}
              onClick={()=>void act(type)}>
              <span className={'meal-icon tone-'+i}><Icon size={23}/></span>
              {type}
            </button>
          })}
        </div>
      </>}
    </div>
  </dialog>
}

export function MealList({meals,today,onOpen,notify}:{
  meals:Meal[]; today:boolean; onOpen:(type:MealType)=>void; notify:Done
}) {
  const [moving,setMoving]=useState<Meal>()
  return <section className="meal-list">
    <div className="section-title">
      <h2>{today ? '今日' : '当日'}餐次</h2>
      <span>已记录 {meals.length} 餐</span>
    </div>
    {mealTypes.map((type,i)=>{
      const entries=meals.filter(m=>m.type===type)
      const Icon=mealIcons[i]
      const protein=sum(entries.map(m=>m.totals)).protein
      return <article className="meal" key={type} aria-label={type}>
        <button className="meal-row" onClick={()=>onOpen(type)} aria-label={'编辑'+type}>
          <span className={'meal-icon tone-'+i}><Icon size={24} strokeWidth={2.1}/></span>
          <b>{type}</b>
          {entries.length ? <span className="logged">蛋白质 {fmt(protein)} g</span> : <span className="empty">未记录</span>}
          <span className="edit-action"><PenLine size={15}/>编辑</span>
        </button>
        {entries.map(entry=><div className="meal-record" key={entry.id}>
          <details>
            <summary>
              <div className="record-label">
                {entry.thumbnail && <img className="thumb" src={entry.thumbnail} alt="餐食缩略图"/>}
                <span>{names(entry)}</span>
                <ChevronDown size={16}/>
              </div>
              <small className="record-macros">蛋白质 {fmt(entry.totals.protein)}g · 碳水 {fmt(entry.totals.carbs)}g · 脂肪 {fmt(entry.totals.fat)}g</small>
            </summary>
            {entry.foods.map((food,index)=><div className="detail" key={index}>
              <b>{food.name} · {fmt(food.grams)} g</b>
              <p>蛋白质 {fmt(food.protein)}g　碳水 {fmt(food.carbs)}g　脂肪 {fmt(food.fat)}g　{fmt(food.kcal)} kcal</p>
            </div>)}
          </details>
          <button className="move-btn" onClick={()=>setMoving(entry)}>
            <ArrowRightLeft size={14}/>换餐次
          </button>
        </div>)}
      </article>
    })}
    {moving && <ActionSheet entry={moving} action="move" cancel={()=>setMoving(undefined)}
      done={text=>{setMoving(undefined);notify(text)}}/>}
  </section>
}
