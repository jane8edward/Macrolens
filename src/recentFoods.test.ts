import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { Diary } from './db'
import { foodKey, parseFood, quantify, recentDraft, updateDraft, type Food, type Meal } from './nutrition'

function food(name:string, grams=100):Food {
  return {source:'ai',confidence:'高',name,grams,...quantify({protein:3,carbs:20,fat:1})}
}

describe('最近吃过',()=>{
  it('名称去重不受空格、全半角和英文大小写影响，保留做法差异',()=>{
    expect(foodKey(' ＡＢＣ 牛奶 ')).toBe(foodKey('abc牛奶'))
    expect(foodKey('煎豆腐')).not.toBe(foodKey('炖豆腐'))
  })
  it('按实际饮食日和当天记录时间排序，同一天有多条时先去重再截取，删除或改名后更新',async()=>{
    const db=new Diary('recent-test')
    function entry(id:string,date:string,createdAt:number,foods:Food[]):Meal {
      return {id,date,createdAt,foods,type:'午餐',totals:foods[0]}
    }
    try {
      expect(await db.recentFoods()).toEqual([])
      const latest=entry('a','2026-12-20',9,[food('米饭',150),food('煎豆腐')])
      await db.meals.bulkAdd([entry('z','2026-12-20',1,[food('米 饭'),food('鸡蛋')]),latest,
        entry('b','2026-12-19',20,[food('牛奶'),food('米饭',300)])])
      expect(await db.recentFoods(1)).toEqual([latest.foods[0]])
      expect((await db.recentFoods()).map(f=>f.name)).toEqual(['米饭','煎豆腐','鸡蛋','牛奶'])
      await db.edit(latest,latest.date,'晚餐',[food('糙米饭')])
      expect((await db.recentFoods()).map(f=>f.name)).toEqual(['糙米饭','米 饭','鸡蛋','牛奶'])
      await db.remove((await db.meals.get('a'))!)
      expect((await db.recentFoods()).map(f=>f.name)).toEqual(['米 饭','鸡蛋','牛奶'])
    } finally {
      await db.delete()
    }
  })
  it('复用 AI 食物可改名、按份量换算，历史食物不变',()=>{
    const original=food('米饭')
    const row=updateDraft(recentDraft(original),{name:'白米饭',grams:'150'})
    expect(parseFood(row)).toEqual({name:'白米饭',source:'manual',grams:150,protein:4.5,carbs:30,fat:1.5,kcal:151.5})
    expect(original).toEqual(food('米饭'))
    expect(typeof parseFood({...row,grams:''})).toBe('string')
  })
})
