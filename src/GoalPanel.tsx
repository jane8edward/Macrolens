import { useEffect, useState } from 'react'
import { Target as TargetIcon, WandSparkles } from 'lucide-react'
import { db } from './db'
import { fields, goalSchema, inputValue, labels, modes, recommend, units, type Goals, type Mode } from './goals'

function strings(plan:Goals,mode:Mode) {
  return Object.fromEntries(fields.map(k=>[k,String(plan[mode][k]??'')]))
}
function draft(plan:Goals) {
  return {mode:plan.mode,weight:String(plan.weight??''),增肌:strings(plan,'增肌'),减脂:strings(plan,'减脂')}
}

export function GoalPanel({plan}:{plan:Goals}) {
  const [form,setForm]=useState(()=>draft(plan))
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{setForm(draft(plan));setError('')},[plan])
  const mode=form.mode
  function change(patch:Partial<typeof form>) {
    setMessage('')
    setError('')
    setForm({...form,...patch})
  }
  function suggest() {
    try {
      const kg=inputValue(form.weight,'weight')
      if (!kg) throw new Error('请先填写体重。')
      change({增肌:{...form.增肌, protein:String(recommend(kg))}})
    } catch(e) {setError((e as Error).message)}
  }
  async function save() {
    if(busy) return
    setError('')
    setMessage('')
    const next:Goals={mode,增肌:{},减脂:{}}
    let checking:Mode=mode
    try {
      next.weight=inputValue(form.weight,'weight')
      for (checking of modes) {
        for (const key of fields) {
          const n=inputValue(form[checking][key],key)
          if(n!==undefined) next[checking][key]=n
        }
      }
    } catch(e) {
      setForm({...form,mode:checking})
      setError((e as Error).message)
      return
    }
    setBusy(true)
    try {
      await db.settings.put(goalSchema.parse(next),'goals')
      setMessage('已保存，当前为'+mode+'模式。')
    } catch {setError('保存失败，请检查本地存储空间后重试。')}
    finally {setBusy(false)}
  }
  return <section className="panel goal-panel" aria-label="每日目标">
    <h2><TargetIcon/>每日目标</h2>
    <div className="switches" role="group" aria-label="选择目标模式">
      {modes.map(m=><button key={m} disabled={busy} aria-pressed={m===mode} onClick={()=>change({mode:m})}>{m}</button>)}
    </div>
    <p>两套目标分别保存，共用体重和饮食记录。留空的项目只显示摄入量。</p>
    <div className="goal-fields">
      <label>体重 (kg)<input value={form.weight} disabled={busy} inputMode="decimal" placeholder="选填"
        onChange={e=>change({weight:e.target.value})}/></label>
      {mode==='增肌' ? <button disabled={busy} className="recommend" onClick={suggest}><WandSparkles size={16}/>一键推荐</button> :
        <div className="cut-hint">减脂模式会优先显示热量进度。</div>}
      {fields.map(key=><label key={key}>{labels[key]}目标 ({units[key]})
        <input inputMode="decimal" disabled={busy} value={form[mode][key]} placeholder="未设置"
          onChange={e=>change({[mode]:{...form[mode],[key]:e.target.value}})}/>
      </label>)}
    </div>
    {mode==='增肌' && <p>推荐蛋白质为体重 × 1.8 克，热量请自行填写。</p>}
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy} onClick={save}>{busy?'正在保存…':'保存目标'}</button>
    {message && <p role="status">{message}</p>}
  </section>
}
