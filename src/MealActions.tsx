import { useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, ConciergeBell, X } from 'lucide-react'
import { useBackHandler } from './backNav'
import { db, StaleMeal } from './db'
import { fmt, inferMeal, mealTypes, prettyDate, sum, type Meal, type MealType } from './nutrition'

import { EmptyDiary, MealIcon } from './MealIcons'

type Action = 'move'|'delete'
export type Choice = {entry:Meal; action:Action}
type Done = (message:string, deleted?:Meal)=>void
const names = (entry:Meal) => entry.foods.map(f=>f.name + ' ' + fmt(f.grams) + (f.unit ?? 'g')).join('、')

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
  useBackHandler(true, () => { if (!busy) cancel() })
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
          {mealTypes.map(type=>{
            const current=entry.type===type
            return <button key={type} aria-pressed={current} disabled={busy||current}
              onClick={()=>void act(type)}>
              {type}
            </button>
          })}
        </div>
      </>}
    </div>
  </dialog>
}

type MealOpener = {onOpen:(type:MealType)=>void}

export function MealDock({onOpen}:MealOpener) {
  return <div className="meal-dock">
    <button type="button" onClick={()=>onOpen(inferMeal())}><ConciergeBell size={17} aria-hidden="true"/>记饮食</button>
  </div>
}

export function MealList({meals,onOpen}:MealOpener & {meals:Meal[]}) {
  const id=useId()
  if (!meals.length) return <EmptyDiary/>
  return <section className="meal-list" aria-label="已记录餐次">
    {mealTypes.map(type=>{
      const entries=meals.filter(m=>m.type===type)
      if (!entries.length) return null
      const totals=sum(entries.map(entry=>entry.totals))
      return <article className="meal" key={type} aria-label={type}>
        <button className="meal-row" onClick={()=>onOpen(type)} aria-label={'编辑'+type} aria-describedby={id+type}>
          <span className="meal-badge"><MealIcon type={type}/></span>
          <b>{type}</b>
          <span className="meal-totals" id={id+type}>
            <span>碳水 <strong>{fmt(totals.carbs)}g</strong></span>
            <span>蛋白质 <strong>{fmt(totals.protein)}g</strong></span>
            <span>脂肪 <strong>{fmt(totals.fat)}g</strong></span>
          </span>
          <ChevronRight size={16} strokeWidth={2} aria-hidden="true"/>
        </button>
        {entries.map(entry=><div className="meal-record" key={entry.id}>
          {entry.foods.map((food,index)=><details key={index}>
            <summary>
              <span className="food-label">{food.name} <span>{fmt(food.grams)} {food.unit ? '毫升' : '克'}</span></span>
            </summary>
            <p className="detail">蛋白质 {fmt(food.protein)}g　碳水 {fmt(food.carbs)}g　脂肪 {fmt(food.fat)}g</p>
          </details>)}
        </div>)}
      </article>
    })}
  </section>
}
