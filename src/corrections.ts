import { blank, parseFood, renamed, validGrams, type Draft, type Food } from './nutrition'
import type { CorrectionItem } from './visionConfig'

// An untouched weight came from the previous food and may be wrong for its replacement.
export function displayedWeight(row:Draft) {
  return renamed(row) && !row.weightEdited ? '' : row.grams
}

// Explicit local save only. Reuse the unrounded estimate and validate the current weight as usual.
export function parseKeepingNutrition(row:Draft) {
  if (!row.estimate || !renamed(row)) return parseFood(row)
  return parseFood({...row,estimate:{...row.estimate,name:row.name.trim()}})
}

export function buildCorrections(rows:Draft[]):CorrectionItem[] | string {
  const list:CorrectionItem[] = []
  for (const [i,row] of rows.entries()) {
    if (!row.estimate) continue
    const name = row.name.trim()
    if (!name) return '请填写食物 ' + (i + 1) + ' 的名称'
    const reestimate = renamed(row)
    const weight = displayedWeight(row).trim()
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
    const locked = displayedWeight(row).trim()
    // parseFood scales the returned nutrients to an explicit weight, even if the model ignored it.
    return {...blank(), name:estimate.name, estimate, grams:locked || String(estimate.grams), weightEdited:!!locked}
  })
}
