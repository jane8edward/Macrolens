import type { Draft, Food, Macros, Nutrition } from './nutrition'

export function quantify({protein, carbs, fat}: Macros, ratio = 1): Nutrition {
  return {
    protein: protein * ratio, carbs: carbs * ratio, fat: fat * ratio,
    kcal: (protein * 4 + carbs * 4 + fat * 9) * ratio,
  }
}

type Basis = Draft['basis']
export type Changes = Partial<Record<keyof Macros, string>>
const keys = ['protein','carbs','fat'] as const

export function portionInputs(food:Food, basis:Basis) {
  const values = quantify(food, basis === '100g' ? 100 / food.grams : 1)
  const display = (n:number) => String(Number(n.toFixed(2)))
  return {protein:display(values.protein), carbs:display(values.carbs), fat:display(values.fat)}
}

// Only convert edited fields. A displayed 0.33 g may represent a third of a gram.
export function adjustPortion(food:Food, basis:Basis, changes:Changes):Food | string {
  const values:Macros = {protein:food.protein,carbs:food.carbs,fat:food.fat}
  const ratio = basis === '100g' ? food.grams / 100 : 1
  for (const key of keys) {
    const text = changes[key]?.trim()
    if (text === undefined) continue
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return '请输入非负数，没有的项目填 0。'
    values[key] = Number(text) * ratio
  }
  if (values.protein + values.carbs + values.fat > food.grams + 1e-8)
    return '三项营养合计不能超过 ' + (basis === '100g' ? 100 : food.grams) + ' 克。'
  if (keys.every(key => food[key] === values[key])) return food
  // Keep the original source for later name corrections, but discard the old confidence.
  return {name:food.name, grams:food.grams, ...(food.unit && {unit:food.unit}), source:food.source, ...quantify(values)}
}
