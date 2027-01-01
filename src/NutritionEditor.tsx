import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle, ScanLine, RefreshCw, X } from 'lucide-react'
import { db, LibraryError, type LibraryItem } from './db'
import { LabelReader } from './LabelReader'
import { useModel } from './ModelPicker'
import { useBackHandler } from './backNav'
import { estimateByName, friendly } from './aiProvider'
import { blank, draftFromFood, fmt, renamed, updateDraft, validGrams, type Draft, type Food } from './nutrition'
import { applyNameEstimate, parseKeepingNutrition, userWeight } from './corrections'

const macros = [['protein','蛋白质'],['carbs','碳水'],['fat','脂肪']] as const

export function FoodSummary({row,value}:{row:Draft;value:Food|string}) {
  const food=typeof value==='string' ? undefined : value
  return <dl className="food-summary">
    <div className="summary-name"><dt>食物名称</dt><dd>{row.name}</dd></div>
    <div className="summary-weight"><dt>{row.unit ? '容量' : '重量'}</dt><dd>{food ? fmt(food.grams)+' '+(food.unit ?? 'g') : '待估算'}</dd></div>
    {macros.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{food ? fmt(food[key])+' g' : '—'}</dd></div>)}
    <div><dt>热量</dt><dd>{food ? fmt(food.kcal)+' kcal' : '—'}</dd></div>
  </dl>
}

type Props = {
  initial:Draft; adding:boolean; samples?:Food[]
  library?:{item?:LibraryItem}
  apply:(row:Draft,starred?:boolean)=>void; close:()=>void
}

