import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { difference, emptyGoals, goalSchema, inputValue, reached, recommend, type Goals } from './goals'
import { Diary } from './db'
import { exportBackup, newRecords, parseBackup, restoreBackup } from './backup'
import { quantify, type Food } from './nutrition'

describe('目标和进度',()=>{
  it('按体重乘 1.8 计算，保留到 0.1 克',()=>{
    expect(recommend(70)).toBe(126)
    expect(recommend(68.3)).toBe(122.9)
  })
  it('可手动填或留空，拒绝无效数值',()=>{
    expect(inputValue('  ','fat')).toBeUndefined()
    expect(inputValue('123.5','protein')).toBe(123.5)
    for(const value of ['0','-2','12.99','1e3','abc','NaN','Infinity'])
      expect(()=>inputValue(value,'weight')).toThrow()
    expect(goalSchema.safeParse({...emptyGoals,减脂:{kcal:-1}}).success).toBe(false)
  })
  it('没有目标时不标绿，达标用原始总量判断',()=>{
    expect(reached(10)).toBe(false)
    expect(reached(125.99,126)).toBe(false)
    expect(reached(126,126)).toBe(true)
    expect(reached(126.2,126)).toBe(true)
    expect(reached(126-1e-12,126)).toBe(true)
  })
  it('蛋白质、热量显示剩余、达标及超出',()=>{
    expect(difference(80,126,'protein')).toBe('还差 46 g')
    expect(difference(150,126,'protein')).toBe('已达标')
    expect(difference(1700,2000,'kcal')).toBe('剩余 300 kcal')
    expect(difference(2000,2000,'kcal')).toBe('已达标')
    expect(difference(2085.5,2000,'kcal')).toBe('超出 85.5 kcal')
  })
})

const goals:Goals={mode:'减脂',weight:70,增肌:{protein:126,kcal:2600},减脂:{protein:130,kcal:2000}}
const food:Food={name:'米饭',grams:100,source:'ai',confidence:'中',...quantify({protein:2.6,carbs:26,fat:0.2})}
const day='2025-02-01'
describe('升级与备份',()=>{
  let db:Diary
  beforeEach(()=>{db=new Diary('unit-m4')})
  afterEach(async()=>{await db.delete()})
  it('从 M3 库升级保留所有记录，可新增目标',async()=>{
    const old=new Dexie('unit-m4')
    old.version(1).stores({meals:'id, date, createdAt'})
    await old.table('meals').add({id:'old',type:'午餐',date:day,foods:[food],totals:quantify(food),createdAt:1})
    old.close()
    expect(await db.goals()).toEqual(emptyGoals)
    await db.settings.put(goals,'goals')
    expect((await db.forDay(day))[0].id).toBe('old')
    expect(await db.goals()).toEqual(goals)
  })
  it('导出仅包含目标、体重、记录与缩略图，无凭据',async()=>{
    await db.settings.put(goals,'goals')
    await db.settings.put({...emptyGoals,apiKey:'never-export'} as Goals,'unrelated')
    const original=await db.record(day,'午餐',[food],{thumbnail:'data:image/jpeg;base64,/9j/2Q==',note:'说明'})
    const text=await exportBackup(db)
    expect(text).not.toContain('never-export')
    expect(text).not.toContain('apiKey')
    const backup=parseBackup(text)
    expect(backup.goals).toEqual(goals)
    expect(backup.meals).toEqual([original])
  })
  it('同编号保留本机修改，重新导入不重复，目标可单独恢复',async()=>{
    const original=await db.record(day,'午餐',[food])
    await db.settings.put(goals,'goals')
    const backup=parseBackup(await exportBackup(db))
    await db.move(original,'加餐')
    await db.settings.put(emptyGoals,'goals')
    expect(await newRecords(db,backup)).toHaveLength(0)
    expect(await restoreBackup(db,backup,false)).toEqual({meals:0,foods:0})
    expect(await db.goals()).toEqual(emptyGoals)
    expect((await db.forDay(day))[0].type).toBe('加餐')
    await db.meals.clear()
    expect(await restoreBackup(db,backup,true)).toEqual({meals:1,foods:0})
    expect(await restoreBackup(db,backup,true)).toEqual({meals:0,foods:0})
    expect(await db.meals.count()).toBe(1)
    expect(await db.goals()).toEqual(goals)
  })
  it('重新计算热量和合计，拒绝损坏、重复编号、外链图片、错误日期或非法营养数据',async()=>{
    await db.record(day,'早餐',[food])
    const data=JSON.parse(await exportBackup(db))
    const m=data.meals[0]
    m.totals.protein=9999
    m.foods[0].kcal=9999
    const [clean]=parseBackup(JSON.stringify(data)).meals
    expect(clean.totals.protein).toBe(2.6)
    expect(clean.foods[0].kcal).toBe(food.kcal)
    for(const change of [{version:9},{meals:[m,m]},{meals:[{...m,thumbnail:'https://example.org/image'}]},
      {meals:[{...m,date:'2025-02-30'}]},{meals:[{...m,foods:[{...food,fat:200}]}]},
      {goals:{...goals,apiKey:'ignored'}}])expect(()=>parseBackup(JSON.stringify({...data,...change}))).toThrow()
    expect(()=>parseBackup('坏文件')).toThrow()
    expect(await db.meals.count()).toBe(1)
  })
  it('写入失败时回滚，旧记录和目标不变',async()=>{
    await db.record(day,'午餐',[food])
    const backup=parseBackup(await exportBackup(db))
    await db.meals.clear()
    await db.record(day,'早餐',[food])
    db.settings.hook('creating',()=>{throw new Error('模拟空间不足')})
    await expect(restoreBackup(db,backup,true)).rejects.toThrow()
    expect((await db.forDay(day)).map(m=>m.type)).toEqual(['早餐'])
    expect(await db.goals()).toEqual(emptyGoals)
  })
})
