import { draftFromFood, recentDraft, updateDraft, parseFood, renamed, validGrams, type Draft, type Food } from './nutrition'
import type { CorrectionItem } from './visionConfig'

// An untouched weight came from the previous food and may be wrong for its replacement.
export function userWeight(row:Draft) {
  return renamed(row) && !row.weightEdited ? '' : row.grams
}

// Preview and local save share the same validation, including manual nutrition edits.
export function parseKeepingNutrition(row:Draft) {
  if (!row.estimate || !renamed(row)) return parseFood(row)
  return parseFood({...row,estimate:{...row.estimate,name:row.name.trim()}})
}

// The new name is now the reference for this food. Applying it must not ask
// for another photo correction or carry over edits from the previous food.
export function applyNameEstimate(row:Draft, food:Food):Draft {
  const base = row.recent ? recentDraft(food) :
    draftFromFood({...food,source:row.estimate ? 'ai' : 'manual'})
  return updateDraft(base,{
    grams:row.grams.trim() || String(food.grams),
    weightEdited:!!row.weightEdited && !!row.grams.trim(),
    basis:row.basis,libraryId:row.libraryId,
  })
}

export function buildCorrections(rows:Draft[]):CorrectionItem[] | string {
  const list:CorrectionItem[] = []
  for (const [i,row] of rows.entries()) {
    if (!row.estimate) continue
    const name = row.name.trim()
    if (!name) return '请填写食物 ' + (i + 1) + ' 的名称'
    const reestimate = renamed(row)
    const weight = userWeight(row).trim()
    if (reestimate && weight && !validGrams(weight)) return '食物 ' + (i+1) + ' 的重量应在 0.1 到 10000 克之间，也可留空'
    list.push({name, reestimate, ...(reestimate && weight ? {grams:Number(weight)} : {})})
  }
  return list
}

export function applyCorrections(rows:Draft[], foods:Food[]) {
  const changed = rows.filter(renamed)
  if (foods.length !== changed.length || changed.some((row,i) => row.name.trim() !== foods[i].name)) {
    throw new Error('未匹配到正确的食物')
  }
  let next = 0
  return rows.map(row => {
    if (!renamed(row)) return row
    const estimate = foods[next++]
    const locked = userWeight(row).trim()
    // parseFood scales the returned nutrients to an explicit weight, even if the model ignored it.
    return updateDraft(draftFromFood(estimate), {grams:locked || String(estimate.grams), weightEdited:!!locked})
  })
}
