import { describe, expect, it } from 'vitest'
import { draftFromFood, parseFood, recentDraft, updateDraft, quantify, type Food } from './nutrition'
import { parseKeepingNutrition } from './corrections'
import { adjustPortion, portionInputs } from './portion'

const chicken:Food={name:'鸡胸肉',grams:150,source:'ai',confidence:'中',...quantify({protein:46.5,carbs:0,fat:5.4})}
describe('直接修改营养值',()=>{
  it('按整份修改，其他项保留原始精度，原记录不变',()=>{
    const item={...chicken,carbs:1/3}
    expect(portionInputs(item,'portion').carbs).toBe('0.33')
    expect(adjustPortion(item,'portion',{})).toBe(item)
    const result=adjustPortion(item,'portion',{protein:'45'})
    expect(result).toMatchObject({protein:45,carbs:1/3,fat:5.4,source:'ai'})
    expect(result).not.toHaveProperty('confidence')
    expect(item.protein).toBe(46.5)
  })
  it('每百克换算回整份，改重量按新比例同步换算',()=>{
    expect(portionInputs(chicken,'100g')).toEqual({protein:'31',carbs:'0',fat:'3.6'})
    const food=adjustPortion(chicken,'100g',{protein:'30',fat:'4'})
    if (typeof food==='string') throw Error(food)
    expect(food).toMatchObject({grams:150,protein:45,fat:6,kcal:234})
    expect(parseFood({...draftFromFood(food),grams:'50'})).toMatchObject({protein:15,fat:2,kcal:78})
  })
  it('先改名和营养值，清空并重填重量时按用户改过的比例计算',()=>{
    const renamed=updateDraft(draftFromFood(chicken),{name:'鸡肉'})
    const edited=updateDraft(renamed,{protein:'45',fat:'6'})
    expect(parseKeepingNutrition(edited)).toMatchObject({name:'鸡肉',grams:150,protein:45,fat:6,kcal:234})
    const empty=updateDraft(edited,{grams:'',weightEdited:true})
    expect(typeof parseKeepingNutrition(empty)).toBe('string')
    const scaled=updateDraft(empty,{grams:'100'})
    expect(scaled).toMatchObject({protein:'30',fat:'4'})
    expect(parseKeepingNutrition(scaled)).toMatchObject({name:'鸡肉',protein:30,fat:4,kcal:156})
    expect(chicken.protein).toBe(46.5)
  })
  it('复用食物时可逐字修改小数，切换单位只转换已完成的输入',()=>{
    let row=updateDraft(recentDraft(chicken),{basis:'100g'})
    for (const fat of ['','3.']) {
      row=updateDraft(row,{fat})
      expect(row.fat).toBe(fat)
      expect(typeof parseFood(row)).toBe('string')
      expect(updateDraft(row,{basis:'portion'})).toEqual(row)
    }
    row=updateDraft(row,{fat:'3.2'})
    row=updateDraft(row,{basis:'portion'})
    expect(row).toMatchObject({fat:'4.8',protein:'46.5'})
    expect(parseFood(row)).toMatchObject({name:'鸡胸肉',grams:150,source:'manual'})
  })
  it.each(['', '-3', '4.5.6','NaN','1e3','99'])('拒绝不合法的营养值 %s',protein=>{
    expect(typeof adjustPortion(chicken,'100g',{protein})).toBe('string')
  })
})
