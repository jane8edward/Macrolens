import { z } from 'zod'
import { fmt, type Nutrition } from './nutrition'

export const modes = ['增肌','减脂'] as const
export type Mode = typeof modes[number]
const target = z.number().min(0.1).max(99999).refine(n=>Number(fmt(n))===n).optional()
const profile = z.strictObject({protein:target,carbs:target,fat:target,kcal:target})
export const goalSchema = z.strictObject({
  mode:z.enum(modes), weight:target, 增肌:profile, 减脂:profile,
})
export type Goals = z.infer<typeof goalSchema>
export const emptyGoals:Goals = {mode:'增肌',增肌:{},减脂:{}}
export const fields = ['protein','kcal','carbs','fat'] as const
export type Target = keyof Nutrition
export const labels = {protein:'蛋白质',kcal:'热量',carbs:'碳水',fat:'脂肪',weight:'体重'}
export const units = {protein:'g',kcal:'kcal',carbs:'g',fat:'g',weight:'kg'}

export function recommend(weight:number) {
  return Math.round(weight * 18) / 10
}
export function reached(value:number, goal?:number) {
  return !!goal && value + 1e-8 >= goal
}
export function difference(value:number,goal:number,key:Target) {
  const delta = Math.abs(goal-value)
  const amount = (delta < .05 ? '<0.1' : fmt(delta))+' '+units[key]
  if (!reached(value,goal)) return (key==='kcal'?'剩余 ':'还差 ')+amount
  if (key==='kcal' && delta>1e-8) return '超出 '+amount
  return '已达标'
}
export function inputValue(text:string,field:Target|'weight') {
  const str=text.trim()
  if (!str) return undefined
  if (!/^\d+(?:\.\d)?$/.test(str) || !target.safeParse(Number(str)).success)
    throw new Error(labels[field]+'请填 0.1 到 99999 之间的数，最多一位小数。')
  return Number(str)
}
