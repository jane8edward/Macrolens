export const mealTypes = ['早餐', '午餐', '晚餐', '加餐'] as const
export type MealType = typeof mealTypes[number]
export type Macros = { protein: number; carbs: number; fat: number }
export type Nutrition = Macros & { kcal: number }
export type Food = Nutrition & {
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
export function quantify({protein, carbs, fat}: Macros, ratio = 1): Nutrition {
  return {
    protein: protein * ratio, carbs: carbs * ratio, fat: fat * ratio,
    kcal: (protein * 4 + carbs * 4 + fat * 9) * ratio,
  }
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
export type Draft = {
  name: string; grams: string; protein: string; carbs: string; fat: string
  basis: 'portion' | '100g'
  estimate?: Food
  weightEdited?: boolean
  original?: Food
}
export function blank(): Draft {
  return {name:'', grams:'', protein:'', carbs:'', fat:'', basis:'portion'}
}

function manualFields(food:Food, grams:number) {
  const values = quantify(food, grams / food.grams)
  const display = (n:number) => String(Number(n.toFixed(6)))
  return {protein:display(values.protein), carbs:display(values.carbs), fat:display(values.fat)}
}

export function draftFromFood(food:Food):Draft {
  const draft = {...blank(), name:food.name, grams:String(food.grams)}
  return food.source === 'ai' ? {...draft, estimate:food}
    : {...draft, original:food, ...manualFields(food,food.grams)}
}

export function updateDraft(row:Draft, patch:Partial<Draft>):Draft {
  const next = {...row,...patch}
  if (!row.original) return next
  if ('protein' in patch || 'carbs' in patch || 'fat' in patch)
    return {...next,original:undefined}
  if (next.basis === '100g') return {...next,...manualFields(row.original,100)}
  if (validGrams(next.grams)) return {...next,...manualFields(row.original,Number(next.grams))}
  if (patch.basis) return {...next,protein:'',carbs:'',fat:''}
  return next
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
    return '请填写 0.1 到 10000 之间的食物克数'
  const original = d.estimate ?? d.original
  if (original) {
    if (original.name === name && grams === original.grams) return original
    return {...original, name, grams, ...quantify(original, grams / original.grams)}
  }
  if (![d.protein, d.carbs, d.fat].every(v => decimal.test(v)))
    return '请填全三项营养值，没有的填 0，不能填负数'
  const protein = Number(d.protein), carbs = Number(d.carbs), fat = Number(d.fat)
  const base = d.basis === '100g' ? 100 : grams
  if (protein + carbs + fat > base + 1e-8)
    return '三项营养素合计不能超过 ' + base + ' 克，请检查份量'
  return {name, grams, source:'manual', ...quantify({protein, carbs, fat}, grams / base)}
}
