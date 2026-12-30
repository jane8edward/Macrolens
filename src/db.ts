import Dexie, { type Table } from 'dexie'
import { emptyGoals, type Goals } from './goals'
import { sum, type Food, type Meal, type MealType } from './nutrition'

export class StaleMeal extends Error {
  constructor() { super('这条记录已在其他页面更改或删除，请返回后重新打开。') }
}

export class Diary extends Dexie {
  meals!: Table<Meal, string>
  settings!: Table<Goals, string>
  constructor(name = 'meal-diary') {
    super(name)
    this.version(1).stores({meals: 'id, date, createdAt'})
    this.version(2).stores({settings:''})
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
