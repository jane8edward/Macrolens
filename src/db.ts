import Dexie, { type Table } from 'dexie'
import { emptyGoals, type Goals } from './goals'
import { foodKey, quantify, shiftDay, sum, type Food, type Meal, type MealType } from './nutrition'

export class StaleMeal extends Error {
  constructor() { super('这条记录已在其他页面更改或删除，请返回后重新打开。') }
}

export type LibraryItem = {
  id:string; key:string; updatedAt:number; revision:number; food:Food
}

export class LibraryError extends Error {}

export class Diary extends Dexie {
  library!: Table<LibraryItem,string>
  meals!: Table<Meal, string>
  settings!: Table<Goals, string>
  constructor(name = 'meal-diary') {
    super(name)
    this.version(1).stores({meals: 'id, date, createdAt'})
    this.version(2).stores({settings:''})
    this.version(3).stores({library:'id,&key,updatedAt'})
  }
  private async checkItem(item:LibraryItem) {
    const current=await this.library.get(item.id)
    if(!current || current.revision!==item.revision)
      throw new LibraryError('这项食物已被修改或删除，请重新打开。')
  }
  saveFood(value:Food, previous?:LibraryItem) {
    return this.transaction('rw',this.library,async()=>{
      if(previous) await this.checkItem(previous)
      const name=value.name.trim()
      const key=foodKey(name)
      const other=await this.library.where('key').equals(key).first()
      if(other && other.id!==previous?.id)
        throw new LibraryError('已存在同名自定义食物，请更换名称或在「管理」中修改。')
      const food:Food={name,grams:value.grams,...(value.unit && {unit:value.unit}),source:'manual',...quantify(value)}
      const item:LibraryItem={food,key,id:previous?.id ?? crypto.randomUUID(),
        updatedAt:Date.now(),revision:(previous?.revision ?? 0)+1}
      await this.library.put(item)
      return item
    })
  }
  deleteFood(item:LibraryItem) {
    return this.transaction('rw',this.library,async()=>{
      await this.checkItem(item)
      await this.library.delete(item.id)
    })
  }
  async goals() {
    return (await this.settings.get('goals')) ?? emptyGoals
  }
  async record(date: string, type: MealType, foods: Food[], photo?: Pick<Meal,'thumbnail'|'note'>) {
    if (!foods.length) throw new Error('缺少食物')
    const meal: Meal = {
      id: crypto.randomUUID(), createdAt: Date.now(),
      date, type, foods, totals: sum(foods), ...photo,
    }
    await this.meals.add(meal)
    return meal
  }
  forDay(date: string) {
    return this.meals.where('date').equals(date).sortBy('createdAt')
  }
  async aroundDay(day:string, today:string) {
    const first=day==='0001-01-01' ? day : shiftDay(day,-1)
    const last=day===today ? day : shiftDay(day,1)
    const days=new Map<string,Meal[]>([[first,[]],[day,[]],[last,[]]])
    const rows=await this.meals.where('date').between(first,last,true,true).sortBy('createdAt')
    for(const row of rows) days.get(row.date)!.push(row)
    return days
  }
  async recentFoods(limit=30):Promise<Food[]> {
    // The date index orders days, but IDs within each day are random. Finish
    // reading the last day before cutting the list. Never retain photo data.
    const found = new Map<string,{food:Food; date:string; createdAt:number}>()
    let day:string | undefined
    await this.meals.orderBy('date').reverse()
      .until(meal=>found.size>=limit && meal.date!==day)
      .each(({date,createdAt,foods})=>{
        day=date
        for(const food of foods) {
          const key=foodKey(food.name)
          const previous=found.get(key)
          if (!previous || (previous.date===date && previous.createdAt<createdAt))
            found.set(key,{food,date,createdAt})
        }
      })
    return [...found.values()].sort((a,b)=>b.date.localeCompare(a.date) || b.createdAt-a.createdAt)
      .slice(0,limit).map(item=>item.food)
  }
  async monthProtein(month:string) {
    const days = new Map<string,number>()
    await this.meals.where('date').startsWith(month + '-').each(({date,totals}) => {
      days.set(date,(days.get(date) ?? 0) + totals.protein)
    })
    return days
  }
  // Compare revisions within the same write transaction. Pre-M3 records start at zero.
  private change(snapshot:Meal, patch:Partial<Pick<Meal,'type'|'date'|'foods'|'totals'|'note'>> | null) {
    return this.transaction('rw', this.meals, async () => {
      const current = await this.meals.get(snapshot.id)
      if (!current || (current.revision ?? 0) !== (snapshot.revision ?? 0)) throw new StaleMeal()
      if (!patch) {
        await this.meals.delete(current.id)
        return
      }
      await this.meals.update(current.id,{...patch, revision:(current.revision ?? 0) + 1})
    })
  }
  move(meal:Meal, type:MealType) {
    return this.change(meal,{type})
  }
  async edit(meal:Meal, date:string, type:MealType, foods:Food[], note?:string) {
    if (!foods.length) throw new Error('缺少食物')
    await this.change(meal,{date,type,foods,note,totals:sum(foods)})
  }
  remove(meal:Meal) {
    return this.change(meal,null)
  }
  restore(meal:Meal) {
    return this.meals.add({...meal,revision:(meal.revision ?? 0)+1})
  }
}
export const db = new Diary()
