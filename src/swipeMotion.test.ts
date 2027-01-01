import 'fake-indexeddb/auto'
import { describe,it,expect } from 'vitest'
import { dragOffset,settleTime,velocity,willTurn,type Sample } from './swipeMotion'
import { Diary } from './db'
import { quantify } from './nutrition'

describe('首页翻日',()=>{
  it('拖动跟随手指，边界渐进减速，最多一页',()=>{
    expect(dragOffset(146,390,true)).toBe(146)
    expect(dragOffset(-560,390,true)).toBe(-390)
    expect(dragOffset(-160,390,false)).toBeGreaterThan(-39)
    expect(dragOffset(-160,390,false)).toBeLessThan(0)
    expect(dragOffset(350,390,false)).toBeLessThan(39)
  })
  it('短拖回弹，短距离快甩和慢速过线都能翻页，反向甩动取消',()=>{
    expect(willTurn(30,390,2)).toBe(false)
    expect(willTurn(60,390,.1)).toBe(false)
    expect(willTurn(-60,390,-.75)).toBe(true)
    expect(willTurn(101,390,0)).toBe(true)
    expect(willTurn(180,390,-.7)).toBe(false)
    expect(willTurn(90,320,0)).toBe(true)
    expect(settleTime(220,390,1)).toBeLessThan(settleTime(220,390,0))
  })
  it('松手前停顿会清掉之前的惯性',()=>{
    const samples:Sample[]=[]
    velocity(samples,30,0)
    expect(velocity(samples,80,50)).toBe(1)
    expect(velocity(samples,80,170)).toBe(0)
  })
  it('跨年预取相邻两日，空日期也可立即显示，今天之后不预取',async()=>{
    const db=new Diary('swipe-window')
    const food={name:'牛奶',grams:100,source:'manual' as const,...quantify({protein:3,carbs:4,fat:3})}
    try{
      await db.record('2026-12-31','早餐',[food])
      const days=await db.aroundDay('2027-01-01','2027-01-02')
      expect(Array.from(days.keys())).toEqual(['2026-12-31','2027-01-01','2027-01-02'])
      expect(days.get('2026-12-31')![0].foods).toEqual([food])
      expect(days.get('2027-01-01')).toEqual([])
      expect((await db.aroundDay('2027-01-02','2027-01-02')).size).toBe(2)
    }finally{ await db.delete() }
  })
})
