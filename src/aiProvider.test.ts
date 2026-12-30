import {afterEach, describe, expect, it, vi} from 'vitest'
import {blank, parseFood} from './nutrition'
import {parseResult, recognize, estimateByName} from './aiProvider'
import {textEstimateBody, vision, visionOptions, visionReply} from './visionConfig'
import {handleVision} from '../server/vision'
import {mkdtemp, readFile, writeFile, unlink, rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const sample = {name:'鸡胸肉',grams:150,protein:46.5,carbs:0,fat:5.4,kcal:235,confidence:'中'}
const pack = (food:unknown) => JSON.stringify({foods:[food],note:'按碗估算'})
const raw = pack(sample)
const signal = new AbortController().signal
const image = 'data:image/jpeg;base64,/9j/AAAA'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
describe('模型响应校验', () => {
  it.each([raw, '```json\n'+raw+'\n```', '  ```JSON\n'+raw+'\n``` ', '```'+raw+'```'])('接收普通和带代码块的 JSON %#', text => {
    const result = parseResult(text)
    expect(result.foods[0].kcal).toBeCloseTo(234.6)
    expect(result.foods[0].source).toBe('ai')
    expect(result.note).toBe('按碗估算')
  })
  it.each(['乱码','{}',pack({name:'缺字段'}),pack({...sample,grams:-1}),pack({...sample,fat:200}),
    pack({...sample,protein:'1'}),pack({...sample,confidence:'?'}),pack({...sample,kcal:-1}),pack({...sample,name:' '})])(
    '拒绝缺失字段、越界和乱码 %#', text => expect(() => parseResult(text)).toThrow())
  it('重复调整重量时使用原始比例，改名后不再使用旧营养值', () => {
    const estimate = parseResult(raw).foods[0]
    expect(parseFood({...blank(),name:'煎豆腐',grams:'150',estimate})).toMatch(/请重新估算/)
    for (const grams of ['100','50','150']) {
      const item = parseFood({...blank(), name:estimate.name,grams,estimate})
      if (typeof item === 'string') throw Error(item)
      expect(item.name).toBe('鸡胸肉')
      expect(item.protein).toBeCloseTo(Number(grams)*0.31)
      expect(item.fat).toBeCloseTo(Number(grams)*0.036)
      expect(item.kcal).toBeCloseTo(Number(grams)*1.564)
    }
  })
})
describe('识别流程', () => {
  function mock(...responses:object[]) {
    const fetcher = vi.fn(async () => Response.json(responses.shift() ?? {}))
    vi.stubGlobal('fetch',fetcher)
    return fetcher
  }
  it.each([[1302,'限速'], [1305,'访问量过大'], [1113,'账户欠费'], [1308,'用量已达上限'],[1311,'套餐未开放']] as const)(
    '区分 HTTP 429 下的业务原因 %s 且不重发', async (code, text)=>{
      const reply = visionReply(429, {error:{code:String(code),message:'private'}})
      expect(reply).toEqual({status:429,code})
      const fetcher = mock(reply)
      await expect(recognize(image,signal,vi.fn())).rejects.toThrow(text)
      expect(fetcher).toHaveBeenCalledOnce()
    })
  it('没有智谱错误码时不给出余额判断',async ()=>{
    mock(visionReply(429,'<html>busy</html>'))
    await expect(recognize(image,signal,vi.fn())).rejects.toThrow('具体原因未确认')
  })
  it('支持原生字符串错误响应和数字错误码',()=>{
    expect(visionReply(429,JSON.stringify({error:{code:1305}}))).toEqual({status:429,code:1305})
  })
  it('付费模型必须经过显式确认',async ()=>{
    const fetcher=mock()
    await expect(recognize(image,signal,vi.fn(),{model:'glm-5.4',hint:'',paid:false})).rejects.toThrow('确认付费')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('纠错响应漏项、擅自改名或多出其他食物时不覆盖，且不重复计费',async ()=>{
    const corrections = [{name:'煎豆腐',reestimate:true}]
    for (const foods of [[sample],[],[{...sample,name:'煎豆腐'},sample]]) {
      const fetcher = mock({content:JSON.stringify({foods,note:''})})
      await expect(recognize(image,signal,vi.fn(),{model:'glm-5.4',paid:true,hint:'',corrections}))
        .rejects.toThrow('不一致')
      expect(fetcher).toHaveBeenCalledOnce()
    }
  })
  it('汇总两次请求用量，扣除缓存命中的差价',async ()=>{
    const reply = (content:string)=>visionReply(200,{choices:[{message:{content}}],usage:{
      prompt_tokens:2000, completion_tokens:1000, prompt_tokens_details:{cached_tokens:500},
    }})
    mock(reply('bad'),reply(raw))
    const result=await recognize(image,signal,vi.fn(),{model:'glm-5.4',hint:'',paid:true})
    expect(result.cost).toBeCloseTo(0.082)
    expect(result.calls).toBe(2)
  })
  it('部分返回缺少用量时不虚报费用',async ()=>{
    mock({content:'bad'},{content:raw,usage:{input:2000,output:1000,cached:0}})
    const result=await recognize(image,signal,vi.fn(),{model:'glm-5.4',hint:'',paid:true})
    expect(result.cost).toBeUndefined()
  })
  it('解析失败重试一次后成功',async () => {
    const fetcher = mock({content:'bad'},{content:raw})
    const retry = vi.fn()
    await expect(recognize(image,signal,retry)).resolves.toMatchObject({note:'按碗估算'})
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(retry).toHaveBeenCalledOnce()
  })
  it('失败两次提示手动录入',async () => {
    const fetcher = mock({content:'bad'},{content:'{}'})
    await expect(recognize(image,signal,vi.fn())).rejects.toThrow('手动录入')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it.each([{status:401},{status:429},{content:'{"foods":[],"note":"未找到食物"}'}])('非解析错误不重发 %#', async response => {
    const fetcher = mock(response)
    await expect(recognize(image,signal,vi.fn())).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('每次请求最多等待 60 秒',async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch',vi.fn(() => new Promise(()=>{})))
    const result = expect(recognize(image, signal, vi.fn())).rejects.toThrow('60 秒')
    await vi.advanceTimersByTimeAsync(60_000)
    await result
  })
  it('已取消时不发请求',async () => {
    const fetcher=mock()
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(recognize(image,ctrl.signal,vi.fn())).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })
})
describe('开发代理', () => {
  it('支持指定视觉型号并拒绝意外的接收地址或付费型号', () => {
    expect(visionOptions({VISION_MODEL:'glm-4v-flash'}).model).toBe('glm-4v-flash')
    expect(() => visionOptions({VISION_MODEL:'glm-4.6v-flashx'})).toThrow()
    expect(() => visionOptions({VISION_ENDPOINT:'https://example.com/chat/completions'})).toThrow()
  })
  it('临时目录保存、替换、移除密钥，代理只返回识别文本', async () => {
    const root = await mkdtemp(join(tmpdir(),'diary-test-'))
    const file = join(root,'.env.local')
    const key = crypto.randomUUID()
    const fetcher = vi.fn(async (url:string, options:RequestInit) => {
      expect(url).toBe(vision.endpoint)
      expect(options.headers).toMatchObject({Authorization:'Bearer '+key})
      expect(JSON.parse(String(options.body))).toMatchObject({model:'glm-4.6v-flash'})
      return Response.json({choices:[{message:{content:raw}}],debug:key})
    })
    vi.stubGlobal('fetch',fetcher)
    try {
      await writeFile(file,'KEEP_ME=1\n')
      expect(await handleVision(root,'/recognize',{image},signal)).toEqual({error:'missing'})
      await handleVision(root,'/key',{key:crypto.randomUUID()},signal)
      await handleVision(root,'/key',{key},signal)
      expect(await handleVision(root,'/status',{},signal)).toEqual({ready:true})
      expect(await handleVision(root,'/recognize',{image:'http://invalid'},signal)).toEqual({error:'image'})
      expect(await handleVision(root,'/recognize',{image},signal)).toEqual({content:raw})
      expect(fetcher).toHaveBeenCalledOnce()
      await handleVision(root,'/key',{key:''},signal)
      expect(await readFile(file,'utf8')).toBe('KEEP_ME=1\n')
    } finally {
      await unlink(file)
      await rmdir(root)
    }
  })
  it('按食物名称估算使用 glm-4-air-250414 纯文本模型，支持留空默认 50 克与指定克数', async () => {
    const emptyBody = textEstimateBody({name:'鸡胸肉'})
    expect(emptyBody.model).toBe('glm-4-air-250414')
    expect(emptyBody).not.toHaveProperty('thinking')
    expect(typeof emptyBody.messages[0].content).toBe('string')
    expect(emptyBody.messages[0].content).toContain('50 克')
    const weighedBody = textEstimateBody({name:'半截玉米', grams:120})
    expect(weighedBody.model).toBe('glm-4-air-250414')
    expect(weighedBody.messages[0].content).toContain('120 克')

    const fetcher = vi.fn(async (_url:string, opts:RequestInit) => {
      const payload = JSON.parse(String(opts.body))
      expect(payload).toEqual({name:'半截玉米', grams:150})
      return Response.json({content:JSON.stringify({foods:[
        {name:'玉米', grams:100, protein:4, carbs:22.8, fat:1.2, kcal:118, confidence:'中'},
      ], note:'按熟玉米估算'})})
    })
    vi.stubGlobal('fetch', fetcher)
    const res = await estimateByName(' 半截玉米 ', 150, signal, vi.fn())
    expect(res.model).toBe('glm-4-air-250414')
    expect(res.food.name).toBe('半截玉米')
    expect(res.food.source).toBe('manual')
    expect(res.food.grams).toBe(150)
    expect(res.food.protein).toBeCloseTo(6)
    expect(res.food.carbs).toBeCloseTo(34.2)
    expect(res.food.fat).toBeCloseTo(1.8)
    expect(res.food.kcal).toBeCloseTo(177)
    expect(res.note).toBe('按熟玉米估算')

    await expect(estimateByName('  ', undefined, signal, vi.fn())).rejects.toThrow('食物名称')
    await expect(estimateByName('玉米', 0, signal, vi.fn())).rejects.toThrow('克数')

    const retry = vi.fn()
    const retried = vi.fn()
      .mockResolvedValueOnce(Response.json({content:'{"foods":[],"note":""}'}))
      .mockResolvedValueOnce(Response.json({content:JSON.stringify({foods:[
        {name:'鸡胸肉', grams:50, protein:15.5, carbs:0, fat:1.8, kcal:78.2, confidence:'中'},
      ], note:'默认按 50 克估算'})}))
    vi.stubGlobal('fetch', retried)
    const fallback = await estimateByName('鸡胸肉', undefined, signal, retry)
    expect(retry).toHaveBeenCalledOnce()
    expect(fallback.food.grams).toBe(50)
    expect(fallback.food.protein).toBeCloseTo(15.5)

    const root = await mkdtemp(join(tmpdir(),'diary-est-'))
    const file = join(root,'.env.local')
    const key = crypto.randomUUID()
    const upstream = vi.fn(async (_url:string, opts:RequestInit) => {
      const body = JSON.parse(String(opts.body))
      expect(body.model).toBe('glm-4-air-250414')
      expect(typeof body.messages[0].content).toBe('string')
      return Response.json({choices:[{message:{content:raw}}]})
    })
    vi.stubGlobal('fetch', upstream)
    try {
      expect(await handleVision(root,'/estimate',{name:'半截玉米'},signal)).toEqual({error:'missing'})
      await handleVision(root,'/key',{key},signal)
      expect(await handleVision(root,'/estimate',{name:''},signal)).toEqual({error:'invalid'})
      expect(await handleVision(root,'/estimate',{name:'玉米',grams:-1},signal)).toEqual({error:'invalid'})
      expect(await handleVision(root,'/estimate',{name:'半截玉米',model:'glm-5.4',paid:true},signal)).toEqual({content:raw})
      expect(upstream).toHaveBeenCalledOnce()
    } finally {
      await unlink(file).catch(()=>{})
      await rmdir(root)
    }
  })
})