export function NutritionEditor({initial,adding,samples,library,apply,close}:Props) {
  // The meal only receives a new draft on confirmation. Back, X and backdrop
  // dismiss all edits together, including changes to the serving basis.
  const ref=useRef<HTMLDialogElement>(null)
  const task=useRef<AbortController|null>(null)
  const [row,setRow]=useState(initial)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const [progress,setProgress]=useState('')
  const {model}=useModel()
  const [scanning,setScanning]=useState(false)
  const [label,setLabel]=useState('')
  const [starred,setStarred]=useState(false)
  const [saving,setSaving]=useState(false)
  const working=!!progress || saving
  const value=parseKeepingNutrition(row)
  const scaled=!!(row.estimate || row.recent || row.original)
  const reweigh=renamed(row) && !!row.name.trim() && !row.grams
  const title=library ? (adding ? '新增食物' : '编辑自定义食物') : adding ? '添加食物' : '编辑食物'
  const amountLabel=library ? '默认份量' : row.unit ? '容量' : '重量'
  const dismiss=()=>{if(!saving) close()}
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>{task.current?.abort();dialog.close()}
  },[])
  useBackHandler(true,dismiss)

  function change(patch:Partial<Draft>) {
    setError('')
    setNote('')
    setRow(updateDraft(row,patch))
  }
  function stop() {
    task.current?.abort()
    task.current=null
    setProgress('')
    setError('已停止估算，输入内容已保留。')
  }
  async function estimate() {
    if (task.current) return
    const name=row.name.trim()
    const grams=row.grams.trim()
    if (!name) return setError('请先填写食物名称，再点击估计含量')
    if (grams && !validGrams(grams)) return setError('份量应在 0.1 到 10000 之间，也可以留空由 AI 估算')
    setNote('')
    if (samples) {
      const sample=samples.find(item=>item.name===name)
      if (!sample) return setError('离线示例支持鸡胸肉、米饭和煎豆腐。')
      setError('')
      setRow(applyNameEstimate(row,sample))
      setNote('示例数据，未联网。')
      return
    }
    const controller=new AbortController()
    task.current=controller
    setError('')
    setProgress('正在估算营养含量…')
    try {
      const result=await estimateByName(name,grams ? Number(grams) : undefined,controller.signal,()=>{
        if(!controller.signal.aborted) setProgress('正在重试，最后一次…')
      },row.unit)
      if(controller.signal.aborted) return
      setLabel('')
      setRow(applyNameEstimate(row,result.food))
      setNote('AI 估算，仅供参考' + (result.note ? ' · '+result.note : ''))
    } catch(e) {
      if(!controller.signal.aborted) setError(friendly(e))
    } finally {
      if(task.current===controller) {task.current=null;setProgress('')}
    }
  }
  function readLabel(food:Food,image:string) {
    const name=row.name.trim() || food.name
    const next=draftFromFood({...food,name})
    const basis=food.grams===100 ? '100g' : 'portion'
    const keepAmount=row.unit===food.unit && validGrams(row.grams)
    setRow(updateDraft(next,{basis,grams:keepAmount ? row.grams : next.grams}))
    setError('')
    setNote('')
    setLabel(image)
    setScanning(false)
  }
  function setUnit(unit?:'ml') {
    // Changing the unit corrects a label. It never assumes a liquid density.
    if(unit===row.unit) return
    change({unit,original:row.original ? {...row.original,unit} : undefined})
  }
  async function submit(e:FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (working || scanning) return
    if (typeof value==='string' && (!reweigh || starred || library)) return setError(value)
    let libraryId=row.libraryId
    if ((library || starred) && typeof value!=='string') {
      setSaving(true)
      try {
        libraryId=(await db.saveFood(value,library?.item)).id
      } catch(e) {
        setSaving(false)
        return setError(e instanceof LibraryError ? e.message : '没有存入食物库，请检查本机存储空间。')
      }
    }
    if (!scaled && typeof value!=='string') {
      // A new manual serving becomes the reference for later weight edits.
      apply(updateDraft(draftFromFood(value),{basis:row.basis,libraryId}),starred)
    } else apply({...row,name:row.name.trim(),libraryId},starred)
  }
  const hint=error || (scaled && !reweigh && typeof value==='string' ? value : '')
  return <><dialog ref={ref} className="meal-sheet nutrition-editor" aria-label={title}
    onCancel={e=>{e.preventDefault();dismiss()}} onClick={e=>{if(e.target===ref.current) dismiss()}}>
    <div>
      <div className="sheet-title">
        <h2>{title}</h2>
        <button type="button" aria-label="取消编辑" onClick={dismiss} disabled={saving}><X size={20}/></button>
      </div>
      <form onSubmit={submit}>
        {library && <div className="label-tools">
          <button type="button" className="scan-label" disabled={working} onClick={()=>setScanning(true)}>
            <ScanLine size={17}/>{label ? '重新识别成分表' : '识别营养成分表'}
          </button>
          {label && <details><summary>核对原图</summary><img src={label} alt="营养成分表原图"/></details>}
        </div>}
        {label && <p className="label-check">请核对识别值和单位。热量按三大营养素计算。</p>}
        <fieldset className="food-fields" disabled={working}>
          <label className="food-name-field">食物名称
            <input value={row.name} maxLength={40} placeholder="如 鸡胸肉" autoComplete="off"
              onChange={e=>change({name:e.target.value})}/>
          </label>
          <label>{amountLabel} ({row.unit ?? 'g'})
            <input value={row.grams} placeholder="150" inputMode="decimal" autoComplete="off"
              onFocus={e=>e.target.select()} onChange={e=>change({grams:e.target.value,weightEdited:true})}/>
          </label>
          {library && <div className="library-unit" role="group" aria-label="份量单位">
            <span>份量单位</span>
            <button type="button" aria-pressed={!row.unit} onClick={()=>setUnit()}>克 (g)</button>
            <button type="button" aria-pressed={!!row.unit} onClick={()=>setUnit('ml')}>毫升 (ml)</button>
          </div>}
          <div className="switches" role="group" aria-label="营养填写方式">
            {(['portion','100g'] as const).map(basis=><button key={basis} type="button"
              disabled={scaled && typeof value==='string'} aria-pressed={row.basis===basis}
              onClick={()=>{
                if (row.basis===basis) return
                if (!scaled && typeof value!=='string') setRow(updateDraft(draftFromFood(value),{basis}))
                else change({basis})
              }}>{basis==='portion' ? '本份合计' : row.unit ? '每 100 毫升' : '每 100 克'}</button>)}
          </div>
          {macros.map(([key,label])=><label key={key}>{label} (g)
            <input inputMode="decimal" autoComplete="off" value={row[key]} placeholder="0"
              onFocus={e=>e.target.select()} onChange={e=>change({[key]:e.target.value})}/>
          </label>)}
        </fieldset>
        {hint ? <p role="alert" className="portion-error">{hint}</p> :
          <div className="portion-energy">本份热量 <b>{typeof value!=='string' ? fmt(value.kcal)+' 千卡' : '—'}</b></div>}
        {!working && renamed(row) && <div className="correction">
          <button type="button" onClick={()=>change({name:row.estimate!.name,grams:row.grams || String(row.estimate!.grams)})}>撤销改名</button>
          <button type="button" onClick={()=>{setRow({...blank(),name:row.name,grams:userWeight(row),basis:row.basis});setError('')}}>清空重填</button>
        </div>}
        {reweigh && !working && <p className="sheet-hint">重量留空时，AI 会一起估算份量。</p>}
        {note && <p className="sheet-hint estimate-note" role="status">{note}</p>}
        {!library && !samples && !row.libraryId && <label className="favorite-food">
          <input type="checkbox" checked={starred} disabled={working} onChange={e=>{setStarred(e.target.checked);setError('')}}/>
          存入自定义食物{starred && <small>确认后单独保存</small>}
        </label>}
        {progress ? <div key="progress" className="estimate-row">
          <span role="status"><LoaderCircle size={16} className="animate-spin"/>{progress}</span>
          <button type="button" className="estimate-stop" onClick={e=>{e.preventDefault();stop()}}>停止</button>
        </div> : <div key="actions" className="food-editor-actions">
          {!label && <button type="button" className="secondary" disabled={saving} onClick={estimate}>
            <RefreshCw size={16} aria-hidden="true"/>估计含量
          </button>}
          <button type="submit" disabled={saving} className="primary">{saving ? '正在保存…' : library ? '保存到食物库' : adding ? '确认添加' : '应用修改'}</button>
        </div>}
      </form>
    </div>
  </dialog>
  {scanning && <LabelReader model={model} close={()=>setScanning(false)} read={readLabel}/>}
  </>
}
