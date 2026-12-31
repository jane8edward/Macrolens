import { adjustPortion, portionInputs, quantify, type Changes } from './portion'
export { quantify } from './portion'

export const mealTypes = ['早餐', '午餐', '晚餐', '加餐'] as const
export type MealType = typeof mealTypes[number]
export type Macros = { protein: number; carbs: number; fat: number }
export type Nutrition = Macros & { kcal: number }
// Legacy storage calls serving size "grams". With unit:'ml' it is a volume.
export type Serving = {unit?:'ml'}
export const unitName = (item:Serving) => item.unit==='ml' ? '毫升' : '克'
export type Food = Nutrition & Serving & {
  name: string; grams: number; source: 'manual' | 'ai'; confidence?: '高' | '中' | '低'
}
export type Meal = {
  id: string
  revision?: number
  date: string
  type: MealType
  foods: Food[]
  totals: Nutrition
  createdAt: number
  thumbnail?: string
  note?: string
}

const pad = (n: number) => String(n).padStart(2, '0')
export function dateKey(d = new Date()) {
  return [String(d.getFullYear()).padStart(4,'0'), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
export function shiftDay(date: string, offset: number) {
  const day = new Date(date + 'T12:00:00')
  day.setDate(day.getDate() + offset)
  return dateKey(day)
}
export function prettyDate(date: string) {
  const d = new Date(date + 'T12:00:00')
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + '日一二三四五六'[d.getDay()]
}
export function inferMeal(hour = new Date().getHours()): MealType {
  if (hour >= 5 && hour < 11) return '早餐'
  if (hour >= 11 && hour < 15) return '午餐'
  if (hour >= 17 && hour < 21) return '晚餐'
  return '加餐'
}
// Keep unrounded values until display, including when adding multiple portions.
export function sum(items: Nutrition[]): Nutrition {
  return items.reduce((total, item) => ({
    protein: total.protein + item.protein, carbs: total.carbs + item.carbs,
    fat: total.fat + item.fat, kcal: total.kcal + item.kcal,
  }), { protein: 0, carbs: 0, fat: 0, kcal: 0 })
}
export function dailyTotal(meals: Meal[], date: string) {
  return sum(meals.filter(m => m.date === date).map(m => m.totals))
}
export function fmt(n: number) {
  return String(Math.round((n + Number.EPSILON) * 10) / 10)
}
export type Draft = Serving & {
  name: string; grams: string; protein: string; carbs: string; fat: string
  basis: 'portion' | '100g'
  estimate?: Food
  recent?: Food
  libraryId?: string
  weightEdited?: boolean
  original?: Food
  edits?: Changes
}
export function blank(): Draft {
  return {name:'', grams:'', protein:'', carbs:'', fat:'', basis:'portion'}
}

function scale(food:Food, grams:number):Food {
  if (grams === food.grams) return food
  return {...food, grams, ...quantify(food, grams / food.grams)}
}

export function draftFromFood(food:Food):Draft {
  const draft = {...blank(), ...(food.unit && {unit:food.unit}), name:food.name, grams:String(food.grams), ...portionInputs(food,'portion')}
  return food.source === 'ai' ? {...draft, estimate:food} : {...draft, original:food}
}

export function updateDraft(row:Draft, patch:Partial<Draft>):Draft {
  const next = {...row,...patch}
  const source = next.estimate ? 'estimate' : next.recent ? 'recent' : 'original'
  let base = next[source]
  if (!base) return next

  // Keep partially typed decimals and empty inputs separate from the unrounded source.
  for (const key of ['protein','carbs','fat'] as const) {
    if (key in patch) next.edits = {...next.edits, [key]:next[key]}
  }
  if (!('basis' in patch || 'grams' in patch)) return next

  // Take edited amounts at the old weight before scaling. Clearing the weight
  // temporarily during typing must not erase nutrition edits.
  if (row.edits && validGrams(row.grams)) {
    const adjusted=adjustPortion(scale(base,Number(row.grams)),row.basis,row.edits)
    if (typeof adjusted !== 'string') {
      base=adjusted
      next[source]=adjusted
      delete next.edits
    } else if ('basis' in patch) return row
  }
  if (!validGrams(next.grams)) return next
  const fields=portionInputs(scale(base,Number(next.grams)),next.basis)
  return {...next,...fields,...next.edits}
}

export function renamed(d: Draft) {
  return !!d.estimate && d.estimate.name !== d.name.trim()
}

export function validGrams(value:string) {
  return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) && Number(value) >= 0.1 && Number(value) <= 10000
}

export function parseFood(d: Draft): Food | string {
  const name = d.name.trim()
  if (!name) return '请填写食物名称'
  if (renamed(d)) return '名称已更改，请重新估算或手动填写营养值'
  const decimal = /^(?:\d+(?:\.\d+)?|\.\d+)$/
  const grams = Number(d.grams)
  if (!validGrams(d.grams))
    return d.unit ? '请填写 0.1 到 10000 之间的毫升数' : '请填写 0.1 到 10000 之间的食物克数'
  const original = d.estimate ?? d.recent ?? d.original
  if (original) {
    const food=scale(original,grams)
    const item=food.name===name ? food : {...food,name}
    return adjustPortion(item, d.basis, d.edits ?? {})
  }
  if (![d.protein, d.carbs, d.fat].every(v => decimal.test(v)))
    return '请填全三项营养值，没有的填 0，不能填负数'
  const protein = Number(d.protein), carbs = Number(d.carbs), fat = Number(d.fat)
  const base = d.basis === '100g' ? 100 : grams
  if (protein + carbs + fat > base + 1e-8)
    return '三项营养素合计不能超过 ' + base + ' 克，请检查份量'
  return {name, grams, ...(d.unit && {unit:d.unit}), source:'manual', ...quantify({protein, carbs, fat}, grams / base)}
}

export function foodKey(name:string) {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
}

// Use the last serving as an independent, locally chosen portion, without the
// old meal's photo, model context or confidence.
export function recentDraft(food:Food):Draft {
  const {name,grams} = food
  const unit=food.unit ? {unit:food.unit} : {}
  return {...blank(), ...unit, ...portionInputs(food,'portion'), name, grams:String(grams), recent:{name,grams,...unit,source:'manual',...quantify(food)}}
}
