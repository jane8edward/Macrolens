import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Camera, ChevronLeft, Plus, Trash2, RefreshCw, LoaderCircle } from 'lucide-react'
import { Capture } from './Capture'
import { ActionSheet, type Choice } from './MealActions'
import { db, StaleMeal } from './db'
import { validDay } from './calendarDates'
import { useModel } from './ModelPicker'
import { estimateByName, friendly, recognize, type Review } from './aiProvider'
import { flagship } from './visionConfig'
import { blank, dateKey, draftFromFood, fmt, mealTypes, parseFood, prettyDate, renamed, sum, updateDraft, validGrams, type Draft, type Food, type Meal, type MealType } from './nutrition'
import { applyCorrections, buildCorrections, displayedWeight, parseKeepingNutrition } from './corrections'

type Props = {
  type: MealType; day: string; basis: Draft['basis']
  records:Meal[]; toast:ReactNode; notify:(text:string,deleted?:Meal)=>void
  cancel: () => void; saved: (value: MealType, day:string, updated:boolean) => void
}

const macros = [['protein','蛋白质'],['carbs','碳水'],['fat','脂肪']] as const

const started = (r:Draft) => !!(r.name.trim() || r.grams || r.protein || r.carbs || r.fat)

type ManualDraft = {type:MealType; rows:Draft[]; thumbnail?:string}
type FormProps = Props & {
  review?:Review; thumbnail?:string; manualRows:Draft[]; existing?:Meal
  capture:(draft:ManualDraft)=>void
  edit:(record:Meal,draft:ManualDraft)=>void
  resumed:boolean
}

function RecordedMeals({meal,items,edit,choose,disabled}:{
  meal:MealType;items:Meal[];edit:(record:Meal)=>void;choose:(choice:Choice)=>void;disabled?:boolean
}) {
  return <section className="recorded-meals" aria-label={meal+'已有记录'}>
    <h2>{meal}已有 {items.length} 条记录</h2>
    <div className="saved-items">
      {items.map(item=><div key={item.id} className="saved-item">
        <button className="edit-record" type="button" disabled={disabled} onClick={()=>edit(item)}>
          {item.thumbnail && <img className="thumb" src={item.thumbnail} alt="餐食缩略图"/>}
          <span className="saved-foods">
            <b>{item.foods.map(food=>food.name).join('、')}</b>
            <small><span>蛋白质 {fmt(item.totals.protein)} g</span><span>{fmt(item.totals.kcal)} 千卡</span></small>
          </span>
          <span className="edit-action">编辑</span>
        </button>
        <button type="button" className="move-btn" disabled={disabled} onClick={()=>choose({entry:item,action:'move'})}>换餐次</button>
        <button type="button" className="delete-record" aria-label="删除记录" disabled={disabled} onClick={()=>choose({entry:item,action:'delete'})}>
          <Trash2 size={17}/>
        </button>
      </div>)}
    </div>
  </section>
}

export function Entry(props:Props) {
  const [draft,setDraft] = useState<ManualDraft>(()=>({
    type:props.type, rows:[{...blank(),basis:props.basis}],
  }))
  const [camera,setCamera] = useState(false)
  const [review,setReview] = useState<Review>()
  const [editing,setEditing] = useState<Meal>()
  const [resumed,setResumed] = useState(false)
  function cancel() {
    if (review) setReview(undefined)
    else if (editing) setEditing(undefined)
    else props.cancel()
  }
  function saved(type:MealType,day:string,updated:boolean) {
    if (editing && (draft.rows.some(started) || draft.thumbnail)) {
      setEditing(undefined)
      setResumed(true)
    } else props.saved(type,day,updated)
  }
  if (camera) return <Capture meal={draft.type} day={props.day}
    close={()=>setCamera(false)}
    manual={thumb=>{
      if (thumb) setDraft({...draft,thumbnail:thumb})
      setCamera(false)
    }}
    review={result=>{setReview(result);setCamera(false)}}/>
  return <EntryForm key={editing?.id ?? (review ? 'review' : 'form')} {...props}
    existing={editing} type={editing?.type ?? draft.type}
    manualRows={draft.rows} thumbnail={draft.thumbnail} review={review}
    cancel={cancel} saved={saved} resumed={resumed}
    edit={(record,snapshot)=>{setDraft(snapshot);setResumed(false);setEditing(record)}}
    capture={snapshot=>{setDraft(snapshot);setResumed(false);setCamera(true)}}/>
}

