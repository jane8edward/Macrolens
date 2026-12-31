import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseLabel, scanLabel } from './aiProvider'
import { exportBackup, newFoods, parseBackup, restoreBackup } from './backup'
import { Diary } from './db'
import { draftFromFood, parseFood, quantify, recentDraft, updateDraft, type Food } from './nutrition'
import { labelBody, textEstimateBody } from './visionConfig'

const milk:Food={name:'A 牛奶',grams:250,unit:'ml',source:'ai',confidence:'高',...quantify({protein:8,carbs:12,fat:9})}
const label={name:'纯牛奶',amount:100,unit:'ml',protein:3.2,carbs:4.8,fat:3.6}
describe('营养成分表',()=>{
  it('按实际表头取值，支持代码块、毫升和每份，热量由营养素计算',()=>{
    const result=parseLabel('```json\n'+JSON.stringify({...label,kcal:999})+'\n```')!
    expect(result).toMatchObject({name:'纯牛奶',unit:'ml',grams:100,protein:3.2,kcal:64.4})
    const portion=updateDraft(draftFromFood(result),{basis:'100g',grams:'250'})
    expect(parseFood(portion)).toMatchObject({unit:'ml',grams:250,protein:8,carbs:12,fat:9,kcal:161})
    expect(parseLabel('{"amount":30,"unit":"g","protein":22,"carbs":3,"fat":2}')).toMatchObject({name:'',grams:30,kcal:118})
    expect(parseLabel('null')).toBeNull()
  })
  it.each([{amount:0},{unit:'份'},{fat:undefined},{carbs:-1},{protein:'12%'},{amount:5}])('拒绝模糊或错误表头和数据 %j',patch=>{
    expect(()=>parseLabel(JSON.stringify({...label,...patch}))).toThrow()
  })
  it('专用识别提示不包含普通估重要求，文本估算保留毫升',()=>{
    const text=JSON.stringify(labelBody('img'))
    expect(text).toContain('禁止估算')
    expect(text).not.toContain('盘子')
    expect(textEstimateBody({name:'牛奶',unit:'ml',grams:250}).messages[0].content).toContain('250 毫升')
  })
  it('解析失败只重试一次，图片缺失或付费未确认不发送',async()=>{
    const fetcher=vi.fn(async()=>Response.json({content:'garbled'}))
    vi.stubGlobal('fetch',fetcher)
    try {
      const retry=vi.fn(),signal=new AbortController().signal
      await expect(scanLabel('','glm-4.6v-flash',false,signal,retry)).rejects.toThrow('图片')
      await expect(scanLabel('img','glm-5.4',false,signal,retry)).rejects.toThrow('付费')
      expect(fetcher).not.toHaveBeenCalled()
      await expect(scanLabel('img','glm-4.6v-flash',false,signal,retry)).rejects.toThrow('营养成分表')
      expect(fetcher).toHaveBeenCalledTimes(2)
      expect(retry).toHaveBeenCalledOnce()
    } finally {vi.unstubAllGlobals()}
  })
})

describe('个人食物库与备份',()=>{
  let db:Diary
  beforeEach(()=>{db=new Diary('unit-library')})
  afterEach(async()=>{await db.delete()})
  it('从旧库升级保留记录，禁止同名覆盖，编辑删除不影响历史记录',async()=>{
    const old=new Dexie('unit-library')
    old.version(2).stores({meals:'id, date, createdAt',settings:''})
    await old.table('meals').add({id:'m',type:'午餐',date:'2024-01-01',foods:[milk],totals:quantify(milk),createdAt:1})
    old.close()
    const item=await db.saveFood(milk)
    expect(item.food.source).toBe('manual')
    expect(item.food.confidence).toBeUndefined()
    await expect(db.saveFood({...milk,name:'ａ牛奶'})).rejects.toThrow('同名')
    const changed=await db.saveFood({...milk,name:'另一款'},item)
    await expect(db.deleteFood(item)).rejects.toThrow('修改')
    await db.deleteFood(changed)
    await expect(db.saveFood(milk,changed)).rejects.toThrow('删除')
    expect((await db.meals.get('m'))?.foods).toEqual([milk])
    expect(await db.library.count()).toBe(0)
  })
  it('选入餐次后按毫升改份量，改营养值保留单位，默认份量独立',async()=>{
    const item=await db.saveFood(milk)
    const half=updateDraft(recentDraft(item.food),{grams:'125'})
    expect(parseFood(half)).toMatchObject({unit:'ml',protein:4,carbs:6,fat:4.5,kcal:80.5})
    expect(parseFood(updateDraft(half,{protein:'5'}))).toMatchObject({unit:'ml',protein:5})
    expect((await db.library.get(item.id))?.food.grams).toBe(250)
  })
  it('支持只有食物的备份，冲突保留本机，损坏条目不能写入，兼容旧格式',async()=>{
    const original=await db.saveFood(milk)
    const data=JSON.parse(await exportBackup(db))
    expect(data.library).toHaveLength(1)
    expect(data.meals).toEqual([])
    const {library,...old}=data
    expect(parseBackup(JSON.stringify({...old,version:1})).library).toEqual([])
    expect(()=>parseBackup(JSON.stringify({...data,library:[original,original]}))).toThrow()
    expect(()=>parseBackup(JSON.stringify({...data,library:[{...original,key:'假的'}]}))).toThrow()
    data.library[0].food.kcal=900
    const parsed=parseBackup(JSON.stringify(data))
    expect(parsed.library[0].food.kcal).toBe(161)
    await db.saveFood({...milk,name:'新名称'},original)
    expect(await newFoods(db,parsed)).toHaveLength(0)
    await db.library.clear()
    expect(await restoreBackup(db,parsed,false)).toEqual({meals:0,foods:1})
    expect(await restoreBackup(db,parsed,false)).toEqual({meals:0,foods:0})
    await db.library.clear()
    await db.saveFood(milk)
    expect(await newFoods(db,parsed)).toHaveLength(0)
  })
})
