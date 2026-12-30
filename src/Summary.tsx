import { difference, labels, type Goals } from './goals'
import { fmt, type Nutrition } from './nutrition'

const macros = ['carbs','protein','fat'] as const
const arc = 'M 24.78 130.4 A 83 83 0 1 1 175.22 130.4'

function progress(value:number, goal?:number) {
  return goal ? Math.min(100,value/goal*100) : 0
}

export function Summary({totals,plan,onGoals}:{
  totals:Nutrition; plan?:Goals; onGoals:()=>void
}) {
  const profile = plan?.[plan.mode]
  const goal = profile?.kcal
  const intake = totals.kcal
  const delta = goal ? Number(fmt(goal - intake)) : 0
  const bigNumber = fmt(goal ? Math.abs(delta) : intake)
  const heading = !goal ? '饮食摄入' : delta < 0 ? '已超出' : delta === 0 ? '已达标' : '还可摄入'
  return <section className="summary" aria-label="营养汇总">
    <div className="energy">
      {goal && <div className="energy-side">
        饮食摄入<b className="intake">{fmt(intake)}</b><small>千卡</small>
      </div>}
      <div className="gauge">
        <svg viewBox="0 0 200 141" aria-hidden="true">
          <path d={arc}/>
          <path d={arc} pathLength="100" strokeDasharray={progress(intake,goal)+' 100'}/>
        </svg>
        <div className="gauge-copy" aria-live="polite">
          <span>{heading}</span>
          <strong className={goal ? 'balance' : 'intake'} data-length={bigNumber.length}>{bigNumber}</strong>
          <small>千卡</small>
        </div>
        {goal && <div className="sr-only" role="progressbar" aria-label="热量进度"
          aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(goal,intake)}
          aria-valuetext={fmt(intake)+' / '+goal+' kcal，'+difference(intake,goal,'kcal')}/>}
      </div>
      {goal && <button className="energy-side" aria-label="调整每日目标" onClick={onGoals}>
        目标摄入<b>{goal}</b><small>千卡</small>
      </button>}
    </div>
    {!goal && <button className="goal-shortcut" onClick={onGoals}>设置热量目标</button>}
    <div className="metrics">
      {macros.map(key=>{
        const value = totals[key]
        const target = profile?.[key]
        return <div key={key} className={'macro '+key}>
          <span>{labels[key]}</span>
          <div className="meter" role={target?'progressbar':undefined}
            aria-label={target?labels[key]+'进度':undefined}
            aria-valuemin={target?0:undefined} aria-valuemax={target}
            aria-valuenow={target?Math.min(value,target):undefined}
            aria-valuetext={target?fmt(value)+' / '+target+' g，'+difference(value,target,key):undefined}>
            <span style={{width:progress(value,target)+'%'}}/>
          </div>
          <div><b>{fmt(value)}</b>{target && ' / '+target}克</div>
        </div>
      })}
    </div>
  </section>
}
