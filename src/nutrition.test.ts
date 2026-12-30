import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Diary } from './db'
import { blank, dailyTotal, dateKey, fmt, inferMeal, parseFood, quantify, shiftDay, sum, type Draft } from './nutrition'

const sample: Draft = {
  name: ' 鸡胸肉 ', grams:'150', protein:'31', carbs:'0', fat:'3.6', basis:'100g',
}
describe('手动记录', () => {
  it('按每百克营养换算实际份量，热量采用 4/4/9', () => {
    const item = parseFood(sample)
    if (typeof item === 'string') throw Error(item)
    expect(item).toMatchObject({name:'鸡胸肉', grams:150, protein:46.5, carbs:0, fat:5.4, source:'manual'})
    expect(item.kcal).toBeCloseTo(234.6)
  })
  it('整份合计不重复乘重量比例', () => {
    expect(parseFood({...sample, basis:'portion'})).toMatchObject({protein:31, fat:3.6, kcal:156.4})
  })
  it('不提前舍入单项，汇总后保留一位', () => {
    const item = quantify({protein:1.24, carbs:3.2, fat:0.44})
    expect(fmt(sum([item,item]).protein)).toBe('2.5')
    expect(fmt(sum([item,item]).kcal)).toBe('43.4')
  })
  it.each([{name:' '},{grams:''},{grams:'0'},{protein:'-1'},{carbs:'2a'},{fat:''},{grams:'Infinity'},{protein:'99'}])(
    '拒绝无效值 %j', patch => expect(typeof parseFood({...sample, ...patch})).toBe('string'))
  it('空表单不能保存', () => expect(typeof parseFood(blank())).toBe('string'))
  it('各餐次的时间边界', () => {
    expect([4,5,10,11,14,15,17,20,21].map(inferMeal))
      .toEqual(['加餐','早餐','早餐','午餐','午餐','加餐','晚餐','晚餐','加餐'])
  })
  it('按本地时间计算日期，跨年和闰日正常', () => {
    expect(dateKey(new Date(2026,0,1,0,10))).toBe('2026-01-01')
    expect(shiftDay('2026-01-01',-1)).toBe('2025-12-31')
    expect(shiftDay('2024-02-28',1)).toBe('2024-02-29')
  })
  it('重开数据库后可按天查询，跨日期、同餐次不覆盖', async () => {
    const db = new Diary('unit')
    const food = parseFood(sample)
    if (typeof food === 'string') throw Error(food)
    try {
      await expect(db.record('2026-01-01','早餐',[])).rejects.toThrow()
      await db.record('2026-01-01','早餐',[food, food])
      await db.record('2026-01-01','早餐',[food])
      await db.record('2026-01-02','晚餐',[food])
      db.close()
      await db.open()
      expect(await db.forDay('2026-01-01')).toHaveLength(2)
      const all = await db.meals.toArray()
      expect(dailyTotal(all, '2026-01-01').protein).toBe(139.5)
      expect(dailyTotal(all, '2026-01-02').protein).toBe(46.5)
      expect(dailyTotal(all, '2026-01-03')).toEqual({protein:0, carbs:0, fat:0, kcal:0})
    } finally {
      await db.delete()
    }
  })
})