function EntryForm({type, day, basis, cancel, saved, review:initialReview, thumbnail, existing, manualRows, capture, records, edit, resumed, toast, notify}: FormProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [meal, setMeal] = useState(type)
  const [recordDay, setRecordDay] = useState(day)
  const {model} = useModel()
  const image = existing ? existing.thumbnail : initialReview?.thumbnail ?? thumbnail
  const review:Review|undefined = existing?.foods.some(f=>f.source==='ai')
    ? {foods:existing.foods, note:existing.note ?? '', thumbnail:image ?? '', upload:image, model, cost:0}
    : initialReview
  const [rows, setRows] = useState<Draft[]>(() => {
    if (existing) return existing.foods.map(draftFromFood)
    if (!review) return manualRows
    const recognized = review.foods.map(draftFromFood)
    return review.demo ? recognized : [...recognized,...manualRows.filter(started)]
  })
  const available = existing || initialReview ? [] : records.filter(record=>record.type===meal)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [choice,setChoice] = useState<Choice>()
  const task = useRef<AbortController | null>(null)
  const [progress,setProgress] = useState('')
  const [estimating,setEstimating] = useState<number | null>(null)
  const [estimateProgress,setEstimateProgress] = useState('')
  const [estimateNotes,setEstimateNotes] = useState<Record<number,string>>({})
  const [note,setNote] = useState(review?.note)
  const [billing,setBilling] = useState({calls:review?.calls ?? 0, cost:review?.cost})
  const [corrected,setCorrected] = useState(false)
  const pending = rows.filter(renamed).length
  const paid = review?.model === flagship
  const scanning = !!progress
  const working = scanning || estimating !== null
  const results = rows.map(parseFood)
  const foods = results.filter((item): item is Food => typeof item !== 'string')
  const total = sum(foods)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => {task.current?.abort(); el.close()}
  }, [])
  function back() {
    if (busy || task.current) return
    if (review?.demo) return cancel()
    if (existing) {
      if (recordDay===day && meal===type && JSON.stringify(rows)===JSON.stringify(existing.foods.map(draftFromFood))) return cancel()
      return setDiscard(true)
    }
    if (rows.some(started)) setDiscard(true)
    else cancel()
  }
  function change(index: number, patch: Partial<Draft>) {
    setError('')
    setCorrected(false)
    setEstimateNotes(current => {
      if (!(index in current)) return current
      const next = {...current}
      delete next[index]
      return next
    })
    setRows(rows.map((row, i) => index === i ? updateDraft(row,patch) : row))
  }
  function stop() {
    const wasEstimating = estimating !== null
    task.current?.abort()
    task.current = null
    setProgress('')
    setEstimating(null)
    setEstimateProgress('')
    setError(wasEstimating ? '已停止估算，输入内容已保留。' : '已停止，修改内容已保留。' + (paid ? '已发送的请求仍可能计费。' : ''))
  }
  async function estimateRow(index: number) {
    if (task.current || busy || discard) return
    if (review?.demo) return setError('离线示例不联网，请在正常记录页面使用估计含量。')
    const row = rows[index]
    if (!row || row.estimate) return
    const name = row.name.trim()
    if (!name) return setError('食物 ' + (index + 1) + '：请先填写食物名称，再点击估计含量')
    const gramsText = row.grams.trim()
    if (gramsText && !validGrams(gramsText)) {
      return setError('食物 ' + (index + 1) + '：请填写 0.1 到 10000 之间的食物克数，或留空由 AI 估算')
    }
    const grams = gramsText ? Number(gramsText) : undefined
    setError('')
    const controller = new AbortController()
    task.current = controller
    setEstimating(index)
    setEstimateProgress('正在估算营养含量…')
    try {
      const result = await estimateByName(name, grams, controller.signal, () => {
        if (!controller.signal.aborted) setEstimateProgress('正在重试，最后一次…')
      })
      if (controller.signal.aborted) return
      const filled = draftFromFood(result.food)
      setRows(current => current.map((item, i) => i === index ? filled : item))
      setEstimateNotes(current => ({
        ...current,
        [index]: 'AI 估算，仅供参考' + (result.note ? ' · ' + result.note : ''),
      }))
    } catch (e) {
      if (!controller.signal.aborted) setError(friendly(e))
    } finally {
      if (task.current === controller) {
        task.current = null
        setEstimating(null)
        setEstimateProgress('')
      }
    }
  }
  async function reestimate() {
    if (!pending || task.current || !review || busy || discard) return
    const corrections = buildCorrections(rows)
    if (typeof corrections === 'string') return setError(corrections)
    setError('')
    if (review.demo) {
      if (pending !== 1 || rows.find(renamed)?.name.trim() !== '煎豆腐') {
        return setError('离线示例仅支持把一项改成「煎豆腐」。真实照片可自由修改。')
      }
      const sample:Food = {name:'煎豆腐', grams:100, protein:10, carbs:3, fat:9, kcal:133, confidence:'中', source:'ai'}
      setRows(applyCorrections(rows,[sample]))
      setNote('煎豆腐为演示数据，未调用 AI。')
      setCorrected(true)
      return
    }
    if (!review.upload || !review.model) return setError('照片已失效，请手动填写或重新选图。')
    const controller = new AbortController()
    task.current = controller
    setProgress('正在按新菜名估算…')
    // Count requests as they start. Missing usage (e.g. cancelled request) must not look free.
    setBilling({calls:billing.calls+1,cost:undefined})
    try {
      const result = await recognize(review.upload, controller.signal, () => {
        if (controller.signal.aborted) return
        setProgress('正在重试，最后一次…')
        setBilling({calls:billing.calls+2,cost:undefined})
      }, {model:review.model, paid, hint:review.hint ?? '', corrections})
      if (controller.signal.aborted) return
      setRows(applyCorrections(rows,result.foods))
      setNote(result.note)
      setBilling({
        calls:billing.calls+result.calls,
        cost:billing.cost === undefined || result.cost === undefined ? undefined : billing.cost + result.cost,
      })
      setCorrected(true)
    } catch(e) {
      if (!controller.signal.aborted) setError(friendly(e))
    } finally {
      if (task.current === controller) {
        task.current = null
        setProgress('')
      }
    }
  }
  function addFood() {
    setCorrected(false)
    setRows([...rows, {...blank(), basis}])
    requestAnimationFrame(() => dialog.current?.querySelector('fieldset:last-of-type')?.scrollIntoView({block:'center'}))
  }
  function submit(e:FormEvent) {
    e.preventDefault()
    if (!pending) void save()
  }
  async function save(keepNutrition=false) {
    if (busy || discard || task.current || (pending && !keepNutrition)) return
    if (review?.demo) return cancel()
    if (!validDay(recordDay,dateKey())) return setError('请选择今天或之前的有效日期。')
    const values = keepNutrition ? rows.map(parseKeepingNutrition) : results
    const invalid = values.findIndex(r => typeof r === 'string')
    if (invalid !== -1) {
      setError('食物 ' + (invalid + 1) + '：' + values[invalid])
      dialog.current?.querySelectorAll('fieldset')[invalid]?.scrollIntoView({block:'center'})
      return
    }
    setBusy(true)
    try {
      const items = values.filter((v): v is Food => typeof v !== 'string')
      const savedNote = items.some(f => f.source === 'ai') ? note : undefined
      if (existing) await db.edit(existing,recordDay,meal,items,savedNote)
      else await db.record(recordDay,meal,items,image ? {thumbnail:image,note:savedNote} : undefined)
      saved(meal,recordDay,!!existing)
    } catch (e) {
      setError(e instanceof StaleMeal ? e.message : '保存失败，请检查浏览器存储权限或剩余空间后重试。')
      setBusy(false)
    }
  }

  return <><dialog ref={dialog} aria-labelledby="entry-title" onCancel={e => {
    e.preventDefault()
    if (task.current) stop()
    else if (discard) setDiscard(false)
    else back()
  }}>
    <form onSubmit={submit} noValidate>
      <div className="editor-top">
        <button type="button" onClick={back} disabled={working || busy} aria-label="返回"><ChevronLeft/></button>
        <h1 id="entry-title">{existing ? '编辑记录' : review?.demo ? '示例体验' : review ? '核对识别结果' : '记录'+meal}</h1>
        {existing ? <input type="date" aria-label="记录日期" value={recordDay} min="0001-01-01" max={dateKey()}
          disabled={working || busy || discard} onChange={e=>{setRecordDay(e.target.value);setError('')}}/> : <span>{prettyDate(day)}</span>}
      </div>
      <div className="editor-body" inert={scanning || busy || discard}>
        {image && <div className="review-info">
          <img src={image} alt="本餐照片"/>
          <div>
            <b>{review?.demo ? '示例数据，不会保存' : review ? '营养数据为 AI 估算，仅供参考' : '本餐将附上这张照片'}</b>
            <p>{pending && !review?.demo ? '只想简化名称？直接保存即可。换了食材，建议重新估算。' :
              note || (review ? '请核对名称和重量，修改克数会自动换算。' : '请根据实际份量填写营养值。')}</p>
          </div>
        </div>}
        {initialReview && !initialReview.demo && manualRows.some(started) &&
          <p className="draft-note">手填的食物已保留在识别结果下方，请核对是否有重复。</p>}
        {review?.model && billing.calls > 0 && <p className="usage-note">{review.model.toUpperCase()} · {billing.calls} 次请求 · {
          !paid ? '免费' : billing.cost === undefined
            ? '用量不完整，请查看智谱账单'
            : '估算 ¥' + billing.cost.toFixed(4) + '，以账单为准'
        }</p>}
        <h2>选择餐次</h2>
        <div className="switches mb-5">
          {mealTypes.map(t => <button key={t} type="button" disabled={working} aria-pressed={t === meal} onClick={() => setMeal(t)}>{t}</button>)}
        </div>
        {resumed && <p role="status" className="draft-note">修改已保存，可以继续填写新记录。</p>}
        {available.length > 0 && <>
          <RecordedMeals meal={meal} items={available} disabled={working} edit={record=>edit(record,{type:meal,rows,thumbnail})} choose={setChoice}/>
          <h2>新增记录</h2>
        </>}
        {rows.map((row, index) => {
          const value = results[index]
          const dirty = renamed(row)
          const rowEstimating = estimating === index
          return <fieldset key={index} className={'panel' + (dirty ? ' needs-estimate' : '')}>
            <div className="flex items-center justify-between mb-4">
              <h2>食物 {index+1}{row.estimate && <small className="confidence">{dirty ? '名称已修改' : '可信度'+row.estimate.confidence}</small>}</h2>
              {(rows.length > 1 || row.estimate) && <button type="button" className="remove" disabled={working} aria-label={'删除食物 ' + (index+1)}
                onClick={() => {
                  setRows(rows.length === 1 ? [{...blank(),basis}] : rows.filter((_,i) => i !== index))
                  setEstimateNotes(current => {
                    if (rows.length === 1) return {}
                    const next:Record<number,string> = {}
                    for (const [k,v] of Object.entries(current)) {
                      const i = Number(k)
                      if (i < index) next[i] = v
                      else if (i > index) next[i - 1] = v
                    }
                    return next
                  })
                  setError('')
                  setCorrected(false)
                }}><Trash2 size={18}/></button>}
            </div>
            <div className="grid grid-cols-[1.7fr_1fr] gap-3">
              <label>食物名称<input value={row.name} maxLength={40} placeholder="如 鸡胸肉" autoComplete="off" disabled={working}
                onChange={e => change(index, {name:e.target.value})}/></label>
              <label>重量 (g)<input value={existing ? row.grams : displayedWeight(row)} placeholder={dirty ? (row.weightEdited ? 'AI 估重' : '原 '+row.grams+'g') : '150'} inputMode="decimal" disabled={working}
                onChange={e => change(index, {grams:e.target.value, weightEdited:true})}/></label>
            </div>
            {row.estimate && dirty ? <div className="correction">
              <p>{row.weightEdited ? '重新估算时沿用填写的克数，留空可让 AI 估重。' :
                '直接保存沿用 '+row.grams+' g。选 AI 会重新估重，手填克数优先。'}</p>
              <div>
                <button type="button" disabled={working} onClick={() => change(index, {name:row.estimate!.name,
                  grams:row.grams || String(row.estimate!.grams)})}>撤销改名</button>
                <button type="button" disabled={working} onClick={() => change(index, {estimate:undefined, grams:displayedWeight(row), basis})}>手动填营养</button>
              </div>
            </div> : row.estimate ? <div className="estimate">
              {typeof value === 'string' ? <p>{value}</p> : <>
                <div>{macros.map(([key,label]) => <span key={key}>{label}<b>{fmt(value[key])} g</b></span>)}
                  <span>热量<b>{fmt(value.kcal)} kcal</b></span>
                </div>
                <p>改克数自动换算 · 认错食物可直接改名</p>
              </>}
            </div> : <><div className="switches my-4">
              {(['portion','100g'] as const).map(option =>
                <button type="button" key={option} disabled={working} aria-pressed={row.basis === option}
                  onClick={() => {if (option!==row.basis) change(index, {basis:option})}}>{option === 'portion' ? '本份合计' : '每 100 克'}</button>)}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {macros.map(([key, label]) => <label key={key}>{label} (g)
                <input inputMode="decimal" value={row[key]} placeholder="0" disabled={working} onChange={e => change(index, {[key]:e.target.value})}/>
              </label>)}
            </div>
            <p className="hint">{row.original ? '改重量会按原比例换算，也可直接修改营养值。' : row.basis === 'portion' ? '填写整份食物的营养值，没有的填 0。' : '填写每 100 克的营养值，按实际重量换算。'}</p>
            {estimateNotes[index] && <p className="hint estimate-note" role="status">{estimateNotes[index]}</p>}
            {typeof value !== 'string' && <div className="result">本份蛋白质 {fmt(value.protein)} g · {fmt(value.kcal)} kcal</div>}
            {rowEstimating ? <div className="estimate-row">
              <button type="button" className="estimate-btn" disabled>
                <LoaderCircle size={16} className="animate-spin"/>{estimateProgress}
              </button>
              <button type="button" className="estimate-stop" onClick={stop}>停止</button>
            </div> : <button type="button" className="estimate-btn" disabled={working || busy || discard}
              onClick={() => void estimateRow(index)}>
              估计含量
            </button>}
            </>}
          </fieldset>
        })}
        <button type="button" className="another" disabled={working} onClick={addFood}><Plus size={18}/>再加一种食物</button>
      </div>
      {!existing && !initialReview && toast}
      <div className="editor-bottom">
        {error && <div role="alert">{error}</div>}
        {pending > 0 ? <div className="reestimate">
          {scanning ? <>
            <p role="status"><LoaderCircle size={16} className="animate-spin"/>{progress}</p>
            <button type="button" className="secondary" onClick={stop}>停止估算</button>
          </> : <>
            {review?.demo ? <p>离线示例可把一项改成「煎豆腐」，不会联网。</p> : <>
              <p className="local-hint">直接保存不调用 AI，保留原营养值。改克数会按比例换算。</p>
              <p>重新估算会把{existing ? '缩略图' : '压缩照片'}和菜名发给智谱，只重算改名的 {pending} 项。
                {paid && '格式异常重试可能计费两次。'}</p>
            </>}
            <div className="action-row rename-actions">
              <button type="button" className={review?.demo ? 'primary' : 'secondary'} onClick={reestimate} disabled={discard || busy || working}>
                <RefreshCw size={17}/>{review?.demo ? '模拟重新估算' : '重新估算'}
              </button>
              {!review?.demo && <button type="button" className="primary" onClick={()=>void save(true)} disabled={discard || busy || working}>
                {busy ? '正在保存…' : '直接保存'}
              </button>}
            </div>
          </>}
        </div> : <>
        {corrected && <p role="status" className="corrected">{review?.demo ? '模拟结果已更新' : '已按新菜名重新估算'}，请核对份量和营养值。</p>}
        <div className="flex items-center justify-between mb-3">
          <b>{available.length ? '新增合计' : '本餐合计'}</b>
          <span>蛋白质 <b>{fmt(total.protein)} g</b>　<b>{fmt(total.kcal)}</b> kcal</span>
        </div>
        <div className="action-row">
          {!existing && !review && <button type="button" className="secondary" disabled={busy || discard || working}
            onClick={()=>capture({type:meal,rows,thumbnail})}><Camera size={20}/>拍照识别</button>}
          <button className="primary" disabled={busy || discard || working}>{review?.demo ? '结束体验' : busy ? '正在保存…' : existing ? '保存修改' : '保存这一餐'}</button>
        </div>
        </>}
      </div>
    </form>
    {discard && <div className="discard" role="alertdialog" aria-label="放弃记录">
      <div className="panel">
        <h2>{existing ? '放弃未保存的修改？' : initialReview ? '放弃识别结果？' : '放弃这次记录？'}</h2>
        <p>{existing ? '原记录会保留。' : initialReview ? '将返回拍照前的手动记录页面。' : '已填写的食物还没有保存。'}</p>
        <div className="flex gap-3 justify-end">
          <button onClick={cancel}>放弃</button>
          <button autoFocus onClick={() => setDiscard(false)}>继续填写</button>
        </div>
      </div>
    </div>}
  </dialog>
  {choice && <ActionSheet {...choice} cancel={()=>setChoice(undefined)}
    done={(text,removed)=>{setChoice(undefined);notify(text,removed)}}/>}
  </>
}
