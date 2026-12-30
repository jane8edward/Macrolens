import { dateKey } from './nutrition'

export function monthDays(month:string) {
  const first = new Date(month + '-01T12:00:00')
  const leading = (first.getDay() + 6) % 7
  const last = new Date(first)
  last.setMonth(last.getMonth()+1,0)
  const days = Array.from({length:last.getDate()}, (_, i) =>
    month + '-' + String(i+1).padStart(2,'0'))
  return {leading,days}
}

export function shiftMonth(date:string, delta:number, today:string) {
  const next = new Date(date.slice(0,7) + '-01T12:00:00')
  next.setMonth(next.getMonth() + delta)
  const target = dateKey(next).slice(0,7)
  const days = monthDays(target).days
  const value = days[Math.min(Number(date.slice(-2)),days.length)-1]
  return value > today ? today : value
}

export function validDay(value:string, today:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01' || value > today) return false
  return dateKey(new Date(value+'T12:00:00')) === value
}
