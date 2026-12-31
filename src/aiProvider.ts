import { z } from 'zod'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { keyValid, textEstimateModel, visionReply, vision, visionBody, labelBody, textEstimateBody, flagship, freeModel, estimatedCost, type Model, type Usage, type CorrectionItem } from './visionConfig'
import { quantify, type Food } from './nutrition'

const grams = z.number().min(0).max(10000)
const responseSchema = z.object({
  foods:z.array(z.object({
    name:z.string().trim().min(1).max(40),
    grams:grams.min(0.1), protein:grams, carbs:grams, fat:grams,
    kcal:z.number().min(0).max(90000), confidence:z.enum(['高','中','低']),
  }).refine(f => f.protein + f.carbs + f.fat <= f.grams + 1e-8)).max(40),
  note:z.string().max(800),
})

export function parseResult(raw:string) {
  const json = raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')
  const result = responseSchema.parse(JSON.parse(json))
  const foods:Food[] = result.foods.map(f => ({...f, source:'ai', ...quantify(f)}))
  return {foods, note:result.note.trim()}
}

// upload, source, and hint live only while reviewing this meal. Only thumbnail and note go to IndexedDB.
export type Review = ReturnType<typeof parseResult> & {
  thumbnail?:string; demo?:boolean; model?: Model; cost?:number; calls?:number; upload?:string; source?:Blob; hint?:string
}
export const native = Capacitor.isNativePlatform()
const storage = { key:'zhipu-api-key' }
const messages = {
  missing:'还没设置智谱 API Key，请先到设置页填写。',
  format:'请检查 API Key，粘贴完整密钥，不需要加 Bearer。',
  timeout:'识别超过 60 秒，请稍后重试或手动录入。',
  image:'图片格式或大小不合适，请重新选图。',
  network:'无法连接识别服务，请检查网络或稍后重试。',
  invalid:'服务暂不可用，请稍后再试。',
}
class UserError extends Error {}
export function friendly(error:unknown) {
  return error instanceof UserError ? error.message : messages.network
}

type Reply = {ready?:boolean; error?:keyof typeof messages; status?:number; code?:number; content?:string; usage?:Usage}

const guidance:Record<number,string> = {
  1113:'智谱提示账户欠费或余额受限。请在控制台核对账户和账单状态。',
  1211:'当前模型不可用，请检查模型名称。',
  1220:'当前密钥没有访问该接口的权限，请检查模型标准 API Key。',
  1302:'请求已被限速，请稍等再试，避免连续点击。',
  1305:'当前模型访问量过大，请稍后再试或先手动录入。',
  1308:'本周期用量已达上限，请在智谱控制台查看重置时间。',
  1309:'该编程套餐已过期，请改用模型标准 API Key。',
  1310:'本周或本月用量已达上限，请在智谱控制台查看重置时间。',
  1311:'当前套餐未开放该模型，请检查是否使用了模型标准 API Key。',
  1313:'智谱暂时限制了账户的调用频率，请查看控制台提示。',
  1314:'企业套餐已失效，请检查密钥类型。',
  1315:'当前密钥仅限企业编程套餐，请改用模型标准 API Key。',
}

function apiError(status:number,code?:number) {
  const reason = code && guidance[code]
  const prefix = code ? '智谱 ' + code : 'HTTP ' + status
  if (reason) return prefix + ' · ' + reason
  if (code && code >= 1316 && code <= 1321) return prefix + ' · 套餐用量已达上限，请查看控制台的重置时间和账户限制。'
  if (status === 401 || status === 403) return prefix + ' · 智谱鉴权失败，请检查模型标准 API Key 和使用权限。'
  if (status === 429) return prefix + ' · 智谱暂时限制了请求，具体原因未确认。请稍后再试。'
  return prefix + ' · 智谱暂时无法识别，请稍后再试或手动录入。'
}
async function local(action:string, body:object, signal?:AbortSignal):Promise<Reply> {
  if (!import.meta.env.DEV) throw new UserError('请通过本机开发服务或安卓应用使用 AI 识别。')
  const res = await fetch('/api/vision/' + action, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal,
  })
  if (!res.ok) throw new UserError(messages.network)
  const data:Reply = await res.json()
  if (data.error) throw new UserError(messages[data.error] || messages.invalid)
  return data
}
export async function hasKey() {
  if (native) return keyValid((await Preferences.get(storage)).value)
  return !!(await local('status', {})).ready
}
export async function setKey(input:string) {
  const value = input.trim()
  if (input !== '' && !keyValid(value)) throw new UserError(messages.format)
  if (native) {
    if (value) await Preferences.set({...storage, value})
    else await Preferences.remove(storage)
  } else {
    const result = await local('key', {key:value})
    if (result.ready !== !!value) throw new UserError('保存失败，请重试。')
  }
}

type Options = {model:Model; hint:string; paid:boolean; corrections?:CorrectionItem[]}
async function request(image:string, signal:AbortSignal, options:Options, label=false) {
  if (options.model === flagship && !options.paid) throw new UserError('请先确认付费识别。')
  let response: Reply
  if (native) {
    const {value} = await Preferences.get(storage)
    if (!keyValid(value)) throw new UserError(messages.missing)
    signal.throwIfAborted()
    const res = await CapacitorHttp.post({
      url:vision.endpoint, data:label ? labelBody(image,{...vision,model:options.model}) : visionBody(image,{...vision,model:options.model},options.hint,options.corrections), connectTimeout:vision.timeout,
      readTimeout:vision.timeout, disableRedirects:true,
      headers:{Authorization:'Bearer ' + value,'Content-Type':'application/json'},
    })
    response = visionReply(res.status,res.data)
  } else {
    response = await local(label ? 'label' : 'recognize', {image,...options}, signal)
  }
  const {status,code,content} = response
  if ((status !== undefined && status !== 200) || code) throw new UserError(apiError(status ?? 200,code))
  return {content:content || '',usage:response.usage}
}

