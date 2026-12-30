import { useEffect, useRef, useState } from 'react'
import { Camera, ChevronLeft, ImagePlus, LoaderCircle, ScanLine, ShieldCheck } from 'lucide-react'
import { friendly, hasKey, native, parseResult, recognize, type Review } from './aiProvider'
import { fromPhone, preparePhoto, type Photo } from './photo'
import { ModelPicker, useModel } from './ModelPicker'
import { VisionSettings } from './VisionSettings'
import { prettyDate, type MealType } from './nutrition'
import { flagship } from './visionConfig'

type Props = {
  meal:MealType; day:string; close:()=>void; manual:(thumb?:string)=>void
  review:(result:Review)=>void
}

function example(): Review {
  return {
    thumbnail:'/bowl.png', demo:true,
    ...parseResult(JSON.stringify({
      foods:[
        {name:'鸡胸肉',grams:150,protein:46.5,carbs:0,fat:5.4,kcal:235,confidence:'中'},
        {name:'米饭',grams:100,protein:2.6,carbs:25.9,fat:0.3,kcal:117,confidence:'低'},
      ],
      note:'模拟数据，仅供试用。米饭份量根据碗的大小估算。',
    })),
  }
}
export function Capture({meal, day, close, manual, review}:Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | null>(null)
  const [photo, setPhoto] = useState<Photo>()
  const choice = useModel()
  const paid = choice.model === flagship
  const [hint,setHint] = useState('')
  const [ready,setReady] = useState<boolean>()
  const [settings,setSettings] = useState(false)
  const [progress,setProgress] = useState('')
  const [error,setError] = useState('')
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => {task.current?.abort(); el.close()}
  },[])
  useEffect(()=>{
    if (settings) return
    let active = true
    hasKey().then(ok => { if (active) setReady(ok) }).catch(e => {
      if (active) setError(friendly(e))
    })
    return () => {active=false}
  },[settings])
  function back() {
    if (!settings) return close()
    setReady(undefined)
    setError('')
    setSettings(false)
  }
  async function load(file?:Blob, camera=false) {
    setError('')
    setProgress('正在准备照片…')
    try {
      const source = file ?? await fromPhone(camera)
      if (source) {
        setHint('')
        setPhoto(await preparePhoto(source))
      }
    } catch (e) {
      setPhoto(undefined)
      setError(e instanceof Error ? e.message : '读取失败，请重新选择照片。')
    } finally { setProgress('') }
  }
  async function identify() {
    if (!photo || task.current) return
    const controller = new AbortController()
    task.current = controller
    setProgress('正在识别食物和份量…')
    setError('')
    try {
      const result = await recognize(photo.upload, controller.signal, () => setProgress('正在重试，最后一次…'),
        {model:choice.model, paid, hint:hint.trim()})
      if (!controller.signal.aborted) review({...result, thumbnail:photo.thumbnail, upload:photo.upload, hint:hint.trim()})
    } catch (e) {
      if (!controller.signal.aborted) setError(friendly(e))
    } finally {
      task.current = null
      setProgress('')
    }
  }
  return <dialog ref={modal} className="capture" aria-labelledby="capture-title" onCancel={e=>{e.preventDefault();back()}}>
    <div className="editor-top">
      <button aria-label="返回" onClick={back}><ChevronLeft/></button>
      <h1 id="capture-title">{settings ? '识别设置' : '拍照识别'}</h1>
      <span className="capture-meal">{prettyDate(day)} · <b>{meal}</b></span>
    </div>
    <div className="capture-body">
      {settings ? <VisionSettings modelChoice={choice}/> : <>
      <input hidden type="file" ref={picker} accept="image/*" onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void load(file)
      }}/>
      <div className={photo ? 'preview selected-photo' : 'preview'}>
        {photo ? <img src={photo.thumbnail} alt="待识别照片"/> :
          <><img src="/bowl.png" alt="" className="sample-bowl"/>
            <b>拍下完整的一餐</b><p>带上碗沿或筷子，方便估算份量</p></>}
        {progress && <div className="scanning" role="status"><LoaderCircle className="animate-spin"/>{progress}</div>}
      </div>
      {error && <p className="scan-error" role="alert">{error}</p>}
      {!progress && <>
        {photo && <div className="scan-options">
          <ModelPicker model={choice.model} select={m => {choice.select(m);setError('')}}/>
          <label>食材或做法（选填）
            <input value={hint} maxLength={100} placeholder="如：煎豆腐，少油" onChange={e => setHint(e.target.value)}/>
          </label>
          {paid && <p className="price-note">按用量计费。返回格式异常时自动重试一次，可能计费两次。取消或超时也可能产生费用。</p>}
        </div>}
        <div className="picker-buttons">
          {native && <button className="primary" onClick={() => void load(undefined,true)}><Camera size={20}/>拍照</button>}
          <button className={photo || native ? 'secondary' : 'primary'}
            onClick={() => native ? void load() : picker.current?.click()}> <ImagePlus size={20}/>{photo ? '重新选图' : '从相册选图'}</button>
          {photo && ready === true && <button className="primary" onClick={identify}><ScanLine size={20}/>{paid ? '付费识别' : '开始识别'}</button>}
        </div>
        {ready === false && <div className="setup">
          <div><strong>还没填写 API Key</strong><p>填好密钥后即可识别照片</p></div>
          <button onClick={()=>setSettings(true)}>去设置</button>
        </div>}
        {error && ready !== false && <button className="link-btn" onClick={()=>setSettings(true)}>检查识别设置</button>}
      </>}
      <p className="privacy"><ShieldCheck size={17}/><span>确认识别后，压缩照片和食材说明会发给智谱。保存时只在本地保留缩略图。</span></p>
      <div className="scan-links">
        <button onClick={() => {task.current?.abort();manual(photo?.thumbnail)}}>手动录入</button>
        {!progress && <button onClick={() => review(example())}>用示例体验</button>}
      </div>
      <p className="estimate-notice">营养数据为 AI 估算，仅供参考</p>
      </>}
    </div>
  </dialog>
}
