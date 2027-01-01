import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronRight, Plus, Search } from 'lucide-react'
import { db, type LibraryItem } from './db'
import { fmt, foodKey, unitName, validGrams, type Food, type Draft, type MealType } from './nutrition'
import { LibraryManager, LibraryEditorDialog } from './LibraryManager'
import './library.css'

const previewSize=5
type Props={meal:MealType; rows:Draft[]; add:(food:Food,id?:string)=>void; disabled:boolean}

export function RecentFoods({meal,rows,add,disabled}:Props) {
  const recent=useLiveQuery(()=>db.recentFoods().catch(()=>null),[])
  const library=useLiveQuery(()=>db.library.orderBy('updatedAt').reverse().toArray().catch(()=>null),[])
  const [mine,setMine]=useState(false)
  const [manage,setManage]=useState(false)
  const [editing,setEditing]=useState<{item?:LibraryItem}>()
  const [showAll,setShowAll]=useState(false)
  const [query,setQuery]=useState('')
  const expanded=!mine && showAll && (recent?.length ?? 0)>previewSize
  const search=foodKey(query)
  const entries=(library ?? []).filter(item=>item.key.includes(search))
  const visible=mine ? entries.map(item=>item.food) : expanded
    ? recent!.filter(food=>foodKey(food.name).includes(search)) : (recent ?? []).slice(0,previewSize)
  const selected=rows.filter(row=>row.recent || row.libraryId)
  const help=manage ? '修改或删除食物不会影响已记录的餐食。' :
    !visible.length && !search ? (mine ? '手动添加，或拍下包装上的营养成分表。' : '保存一餐后，添加过的食物会出现在这里。') :
    '点 ＋ 选用，保存后才计入'+meal
  function switchList(next:boolean) {
    if(mine===next) return
    setMine(next);setQuery('');setManage(false);setShowAll(false)
  }
  return <section className="recent-foods" aria-label={mine?'自定义':'最近添加'} aria-describedby="recent-help">
    <div className="food-tabs">
      <button type="button" disabled={disabled} aria-pressed={!mine} onClick={()=>switchList(false)}>最近添加</button>
      <button type="button" disabled={disabled} aria-pressed={mine} onClick={()=>switchList(true)}>自定义</button>
      {expanded && <button type="button" disabled={disabled} onClick={()=>{setShowAll(false);setQuery('')}}>收起</button>}
      {mine && (!!library?.length || manage) && <button type="button" disabled={disabled}
        onClick={()=>setManage(!manage)}>{manage?'完成':'管理'}</button>}
    </div>
    <p id="recent-help">{help}</p>
    {(expanded || (mine && !!library?.length)) && <label className="recent-search"><Search size={16} aria-hidden="true"/>
      <input type="search" placeholder={mine?'搜索自定义食物':'搜索最近添加的食物'} aria-label={mine?'搜索自定义食物':'搜索最近添加的食物'} value={query}
        disabled={disabled} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
        }}/>
    </label>}
    {manage ? <LibraryManager items={entries} edit={item=>setEditing({item})} disabled={disabled}/> :
      <div className="recent-list">
        {visible.map((food,i)=>{
          const key=foodKey(food.name)
          const id=mine ? entries[i].id : undefined
          const added=selected.find(row=>(id && row.libraryId===id) || foodKey(row.name)===key)
          const portion=added ? validGrams(added.grams) ? fmt(Number(added.grams))+' '+unitName(added) : '待填份量' :
            fmt(food.grams)+' '+unitName(food)
          return <button type="button" key={id ?? key} disabled={!!added || disabled} className={added?'is-added':''}
            aria-label={(added?'已选':'添加')+food.name} aria-describedby={'recent-portion-'+i} onClick={()=>add(food,id)}>
            <span>
              <span className="recent-name">{food.name}</span>
              <span className="recent-weight" id={'recent-portion-'+i}>{added?'已选 ':''}{portion}</span>
            </span>
            <span className="recent-mark" aria-hidden="true">{added ? <Check size={14}/> : <Plus size={16}/>}</span>
          </button>
        })}
        {mine && <button type="button" className="library-add" disabled={disabled} onClick={()=>setEditing({})}>
          新增食物<span className="recent-mark"><Plus size={16}/></span>
        </button>}
        {!mine && !expanded && (recent?.length ?? 0)>previewSize && <button type="button" className="recent-more"
          disabled={disabled} onClick={()=>setShowAll(true)}>查看全部<ChevronRight size={15}/></button>}
        {(mine ? library : recent)===null ? <p>暂时无法读取，请重新打开。</p> :
          !visible.length && !!search && <p>没有找到匹配的食物</p>}
      </div>}
    {editing && createPortal(<LibraryEditorDialog listing={editing} close={()=>setEditing(undefined)}
      done={()=>{setEditing(undefined);setQuery('')}}/>,document.body)}
  </section>
}
