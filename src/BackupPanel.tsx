import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useBackHandler } from './backNav'
import { db } from './db'
import { saveBackup } from './backupFile'
import { exportBackup, newFoods, newRecords, parseBackup, restoreBackup, type Backup } from './backup'
import { dateKey } from './nutrition'
import { fields, labels, modes, units } from './goals'

type Preview={data:Backup; count:number; foods:number}

function ImportPreview({preview,close,done}:{preview:Preview;close:()=>void;done:(message:string)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const {data,count,foods}=preview
  const [include,setInclude]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useBackHandler(true, () => { if (!busy) close() })
  async function confirm() {
    if(busy) return
    setBusy(true)
    try {
      const added=await restoreBackup(db,data,include)
      done('已导入 '+added.meals+' 条，跳过 '+(data.meals.length-added.meals)+' 条。'+
        (data.library.length?'自定义食物新增 '+added.foods+' 种。':'')+(include?'已恢复体重和目标。':'本机目标保持不变。'))
    } catch {
      setError('导入失败，本机数据没有改变。请检查剩余存储空间。')
      setBusy(false)
    }
  }
  return <dialog className="meal-sheet import-preview" ref={dialog} aria-labelledby="import-title"
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div>
      <h2 id="import-title">导入预览</h2>
      <p>备份于 {new Date(data.exportedAt).toLocaleDateString('zh-CN')} · 共 {data.meals.length} 条记录</p>
      <div className="import-info">
        <b>将新增 {count} 条，跳过 {data.meals.length-count} 条</b>
        <p>相同编号保留本机记录，不会覆盖或重复添加。</p>
        {!!data.library.length && <p>自定义食物将新增 {foods} 种，跳过 {data.library.length-foods} 种。同名或同编号保留本机版本。</p>}
      </div>
      <label><input type="checkbox" checked={include} disabled={busy} onChange={e=>setInclude(e.target.checked)}/>
        同时恢复体重和两套目标</label>
      <p>勾选后会替换本机目标，切换至{data.goals.mode}模式。体重{data.goals.weight ? ' '+data.goals.weight+' kg' : '未设置'}。</p>
      {modes.map(m=><p key={m}>{m} · {fields.filter(k=>data.goals[m][k]).map(k=>labels[k]+' '+data.goals[m][k]+units[k]).join('、') || '未设置'}</p>)}
      {error && <p role="alert">{error}</p>}
      <div className="action-row">
        <button className="secondary" disabled={busy} onClick={close}>取消</button>
        <button className="primary" disabled={busy || (!count&&!foods&&!include)} onClick={confirm}>确认导入</button>
      </div>
    </div>
  </dialog>
}

export function BackupPanel() {
  const count=useLiveQuery(()=>db.meals.count())
  const file=useRef<HTMLInputElement>(null)
  const [busy,setBusy]=useState(false)
  const [preview,setPreview]=useState<Preview>()
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  function start() {setBusy(true);setError('');setMessage('')}
  async function download() {
    start()
    try {
      const text=await exportBackup(db)
      const filename='餐记-'+dateKey()+'-'+new Date().toTimeString().slice(0,8).replaceAll(':','')+'.json'
      setMessage(await saveBackup(filename,text))
    } catch {setError('导出失败，请检查本地存储后重试。')}
    finally {setBusy(false)}
  }
  async function read(source:File) {
    start()
    try {
      const data=parseBackup(await source.text())
      for(const meal of data.meals) {
        if(!meal.thumbnail)continue
        const img=new Image()
        img.src=meal.thumbnail
        await img.decode()
        if(Math.max(img.naturalWidth,img.naturalHeight)>512)throw Error()
      }
      setPreview({data,foods:(await newFoods(db,data)).length,count:(await newRecords(db,data)).length})
    } catch {setError('无法读取备份。请选择完整的饮食备份 JSON 文件，本机数据没有改变。')}
    finally {setBusy(false)}
  }
  return <section className="panel backup-panel">
    <h2>本地备份</h2>
    <strong>共 {count ?? '…'} 条饮食记录</strong>
    <p>JSON 包含饮食记录、缩略图、自定义食物、体重和两套目标，不含密钥。文件未加密，请妥善保管。换设备或清除网站数据前请先导出。</p>
    <div className="action-row">
      <button className="secondary" disabled={busy} onClick={download}>导出备份</button>
      <button className="secondary" disabled={busy} onClick={()=>file.current?.click()}>导入备份</button>
    </div>
    <input ref={file} type="file" hidden accept=".json,application/json" aria-label="选择备份文件"
      onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
    {busy && <p role="status">正在处理备份…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <ImportPreview preview={preview} close={()=>setPreview(undefined)}
      done={text=>{setPreview(undefined);setMessage(text)}}/>}
  </section>
}
