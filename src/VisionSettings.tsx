import { useEffect, useRef, useState } from 'react'
import { friendly, hasKey, native, setKey } from './aiProvider'
import { flagship } from './visionConfig'
import { ModelPicker, useModel } from './ModelPicker'

export function VisionSettings({modelChoice,demo}:{demo?:()=>void;modelChoice?:ReturnType<typeof useModel>}) {
  const localChoice = useModel()
  const choice = modelChoice ?? localChoice
  const input = useRef<HTMLInputElement>(null)
  const [ready, setReady] = useState(false)
  const [busy,setBusy] = useState(true)
  const [message, setMessage] = useState('')
  useEffect(() => {
    hasKey().then(setReady).catch(e => setMessage(friendly(e))).finally(() => setBusy(false))
  },[])
  async function update(clear:boolean) {
    const el = input.current!
    if (busy || (!clear && !el.value.trim())) return
    setBusy(true)
    try {
      await setKey(clear ? '' : el.value)
      el.value = ''
      setReady(!clear)
      setMessage(clear ? '已移除本地密钥。' : '已保存。首次识别时验证密钥。')
    } catch (e) { setMessage(friendly(e)) }
    finally { setBusy(false) }
  }
  return <section className="panel key-panel">
    <h2>拍照识别<span>{busy ? '处理中' : ready ? '已配置' : '未配置'}</span></h2>
    <p>图文与纯文字记饮食使用此模型，切换后自动保存</p>
    <ModelPicker {...choice}/>
    {choice.model === flagship && <p className="price-note">每百万 Token 输入 8 元，输出 28 元。按实际用量计费，以智谱账单为准。</p>}
    <form onSubmit={e => {e.preventDefault(); e.stopPropagation(); void update(false)}}>
      <label>智谱 API Key
        <input ref={input} type="password" placeholder={ready ? '填入新密钥可替换' : '粘贴模型标准 API Key'}
          autoComplete="off" required spellCheck={false} maxLength={512}/>
      </label>
      <div className="flex gap-2">
        {ready && <button type="button" className="remove-key" disabled={busy} onClick={() => void update(true)}>移除密钥</button>}
        <button className="primary" disabled={busy}>保存密钥</button>
      </div>
    </form>
    {message && <p role="status">{message}</p>}
    <p>{native ? '请使用自己的密钥，费用由对应的智谱账号承担。密钥仅保存在本机应用设置中，不随备份导出。' : '密钥保存在本机开发服务的 .env.local 文件中。'}点击发送后，所选照片会压缩后与填写的文字一起交给智谱分析。</p>
    {demo && <button type="button" className="demo-link" onClick={demo}>用示例体验</button>}
  </section>
}
