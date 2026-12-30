import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { monthDays, shiftMonth, validDay } from './calendarDates'
import { Diary, StaleMeal } from './db'
import { dailyTotal, draftFromFood, fmt, parseFood, quantify, updateDraft, type Food } from './nutrition'

const today = '2026-12-30'
const meal:Food = {name:'煎豆腐', source:'manual', grams:80, ...quantify({protein:8,carbs:2.4,fat:7.2})}
const chicken:Food = {name:'卤鸡腿', source:'ai', confidence:'中', grams:90, ...quantify({protein:16.6,carbs:3,fat:8})}

describe('月历日期',()=>{
  it('周一开始，闰年和平年日数正确',()=>{
    expect(monthDays('2024-01').leading).toBe(0)
    expect(monthDays('2026-02').leading).toBe(6)
    expect(monthDays('2024-02').days.at(-1)).toBe('2024-02-29')
    expect(monthDays('2026-02').days).toHaveLength(28)
  })
  it('月末和跨年不跳过目标月份，不选到未来',()=>{
    expect(shiftMonth('2024-03-31',-1,today)).toBe('2024-02-29')
    expect(shiftMonth('2024-01-01',-1,today)).toBe('2023-12-01')
    expect(shiftMonth('2023-12-31',1,today)).toBe('2024-01-31')
    expect(shiftMonth('2026-11-25',1,'2026-12-02')).toBe('2026-12-02')
  })
  it('不接受空值、无效日期和未来日期',()=>{
    for (const day of ['','2026-2-3','2026-02-29','2026-12-31','0000-01-01']) expect(validDay(day,today)).toBe(false)
    expect(validDay('2024-02-29',today)).toBe(true)
    expect(validDay(today,today)).toBe(true)
  })
})

describe('已保存的食物',()=>{
  it('未动的两类食物保留精度和来源',()=>{
    for (const f of [chicken,{...meal,...quantify({protein:1/3,carbs:0,fat:1/7})}])
      expect(parseFood(draftFromFood(f))).toEqual(f)
  })
  it('手动记录改重量自动缩放，切换每百克时保留本份合计',()=>{
    const half=updateDraft(draftFromFood(meal),{grams:'40'})
    expect(half).toMatchObject({protein:'4',fat:'3.6',carbs:'1.2'})
    const per100=updateDraft(half,{basis:'100g'})
    expect(per100).toMatchObject({protein:'10',fat:'9',carbs:'3'})
    expect(parseFood(per100)).toEqual(parseFood(half))
    expect(parseFood(updateDraft(per100,{protein:'11'}))).toMatchObject({protein:4.4})
    expect(typeof parseFood(updateDraft(half,{fat:'50'}))).toBe('string')
  })
  it('AI 食物改名后不能直接保存旧营养值',()=>{
    expect(parseFood(updateDraft(draftFromFood(chicken),{name:'豆腐'}))).toContain('重新估算')
  })
})

describe('本地记录',()=>{
  let db:Diary
  beforeEach(()=>{db=new Diary('unit-m3')})
  afterEach(async()=>{await db.delete()})
  it('换到已有午餐保留两条、照片和时间，重开数据库日合计不变',async()=>{
    const lunch=await db.record(today,'午餐',[meal])
    const snack=await db.record(today,'加餐',[chicken,meal],{thumbnail:'photo',note:'说明'})
    const before=await db.forDay(today)
    await db.move(snack,'午餐')
    db.close()
    await db.open()
    const after=await db.forDay(today)
    expect(after).toHaveLength(2)
    expect(after).toContainEqual(lunch)
    expect(after).toContainEqual({...snack,type:'午餐',revision:1})
    expect(dailyTotal(after,today)).toEqual(dailyTotal(before,today))
  })
  it('同天多笔先加总再舍入，零蛋白当天照常标记，跨月分开',async()=>{
    const tiny={...meal,...quantify({protein:1.24,carbs:0,fat:0})}
    await db.record(today,'早餐',[tiny])
    await db.record(today,'晚餐',[tiny])
    await db.record('2026-12-01','午餐',[{...meal,...quantify({protein:0,carbs:3,fat:0})}])
    await db.record('2026-11-30','午餐',[meal])
    const days=await db.monthProtein('2026-12')
    expect(days.size).toBe(2)
    expect(fmt(days.get(today)!)).toBe('2.5')
    expect(days.get('2026-12-01')).toBe(0)
  })
  it('跨月编辑保留编号，更新合计和月历，删除后可按原编号恢复',async()=>{
    const original=await db.record(today,'早餐',[meal],{thumbnail:'photo'})
    await expect(db.edit(original,today,'早餐',[])).rejects.toThrow()
    await db.edit(original,'2026-11-30','晚餐',[chicken],'修改')
    const [edited]=await db.forDay('2026-11-30')
    expect(edited).toMatchObject({id:original.id,thumbnail:'photo',type:'晚餐',totals:{protein:16.6},note:'修改'})
    expect((await db.monthProtein('2026-12')).size).toBe(0)
    await db.remove(edited)
    expect((await db.monthProtein('2026-11')).size).toBe(0)
    await db.restore(edited)
    await expect(db.restore(edited)).rejects.toThrow()
    expect(await db.forDay(edited.date)).toEqual([{...edited,revision:2}])
  })
  it('另一个页面打开的旧记录不能覆盖修改或复活已删除记录',async()=>{
    const original=await db.record(today,'加餐',[meal])
    await db.move(original,'早餐')
    await expect(db.edit(original,today,'晚餐',[chicken])).rejects.toBeInstanceOf(StaleMeal)
    await expect(db.remove(original)).rejects.toBeInstanceOf(StaleMeal)
    const [current]=await db.forDay(today)
    await db.remove(current)
    await expect(db.move(current,'午餐')).rejects.toBeInstanceOf(StaleMeal)
    expect(await db.meals.count()).toBe(0)
  })
})
