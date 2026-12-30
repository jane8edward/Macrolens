import { z } from 'zod'
import type { Diary } from './db'
import { goalSchema } from './goals'
import { validDay } from './calendarDates'
import { dateKey, mealTypes, quantify, sum, type Meal } from './nutrition'

const number=z.number().nonnegative()
const nutrition=z.strictObject({protein:number,carbs:number,fat:number,kcal:number})
const food=nutrition.extend({
  name:z.string().trim().min(1).max(40),grams:z.number().min(.1).max(10000),
  source:z.enum(['manual','ai']),confidence:z.enum(['高','中','低']).optional(),
}).refine(f=>f.protein+f.carbs+f.fat<=f.grams+0.00001)
const thumbnail=z.string().max(2_000_000).refine(src=>{
  const header='data:image/jpeg;base64,'
  if(!src.startsWith(header))return false
  try {
    const data=atob(src.slice(header.length))
    return data.startsWith('\xff\xd8\xff') && data.endsWith('\xff\xd9')
  }catch{return false}
})
const record=z.strictObject({
  id:z.string().min(1).max(128), date:z.string().refine(day=>validDay(day,dateKey())),
  type:z.enum(mealTypes), createdAt:z.int().nonnegative(),revision:z.int().nonnegative().optional(),
  foods:z.array(food).min(1),totals:nutrition,thumbnail:thumbnail.optional(),note:z.string().max(800).optional(),
})
const format=z.strictObject({
  app:z.literal('meal-diary'),version:z.literal(1),exportedAt:z.iso.datetime(),goals:goalSchema,
  meals:z.array(record),
})
export type Backup=z.infer<typeof format>

export function parseBackup(text:string):Backup {
  const data=format.parse(JSON.parse(text.replace(/^\uFEFF/,'')))
  const ids=new Set<string>()
  for(const m of data.meals) {
    if(ids.has(m.id)) throw new Error('重复编号')
    ids.add(m.id)
    // Only trust the individual macronutrients. Rebuild calories and totals at full precision.
    m.foods=m.foods.map(f=>({...f,...quantify(f)}))
    m.totals=sum(m.foods)
  }
  return data
}

export function exportBackup(db:Diary) {
  return db.transaction('r',db.meals,db.settings,async()=>{
    const data=format.parse({
      app:'meal-diary',version:1,exportedAt:new Date().toISOString(),
      goals:await db.goals(), meals:await db.meals.toArray(),
    })
    return JSON.stringify(data)
  })
}

export async function newRecords(db:Diary,backup:Backup):Promise<Meal[]> {
  const ids=new Set(await db.meals.toCollection().primaryKeys())
  return backup.meals.filter(m=>!ids.has(m.id))
}

// Recheck IDs inside the write transaction, including edits made while the preview was open.
export function restoreBackup(db:Diary,backup:Backup,restoreGoals:boolean) {
  return db.transaction('rw',db.meals,db.settings,async()=>{
    const added=await newRecords(db,backup)
    if(added.length) await db.meals.bulkAdd(added)
    if(restoreGoals) await db.settings.put(backup.goals,'goals')
    return added.length
  })
}
