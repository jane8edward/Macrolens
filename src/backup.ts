import { z } from 'zod'
import type { Diary } from './db'
import { goalSchema } from './goals'
import { validDay } from './calendarDates'
import { dateKey, foodKey, mealTypes, quantify, sum, type Meal } from './nutrition'

const number=z.number().nonnegative()
const nutrition=z.strictObject({protein:number,carbs:number,fat:number,kcal:number})
const food=nutrition.extend({
  name:z.string().trim().min(1).max(40),grams:z.number().min(.1).max(10000),
  unit:z.literal('ml').optional(),source:z.enum(['manual','ai']),confidence:z.enum(['高','中','低']).optional(),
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
const storedFood=z.strictObject({
  id:z.string().min(1).max(128),key:z.string().min(1),updatedAt:z.int().nonnegative(),revision:z.int().nonnegative(),food,
}).refine(item=>item.key===foodKey(item.food.name) && item.food.source==='manual')
const legacy=z.strictObject({
  app:z.literal('meal-diary'),version:z.literal(1),exportedAt:z.iso.datetime(),goals:goalSchema,
  meals:z.array(record),
})
const format=legacy.extend({version:z.literal(2),library:z.array(storedFood)})
export type Backup=z.infer<typeof format>

export function parseBackup(text:string):Backup {
  const raw=JSON.parse(text.replace(/^\uFEFF/,''))
  const data:Backup=raw?.version===1 ? {...legacy.parse(raw),version:2,library:[]} : format.parse(raw)
  const foodIds=new Set<string>(), keys=new Set<string>()
  for(const item of data.library) {
    if(foodIds.has(item.id) || keys.has(item.key)) throw Error('食物库重复')
    foodIds.add(item.id)
    keys.add(item.key)
    item.food={...item.food,...quantify(item.food)}
  }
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
  return db.transaction('r',db.meals,db.settings,db.library,async()=>{
    const data=format.parse({
      app:'meal-diary',version:2,library:await db.library.toArray(),exportedAt:new Date().toISOString(),
      goals:await db.goals(), meals:await db.meals.toArray(),
    })
    return JSON.stringify(data)
  })
}

export async function newRecords(db:Diary,backup:Backup):Promise<Meal[]> {
  const ids=new Set(await db.meals.toCollection().primaryKeys())
  return backup.meals.filter(m=>!ids.has(m.id))
}

export async function newFoods(db:Diary,backup:Backup) {
  const local=await db.library.toArray()
  const ids=new Set(local.map(item=>item.id)), keys=new Set(local.map(item=>item.key))
  return backup.library.filter(item=>!ids.has(item.id) && !keys.has(item.key))
}

// Recheck IDs inside the write transaction, including edits made while the preview was open.
export function restoreBackup(db:Diary,backup:Backup,restoreGoals:boolean) {
  return db.transaction('rw',db.meals,db.settings,db.library,async()=>{
    const added=await newRecords(db,backup)
    const foods=await newFoods(db,backup)
    if(foods.length) await db.library.bulkAdd(foods)
    if(added.length) await db.meals.bulkAdd(added)
    if(restoreGoals) await db.settings.put(backup.goals,'goals')
    return {meals:added.length,foods:foods.length}
  })
}