async function timed<T>(cancel:AbortSignal, run:(signal:AbortSignal)=>Promise<T>) {
  const abort = new AbortController()
  const stop = () => abort.abort()
  cancel.addEventListener('abort', stop)
  const timer = setTimeout(stop, vision.timeout)
  try {
    return await Promise.race([
      run(abort.signal),
      new Promise<never>((_,reject) => abort.signal.addEventListener('abort', () =>
        reject(new UserError(messages.timeout)), {once:true})),
    ])
  } catch (e) {
    if (abort.signal.aborted) throw new UserError(messages.timeout)
    throw e
  } finally {
    clearTimeout(timer)
    cancel.removeEventListener('abort',stop)
  }
}

export async function recognize(image:string, signal:AbortSignal, retry:()=>void,
  options:Options = {model:freeModel,hint:'',paid:false}) {
  let cost:number | undefined = 0
  for (let pass=0; pass<2; pass++) {
    signal.throwIfAborted()
    const {content,usage} = await timed(signal, s => request(image,s,options))
    if (options.model === flagship) {
      if (usage && cost !== undefined) cost += estimatedCost(usage)
      else cost = undefined
    }
    let result
    try {
      result = parseResult(content)
    } catch {
      if (pass === 0) { retry(); continue }
      throw new UserError('两次都没能读懂识别结果。请调整内容或手动录入。')
    }
    if (options.corrections) {
      const expected = options.corrections.filter(item => item.reestimate)
      if (result.foods.length !== expected.length || expected.some((item,i) => item.name !== result.foods[i].name)) {
        throw new UserError('AI 返回的菜名与修改后的清单不一致，未套用结果。请重试或手动填写。')
      }
    }
    if (!result.foods.length) throw new UserError('没找到食物，请补充描述、换张照片或手动录入。')
    return {...result, model:options.model, cost, calls:pass+1}
  }
  throw new UserError(messages.invalid)
}

const labelSchema=z.object({
  name:z.string().trim().max(40).default(''),amount:grams.min(0.1),unit:z.enum(['g','ml']),
  protein:grams,carbs:grams,fat:grams,
}).refine(f=>f.protein+f.carbs+f.fat<=f.amount+1e-8)

export function parseLabel(raw:string):Food|null {
  const parsed=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))
  if(parsed===null) return null
  const label=labelSchema.parse(parsed)
  return {name:label.name,grams:label.amount,...(label.unit==='ml' && {unit:'ml'}),source:'manual',...quantify(label)}
}

export async function scanLabel(image:string,model:Model,paid:boolean,signal:AbortSignal,retry:()=>void) {
  if(!image) throw new UserError(messages.image)
  for(let pass=0;pass<2;pass++) {
    signal.throwIfAborted()
    const {content}=await timed(signal,s=>request(image,s,{model,hint:'',paid},true))
    let result
    try { result=parseLabel(content) } catch {
      if(!pass) {retry();continue}
    }
    if(result) return result
    break
  }
  throw new UserError('没能读清完整的营养成分表，请拍清表头和三项营养值，或手动填写。')
}

async function requestEstimate(name:string, grams:number | undefined, signal:AbortSignal, unit?:'ml') {
  let response: Reply
  if (native) {
    const {value} = await Preferences.get(storage)
    if (!keyValid(value)) throw new UserError(messages.missing)
    signal.throwIfAborted()
    const res = await CapacitorHttp.post({
      url:vision.endpoint, data:textEstimateBody({name,grams,unit}), connectTimeout:vision.timeout,
      readTimeout:vision.timeout, disableRedirects:true,
      headers:{Authorization:'Bearer ' + value,'Content-Type':'application/json'},
    })
    response = visionReply(res.status,res.data)
  } else {
    response = await local('estimate', {name,grams,unit}, signal)
  }
  const {status,code,content} = response
  if ((status !== undefined && status !== 200) || code) throw new UserError(apiError(status ?? 200,code))
  return content || ''
}

export async function estimateByName(name:string, grams:number | undefined, signal:AbortSignal, retry:()=>void, unit?:'ml') {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 40) throw new UserError('请先填写 40 字以内的食物名称。')
  if (grams !== undefined && (!Number.isFinite(grams) || grams < 0.1 || grams > 10000)) {
    throw new UserError('请填写 0.1 到 10000 之间的食物克数，或留空由 AI 估算。')
  }
  for (let pass=0; pass<2; pass++) {
    signal.throwIfAborted()
    const content = await timed(signal, s => requestEstimate(trimmed,grams,s,unit))
    let result
    try {
      result = parseResult(content)
      if (result.foods.length !== 1) throw Error('count')
    } catch {
      if (pass === 0) { retry(); continue }
      throw new UserError('两次都没能读懂估算结果。请稍后重试或手动填写。')
    }
    const base = result.foods[0]
    const targetGrams = grams ?? base.grams
    const scaled = grams !== undefined && Math.abs(base.grams - grams) > 1e-6
      ? quantify(base, grams / base.grams) : quantify(base)
    const food:Food = {name:trimmed, grams:targetGrams, ...(unit && {unit}), source:'manual', ...scaled}
    return {food, note:result.note, model:textEstimateModel}
  }
  throw new UserError(messages.invalid)
}
