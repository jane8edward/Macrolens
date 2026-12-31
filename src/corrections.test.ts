import { describe, it, expect } from 'vitest'
import { blank, recentDraft, parseFood, renamed, type Draft, type Food } from './nutrition'
import { applyNameEstimate, applyCorrections, buildCorrections, userWeight, parseKeepingNutrition } from './corrections'
import { validCorrections } from './visionConfig'

const wrong:Food = {name:'炖鸡肉',grams:150,protein:40,carbs:2,fat:10,kcal:258,source:'ai'}
const tofu:Food = {name:'煎豆腐',grams:100,protein:10,carbs:3,fat:9,kcal:133,source:'ai'}
const renamedTofu:Draft = {...blank(),name:tofu.name,grams:'150',estimate:wrong}
const rice:Draft = {...blank(),name:'米饭',grams:'90',estimate:{...wrong,name:'米饭'}}
const manual:Draft = {...blank(),name:'牛奶',grams:'100',protein:'3',fat:'3',carbs:'5'}

describe('改名后直接保存',()=>{
  it('仅改名称，保留原重量、营养精度、来源和可信度',()=>{
    const estimate:Food={...wrong,name:'炖鸡肉（去皮）',protein:40.123456789,confidence:'中'}
    const row={...renamedTofu,estimate,name:' 鸡肉 '}
    expect(parseKeepingNutrition(row)).toEqual({...estimate,name:'鸡肉'})
    expect(estimate.name).toBe('炖鸡肉（去皮）')
    expect(renamed(row)).toBe(true)
  })
  it('同时改克数按比例换算，其他手动项不变',()=>{
    const row={...renamedTofu,name:'鸡肉',grams:'75',weightEdited:true}
    expect(parseKeepingNutrition(row)).toEqual({...wrong,name:'鸡肉',grams:75,protein:20,carbs:1,fat:5,kcal:129})
    expect(parseKeepingNutrition(manual)).toEqual(parseFood(manual))
  })
  it('空名称和无效克数仍需修正',()=>{
    expect(parseKeepingNutrition({...renamedTofu,name:' '})).toContain('名称')
    for(const grams of ['','0','-1','3e2','10001']) expect(parseKeepingNutrition({...renamedTofu,grams})).toContain('克数')
  })
})

describe('按纠正后的菜名估算',()=>{
  it('未编辑克数时抛弃错误食材的份量，只保留其他识别项的名字作参考',()=>{
    expect(userWeight(renamedTofu)).toBe('')
    expect(buildCorrections([renamedTofu,manual,rice])).toEqual([
      {name:'煎豆腐',reestimate:true}, {name:'米饭',reestimate:false},
    ])
    const updated = applyCorrections([renamedTofu,manual,rice],[tofu])
    expect(parseFood(updated[0])).toEqual(tofu)
    expect(renamed(updated[0])).toBe(false)
    expect(updated[1]).toBe(manual)
    expect(updated[2]).toBe(rice)
  })
  it('手动重量优先，按新食材的比例换算',()=>{
    const locked={...renamedTofu,grams:'120',weightEdited:true}
    expect(buildCorrections([locked])).toEqual([{name:'煎豆腐',grams:120,reestimate:true}])
    const [row]=applyCorrections([locked],[tofu])
    expect(parseFood(row)).toMatchObject({name:'煎豆腐',grams:120,protein:12,kcal:159.6})
    expect(parseFood({...row,grams:'50'})).toMatchObject({grams:50,protein:5,kcal:66.5})
  })
  it('只改变首尾空格不用重算',()=>{
    expect(renamed({...rice,name:'  米饭 '})).toBe(false)
  })
  it('允许多处更正，确保顺序和对应关系',()=>{
    const second = {...rice,name:'馒头'}
    const bun = {...tofu,name:'馒头'}
    expect(()=>applyCorrections([renamedTofu,second],[bun,tofu])).toThrow()
    const result=applyCorrections([renamedTofu,manual,second],[tofu,bun])
    expect(result.map(r=>r.name)).toEqual(['煎豆腐','牛奶','馒头'])
  })
  it('校验菜名、重量和纠错请求',()=>{
    expect(buildCorrections([{...renamedTofu,name:' '}])).toContain('名称')
    expect(buildCorrections([{...renamedTofu,weightEdited:true,grams:'0'}])).toContain('重量')
    expect(validCorrections(buildCorrections([renamedTofu,rice]))).toBe(true)
    expect(validCorrections(buildCorrections([rice]))).toBe(false)
    expect(validCorrections([{name:'煎豆腐',reestimate:true,grams:-1}])).toBe(false)
    expect(validCorrections([null])).toBe(false)
  })
})

describe('编辑单项后按名称估计含量',()=>{
  it('按弹窗重量和每百克单位显示新值，丢弃旧修改并结束本次改名',()=>{
    const row=applyNameEstimate({...renamedTofu,basis:'100g',weightEdited:true,edits:{protein:'42'}},tofu)
    expect(row).toMatchObject({name:'煎豆腐',basis:'100g',grams:'150',protein:'10',fat:'9',weightEdited:true})
    expect(renamed(row)).toBe(false)
    expect(parseFood(row)).toMatchObject({name:'煎豆腐',source:'ai',grams:150,protein:15,carbs:4.5,fat:13.5,kcal:199.5})
    expect(renamedTofu.estimate).toBe(wrong)
  })
  it('空重量采用估计份量，最近吃过仍是独立草稿',()=>{
    const recent={...recentDraft(wrong),name:'煎豆腐',grams:''}
    const row=applyNameEstimate(recent,tofu)
    expect(row.recent?.name).toBe('煎豆腐')
    expect(parseFood(row)).toMatchObject({grams:100,source:'manual',protein:10,kcal:133})
    expect(recent.recent?.name).toBe('炖鸡肉')
  })
})
