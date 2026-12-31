import { useEffect, useRef, useState } from 'react'
import { Camera, Image as ImageIcon, LoaderCircle, X } from 'lucide-react'
import { friendly, native, scanLabel } from './aiProvider'
import { useBackHandler } from './backNav'
import { fromPhone, preparePhoto } from './photo'
import { flagship, type Model } from './visionConfig'
import type { Food } from './nutrition'

type Props={model:Model;close:()=>void;read:(food:Food,image:string)=>void}

export function LabelReader({model,close,read}:Props) {
  const ref=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const task=useRef<AbortController|null>(null)
  const [photo,setPhoto]=useState('')
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')
  const busy=!!progress
  const paid=model===flagship
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>{task.current?.abort();dialog.close()}
  },[])
  useBackHandler(true,close)
  function run(start:string,work:(signal:AbortSignal)=>Promise<void>) {
    if(task.current) return
    const controller=new AbortController()
    task.current=controller
    setError('')
    setProgress(start)
    void work(controller.signal).finally(()=>{
      if(task.current===controller) {task.current=null;setProgress('')}
    })
  }
  function load(camera:boolean,file?:File) {
    run('正在准备照片…',async signal=>{
      try {
        const source=file ?? await fromPhone(camera)
        if(!source || signal.aborted) return
        const image=await preparePhoto(source)
        if(!signal.aborted) setPhoto(image.upload)
      } catch(e) {
        if(!signal.aborted) setError(e instanceof Error ? e.message : '无法读取照片，请重新选择。')
      }
    })
  }
  function pick(camera:boolean) {
    if(native) return load(camera)
    const el=input.current!
    if(camera) el.setAttribute('capture','environment')
    else el.removeAttribute('capture')
    el.click()
  }
  function scan() {
    run('正在读取成分表…',async signal=>{
      try {
        const food=await scanLabel(photo,model,paid,signal,()=>{
          if(!signal.aborted) setProgress('正在重试，最后一次…')
        })
        if(!signal.aborted) read(food,photo)
      } catch(e) {
        if(!signal.aborted) setError(friendly(e))
      }
    })
  }
  return <dialog ref={ref} className="meal-sheet label-reader" aria-label="识别营养成分表"
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div>
      <div className="sheet-title">
        <h2>识别营养成分表</h2>
        <button type="button" aria-label="关闭识别" onClick={close}><X size={20}/></button>
      </div>
      <input type="file" accept="image/*" hidden ref={input} aria-label="营养成分表照片"
        onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)load(false,file)}}/>
      {!photo ? <>
        <p className="sheet-hint">拍清表头、单位和整张营养成分表，尽量避开反光。</p>
        <div className="source-buttons">
          <button type="button" disabled={busy} onClick={()=>pick(false)}><ImageIcon size={20}/>从相册选图</button>
          <button type="button" disabled={busy} onClick={()=>pick(true)}><Camera size={20}/>拍照</button>
        </div>
      </> : <>
        <img src={photo} alt="待识别的营养成分表"/>
        <p className="sheet-hint">将压缩图片发给智谱 {model.toUpperCase()}，图片不存入食物库。{paid && '该模型按量计费，格式异常时最多重试一次。'}</p>
      </>}
      {error && <p role="alert">{error}</p>}
      {busy ? <div className="estimate-row">
        <span role="status"><LoaderCircle size={16} className="animate-spin"/>{progress}</span>
        <button type="button" className="estimate-stop" onClick={()=>{
          task.current?.abort();task.current=null;setProgress('');setError('已停止，未改动食物。')
        }}>停止</button>
      </div> : photo && <div className="action-row">
        <button type="button" className="secondary" onClick={()=>{setPhoto('');setError('')}}>重新选图</button>
        <button type="button" className="primary" onClick={scan}>开始识别</button>
      </div>}
    </div>
  </dialog>
}
