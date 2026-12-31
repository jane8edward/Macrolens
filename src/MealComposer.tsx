import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, Camera, ChevronDown, ConciergeBell, Image as ImageIcon, ImagePlus, LoaderCircle, X } from 'lucide-react'
import { native } from './aiProvider'
import { useBackHandler } from './backNav'
import { fromPhone, preparePhoto, type Photo } from './photo'
import { VisionSettings } from './VisionSettings'
import type { useModel } from './ModelPicker'

export type Message = {text:string; photo?:Photo; reference?:string}
type Props = {
  value: Message; update:(value:Message)=>void; send:()=>void; stop:()=>void
  progress:string; disabled:boolean; error:string; manual:()=>void; manualOpen:boolean
  choice:ReturnType<typeof useModel>; onLoading:(value:boolean)=>void
}

function Options({close,pick,choice}:{close:()=>void;pick?:(camera:boolean)=>void;choice:Props['choice']}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useBackHandler(true,close)
  return createPortal(<dialog className="meal-sheet compose-options" aria-label={pick ? '选择照片来源' : '识别设置'}
    ref={ref} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div>
      <div className="sheet-title"><h2>{pick ? '识别食物照片' : '识别设置'}</h2>
        <button type="button" aria-label="关闭" onClick={close}><X size={18}/></button>
      </div>
      {pick ? <div className="source-buttons">
        <button type="button" onClick={()=>pick(false)}><ImageIcon size={21}/>从相册选图</button>
        <button type="button" onClick={()=>pick(true)}><Camera size={21}/>拍照</button>
      </div> : <VisionSettings modelChoice={choice}/>}
    </div>
  </dialog>,document.body)
}

export function MealComposer({value,update,send,stop,progress,disabled,error,manual,manualOpen,choice,onLoading}:Props) {
  const [panel,setPanel] = useState<'source'|'settings'>()
  const [collapsed,setCollapsed] = useState(false)
  const [loading,setLoading] = useState(false)
  const [failure,setFailure] = useState('')
  const input=useRef<HTMLInputElement>(null)
  const alive=useRef(true)
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[])
  const {text,photo}=value
  const ready=!!(photo || text.trim())
  async function load(file?:File, camera=false) {
    if (disabled || loading) return
    setFailure('')
    setLoading(true)
    onLoading(true)
    try {
      const source = file ?? await fromPhone(camera)
      if (!source || !alive.current) return
      const next=await preparePhoto(source)
      if (alive.current) update({...value,photo:next})
    } catch(e) {
      if (alive.current) setFailure(e instanceof Error ? e.message : '无法读取照片，请重试。')
    } finally {
      if (alive.current) { setLoading(false);onLoading(false) }
    }
  }
  function pick(camera:boolean) {
    setPanel(undefined)
    if (native) return void load(undefined,camera)
    const el=input.current!
    if (camera) el.setAttribute('capture','environment')
    else el.removeAttribute('capture')
    el.click()
  }
  useEffect(()=>{if(error) setCollapsed(false)},[error])
  if(collapsed) return <div className="compose-fold">
    <button type="button" onClick={()=>setCollapsed(false)}><ConciergeBell size={18}/>{ready ? '继续编辑图文' : '记饮食'}</button>
  </div>
  return <section className="composer" aria-label="记饮食">
    <div className="compose-head">
      <h2><ConciergeBell size={18} strokeWidth={2.1}/>记饮食</h2>
      <div className="compose-head-actions">
        {!manualOpen && !failure && !error && <button type="button" className="manual-entry-btn" disabled={disabled}
          onClick={()=>{setFailure('');manual()}}>手动录入</button>}
        <button type="button" className="compose-fold-btn" aria-label="收起输入框" disabled={disabled}
          onClick={()=>{update(value);setCollapsed(true)}}><ChevronDown size={18}/></button>
      </div>
    </div>
    <input type="file" ref={input} accept="image/*" hidden onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if(file) void load(file)
    }}/>
    <div className="compose-media">
      {photo ? <div className="compose-thumb">
        <img src={photo.thumbnail} alt="待识别照片"/>
        <button type="button" aria-label="删除照片" disabled={disabled}
          onClick={()=>{setFailure('');update({text,reference:value.reference})}}><X size={13} strokeWidth={3}/></button>
      </div> : <button type="button" className="compose-photo" disabled={disabled}
        onClick={()=>setPanel('source')}><ImagePlus size={18}/>{loading ? '正在准备照片…' : '识别食物照片'}</button>}
    </div>
    {(failure || error) && <div className="compose-error">
      <p role="alert">{failure || error}</p>
      {!failure && !error.includes('未发送') && <button type="button" onClick={()=>setPanel('settings')}>去设置</button>}
      <button type="button" disabled={disabled} onClick={()=>{setFailure('');manual()}}>手动录入</button>
    </div>}
    <div className="compose-input">
      {progress ? <>
        <span role="status"><LoaderCircle size={17} className="animate-spin"/>{progress}</span>
        <button type="button" className="estimate-stop" onClick={stop}>停止</button>
      </> : <>
        <textarea rows={1} aria-label="饮食描述" placeholder="例：我今天中午吃了 1 个汉堡" maxLength={500}
          value={text} disabled={disabled} onChange={e=>{
            setFailure('')
            update({...value,text:e.target.value})
            e.target.style.height='auto'
            e.target.style.height=e.target.scrollHeight+'px'
          }}/>
        <button type="button" className="compose-send" aria-label="发送" disabled={!ready || disabled}
          onClick={()=>{setFailure('');send()}}><ArrowUp size={24} strokeWidth={2.3}/></button>
      </>}
    </div>
    {panel && <Options close={()=>setPanel(undefined)} pick={panel==='source' ? pick : undefined} choice={choice}/>}
  </section>
}
